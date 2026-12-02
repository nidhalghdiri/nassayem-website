"""
Nassayem voice bridge — WhatsApp Business Calling (Graph API / WebRTC) ⇄ ElevenLabs agent.

Why this exists: Meta's WhatsApp calls carry WebRTC media (ICE + DTLS-SRTP + Opus).
ElevenLabs' SIP trunk (LiveKit) can't negotiate that yet, so SIP gave one-way or
no audio. This service terminates the WebRTC leg itself (aiortc) and streams PCM
to the ElevenLabs Conversational AI WebSocket, so the same agent (prompt + server
tools on nassayem.com) answers the call.

Flow per call:
  1. nassayem.com/api/chatbot/whatsapp receives Meta's "calls" webhook and forwards
     it here (POST /meta/calls, header x-voice-bridge-secret).
  2. "connect": build an SDP answer for Meta's offer → Graph API pre_accept → accept.
  3. Open the ElevenLabs agent WebSocket; pipe caller audio (48 kHz Opus → 16 kHz PCM)
     to the agent and agent audio (PCM → 48 kHz) back to the caller.
  4. Agent ends (socket closes) → Graph API terminate. Caller hangs up ("terminate"
     webhook) → close the agent socket.

Env: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, ELEVENLABS_API_KEY,
     ELEVENLABS_AGENT_ID, VOICE_BRIDGE_SECRET, HOST, PORT (default 8090),
     GRAPH_VERSION (default v23.0), MAX_CALL_SECONDS (default 900).
"""

import asyncio
import base64
import fractions
import hmac
import json
import logging
import os
import time

import aiohttp
import av
import websockets
from aiohttp import web
from aiortc import (
    MediaStreamTrack,
    RTCConfiguration,
    RTCIceServer,
    RTCPeerConnection,
    RTCSessionDescription,
)
from aiortc.mediastreams import MediaStreamError


def _patch_aiortc_opus_decoder():
    """aiortc's Opus decoder asserts every packet is exactly 20 ms (960 samples).
    WhatsApp clients send longer Opus frames, so the assert killed aiortc's
    decoder thread on the caller's first packet: the agent heard nothing.
    Decode into a 120 ms buffer (Opus max), keep the real length, and drop
    undecodable packets instead of crashing."""
    from aiortc.codecs import opus as aio_opus

    max_samples = 5760  # 120 ms at 48 kHz

    def decode(self, encoded_frame):
        frame = av.AudioFrame(format="s16", layout="stereo", samples=max_samples)
        length = aio_opus.lib.opus_decode(
            self.decoder,
            encoded_frame.data,
            len(encoded_frame.data),
            aio_opus.ffi.cast("int16_t *", frame.planes[0].buffer_ptr),
            max_samples,
            0,
        )
        if length <= 0:
            return []
        if length != max_samples:
            pcm = bytes(frame.planes[0])[: length * 4]  # stereo s16
            frame = av.AudioFrame(format="s16", layout="stereo", samples=length)
            frame.planes[0].update(pcm)
        frame.pts = encoded_frame.timestamp
        frame.sample_rate = aio_opus.SAMPLE_RATE
        frame.time_base = aio_opus.TIME_BASE
        return [frame]

    aio_opus.OpusDecoder.decode = decode


_patch_aiortc_opus_decoder()

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("bridge")
for noisy in ("aioice", "aiortc", "websockets"):
    logging.getLogger(noisy).setLevel(logging.DEBUG if os.environ.get("LOG_WEBRTC") and noisy != "websockets" else logging.WARNING)

WA_TOKEN = os.environ["WHATSAPP_ACCESS_TOKEN"]
WA_PHONE_ID = os.environ["WHATSAPP_PHONE_NUMBER_ID"]
EL_KEY = os.environ["ELEVENLABS_API_KEY"]
EL_AGENT = os.environ["ELEVENLABS_AGENT_ID"]
SECRET = os.environ["VOICE_BRIDGE_SECRET"]
PORT = int(os.environ.get("PORT", "8090"))
HOST = os.environ.get("HOST", "0.0.0.0")  # 127.0.0.1 behind nginx
GRAPH = f"https://graph.facebook.com/{os.environ.get('GRAPH_VERSION', 'v23.0')}"
MAX_CALL_SECONDS = int(os.environ.get("MAX_CALL_SECONDS", "900"))

OUT_RATE = 48000  # WebRTC/Opus side
FRAME_SAMPLES = 960  # 20 ms at 48 kHz
SEND_CHUNK_MS = 40  # caller audio is sent to the agent in 40 ms chunks


# ── Audio helpers ─────────────────────────────────────────────────────────────


def pcm_to_frame(pcm: bytes, rate: int) -> av.AudioFrame:
    frame = av.AudioFrame(format="s16", layout="mono", samples=len(pcm) // 2)
    frame.planes[0].update(pcm)
    frame.sample_rate = rate
    return frame


def frames_to_pcm(frames) -> bytes:
    out = bytearray()
    for f in frames:
        out += bytes(f.planes[0])[: f.samples * 2]  # planes can be padded
    return bytes(out)


class AgentAudioTrack(MediaStreamTrack):
    """Outgoing audio to the caller: 20 ms frames of whatever the agent said, else silence."""

    kind = "audio"

    def __init__(self):
        super().__init__()
        self._buf = bytearray()
        self._start = None
        self._pts = 0

    def push(self, pcm48: bytes):
        self._buf += pcm48

    def clear(self):
        self._buf.clear()

    @property
    def pending_seconds(self) -> float:
        return len(self._buf) / 2 / OUT_RATE

    async def recv(self):
        if self.readyState != "live":
            raise MediaStreamError
        if self._start is None:
            self._start = time.time()
        else:
            self._pts += FRAME_SAMPLES
            wait = self._start + self._pts / OUT_RATE - time.time()
            if wait > 0:
                await asyncio.sleep(wait)
        n = FRAME_SAMPLES * 2
        chunk = bytes(self._buf[:n])
        del self._buf[:n]
        if len(chunk) < n:
            chunk += b"\x00" * (n - len(chunk))
        frame = pcm_to_frame(chunk, OUT_RATE)
        frame.pts = self._pts
        frame.time_base = fractions.Fraction(1, OUT_RATE)
        return frame


# ── Graph API ─────────────────────────────────────────────────────────────────


async def graph_call_action(http: aiohttp.ClientSession, call_id: str, action: str, to: str | None = None, sdp: str | None = None):
    body = {"messaging_product": "whatsapp", "call_id": call_id, "action": action}
    if to:
        body["to"] = to
    if sdp:
        body["session"] = {"sdp_type": "answer", "sdp": sdp}
    async with http.post(
        f"{GRAPH}/{WA_PHONE_ID}/calls",
        headers={"Authorization": f"Bearer {WA_TOKEN}"},
        json=body,
    ) as r:
        data = await r.json(content_type=None)
        if r.status >= 300 or not data.get("success"):
            raise RuntimeError(f"Graph {action} failed ({r.status}): {json.dumps(data)[:500]}")
        return data


def opus_only(sdp: str) -> str:
    """Drop every audio codec except Opus (and DTMF) from Meta's offer.

    WhatsApp clients speak Opus. When Meta also offers G.711 (calling.audio.
    additional_codecs) it lists PCMA/PCMU first and aiortc picks PCMA — Meta's
    relay then never bridges the caller: the phone sits on "Connecting…" and no
    caller audio arrives. aiortc ignores setCodecPreferences when answering, so
    the offer itself is filtered.
    """
    lines = sdp.splitlines()
    keep_pts, drop_pts = set(), set()
    for l in lines:
        if l.startswith("a=rtpmap:"):
            pt, codec = l[len("a=rtpmap:"):].split(" ", 1)
            (keep_pts if codec.lower().split("/")[0] in ("opus", "telephone-event") else drop_pts).add(pt)
    out = []
    for l in lines:
        if l.startswith("m=audio "):
            head, pts = l.split(" ")[:3], l.split(" ")[3:]
            l = " ".join(head + [p for p in pts if p not in drop_pts])
        elif any(l.startswith(f"{prefix}{pt} ") for pt in drop_pts for prefix in ("a=rtpmap:", "a=fmtp:", "a=rtcp-fb:")):
            continue
        out.append(l)
    return "\r\n".join(out) + "\r\n"


def ipv4_candidates_only(sdp: str) -> str:
    """Drop Meta's IPv6 ICE candidates.

    On the VPS (which has IPv6) ICE nominated the IPv6 pair, but the DTLS
    handshake never completed over it (large handshake packets are lost on the
    IPv6 path) — the call stayed "connecting" with no audio. IPv4 works.
    """
    out = []
    for l in sdp.splitlines():
        if l.startswith("a=candidate:"):
            parts = l.split()
            if len(parts) > 4 and ":" in parts[4]:
                continue
        out.append(l)
    return "\r\n".join(out) + "\r\n"


def only_sha256_fingerprints(sdp: str) -> str:
    # WhatsApp accepts only SHA-256 DTLS fingerprints (same filtering as Pipecat).
    lines = [l for l in sdp.splitlines() if not (l.startswith("a=fingerprint:") and not l.startswith("a=fingerprint:sha-256"))]
    return "\r\n".join(lines) + "\r\n"


# ── One call ──────────────────────────────────────────────────────────────────


class CallSession:
    def __init__(self, call: dict, http: aiohttp.ClientSession):
        self.call_id = call["id"]
        self.caller = call.get("from", "")
        self.http = http
        self.pc = RTCPeerConnection(RTCConfiguration([RTCIceServer("stun:stun.l.google.com:19302")]))
        self.out = AgentAudioTrack()
        self.ws = None
        self.el_conversation_id = None
        self.closed = asyncio.Event()
        self.tasks: list[asyncio.Task] = []
        self.started = time.time()
        self.caller_frames = 0

    def tag(self) -> str:
        return f"[{self.call_id[6:20]} {self.caller}]"

    async def start(self, offer_sdp: str):
        @self.pc.on("track")
        def on_track(track):
            if track.kind == "audio":
                self.tasks.append(asyncio.create_task(self.pump_caller_audio(track)))

        @self.pc.on("iceconnectionstatechange")
        async def on_ice():
            log.info("%s ice %s", self.tag(), self.pc.iceConnectionState)

        @self.pc.on("connectionstatechange")
        async def on_state():
            log.info("%s webrtc %s", self.tag(), self.pc.connectionState)
            if self.pc.connectionState in ("failed", "closed"):
                await self.close("webrtc " + self.pc.connectionState, hangup=True)

        await self.pc.setRemoteDescription(RTCSessionDescription(sdp=ipv4_candidates_only(opus_only(offer_sdp)), type="offer"))
        for t in self.pc.getTransceivers():
            if t.kind == "audio":
                t.direction = "sendrecv"
                t.sender.replaceTrack(self.out)
        await self.pc.setLocalDescription(await self.pc.createAnswer())
        answer = only_sha256_fingerprints(self.pc.localDescription.sdp)
        if os.environ.get("LOG_SDP"):
            log.info("%s OFFER:\n%s\nANSWER:\n%s", self.tag(), offer_sdp, answer)

        await graph_call_action(self.http, self.call_id, "pre_accept", self.caller, answer)
        log.info("%s pre_accepted", self.tag())
        # Open the agent while Meta finishes connecting; its greeting buffers in
        # self.out and plays as soon as media flows.
        self.tasks.append(asyncio.create_task(self.run_agent()))
        await graph_call_action(self.http, self.call_id, "accept", self.caller, answer)
        log.info("%s accepted", self.tag())
        self.tasks.append(asyncio.create_task(self.watchdog()))
        self.tasks.append(asyncio.create_task(self.log_media_stats()))

    async def log_media_stats(self):
        """Every 5 s: RTP packets/bytes sent to and received from Meta."""
        while not self.closed.is_set():
            await asyncio.sleep(5)
            try:
                report = await self.pc.getStats()
            except Exception:  # noqa: BLE001
                return
            parts = []
            for s in report.values():
                if s.type in ("outbound-rtp", "inbound-rtp"):
                    parts.append(f"{s.type} pkts={s.packetsSent if s.type == 'outbound-rtp' else s.packetsReceived} bytes={s.bytesSent if s.type == 'outbound-rtp' else s.bytesReceived}")
            log.info("%s media %s | caller frames decoded=%d", self.tag(), "; ".join(parts) or "no rtp stats", self.caller_frames)

    async def pump_caller_audio(self, track):
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        pending = bytearray()
        chunk_bytes = 16000 * 2 * SEND_CHUNK_MS // 1000
        while not self.closed.is_set():
            try:
                frame = await track.recv()
            except MediaStreamError:
                break
            self.caller_frames += 1
            pending += frames_to_pcm(resampler.resample(frame))
            while len(pending) >= chunk_bytes and self.ws is not None:
                chunk = bytes(pending[:chunk_bytes])
                del pending[:chunk_bytes]
                try:
                    await self.ws.send(json.dumps({"user_audio_chunk": base64.b64encode(chunk).decode()}))
                except websockets.ConnectionClosed:
                    return
            if self.ws is None and len(pending) > chunk_bytes * 50:
                del pending[: len(pending) - chunk_bytes * 50]  # agent not up yet: keep ~2 s

    async def run_agent(self):
        try:
            async with self.http.get(
                "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url",
                params={"agent_id": EL_AGENT},
                headers={"xi-api-key": EL_KEY},
            ) as r:
                signed_url = (await r.json())["signed_url"]
            async with websockets.connect(signed_url, max_size=None) as ws:
                await ws.send(json.dumps({
                    "type": "conversation_initiation_client_data",
                    "dynamic_variables": {"caller_phone": f"+{self.caller}" if self.caller else "unknown"},
                }))
                out_rate = 16000
                resampler = None
                async for raw in ws:
                    msg = json.loads(raw)
                    kind = msg.get("type")
                    if kind == "conversation_initiation_metadata":
                        meta = msg["conversation_initiation_metadata_event"]
                        self.el_conversation_id = meta.get("conversation_id")
                        fmt = meta.get("agent_output_audio_format", "pcm_16000")
                        if not fmt.startswith("pcm_"):
                            raise RuntimeError(f"unsupported agent audio format {fmt}; set the agent to PCM output")
                        out_rate = int(fmt.split("_")[1])
                        resampler = av.AudioResampler(format="s16", layout="mono", rate=OUT_RATE)
                        self.ws = ws
                        log.info("%s agent connected conv=%s in=%s out=%s", self.tag(), self.el_conversation_id,
                                 meta.get("user_input_audio_format"), fmt)
                    elif kind == "audio":
                        pcm = base64.b64decode(msg["audio_event"]["audio_base_64"])
                        if out_rate == OUT_RATE:
                            self.out.push(pcm)
                        else:
                            self.out.push(frames_to_pcm(resampler.resample(pcm_to_frame(pcm, out_rate))))
                    elif kind == "interruption":
                        self.out.clear()
                    elif kind == "ping":
                        await ws.send(json.dumps({"type": "pong", "event_id": msg["ping_event"]["event_id"]}))
                    elif kind == "user_transcript":
                        log.info("%s caller: %s", self.tag(), msg["user_transcription_event"].get("user_transcript"))
                    elif kind == "agent_response":
                        log.info("%s agent: %s", self.tag(), msg["agent_response_event"].get("agent_response"))
            log.info("%s agent closed the conversation", self.tag())
        except Exception as e:  # noqa: BLE001
            log.error("%s agent error: %s", self.tag(), e)
        finally:
            self.ws = None
        if not self.closed.is_set():
            # Let the goodbye finish playing before hanging up.
            deadline = time.time() + 15
            while self.out.pending_seconds > 0 and time.time() < deadline:
                await asyncio.sleep(0.2)
            await asyncio.sleep(0.5)
            await self.close("agent ended", hangup=True)

    async def watchdog(self):
        await asyncio.sleep(MAX_CALL_SECONDS)
        await self.close("max duration", hangup=True)

    async def close(self, reason: str, hangup: bool):
        if self.closed.is_set():
            return
        self.closed.set()
        mark_ended(self.call_id)
        log.info("%s closing (%s) after %ds", self.tag(), reason, int(time.time() - self.started))
        if hangup:
            try:
                await graph_call_action(self.http, self.call_id, "terminate")
            except Exception as e:  # noqa: BLE001 — call may already be over
                log.info("%s terminate: %s", self.tag(), e)
        if self.ws is not None:
            await self.ws.close()
        for t in self.tasks:
            if t is not asyncio.current_task():
                t.cancel()
        self.out.stop()
        await self.pc.close()
        SESSIONS.pop(self.call_id, None)


SESSIONS: dict[str, CallSession] = {}
# Meta can deliver "terminate" before "connect" (seen with quick redials). A
# connect for an already-ended call must not be answered: it leaves Meta
# thinking the caller is still on a call, blocking their next attempt.
ENDED: dict[str, float] = {}
ENDED_TTL = 600


def mark_ended(call_id: str):
    now = time.time()
    ENDED[call_id] = now
    for cid, at in list(ENDED.items()):
        if now - at > ENDED_TTL:
            ENDED.pop(cid, None)


# ── HTTP ──────────────────────────────────────────────────────────────────────


async def handle_connect(call: dict, http: aiohttp.ClientSession):
    session = CallSession(call, http)
    SESSIONS[session.call_id] = session
    log.info("%s incoming call", session.tag())
    try:
        await session.start(call["session"]["sdp"])
        if session.call_id in ENDED:  # caller hung up while we were answering
            await session.close("caller hung up during setup", hangup=True)
    except Exception as e:  # noqa: BLE001
        log.error("%s could not answer: %s", session.tag(), e)
        try:
            await graph_call_action(http, session.call_id, "reject")
        except Exception:  # noqa: BLE001
            pass
        await session.close("answer failed", hangup=False)


async def meta_calls(request: web.Request):
    if not hmac.compare_digest(request.headers.get("x-voice-bridge-secret", ""), SECRET):
        return web.json_response({"error": "unauthorized"}, status=401)
    body = await request.json()
    http = request.app["http"]
    for call in body.get("calls", []):
        event, call_id = call.get("event"), call.get("id")
        if event == "connect" and call.get("session", {}).get("sdp"):
            if call_id in SESSIONS or call_id in ENDED:
                log.info("[%s] ignoring connect for %s call", call_id[6:20], "active" if call_id in SESSIONS else "ended")
                continue
            asyncio.create_task(handle_connect(call, http))
        elif event == "terminate":
            mark_ended(call_id)
            if call_id in SESSIONS:
                asyncio.create_task(SESSIONS[call_id].close(f"caller hung up ({call.get('status')})", hangup=False))
    return web.json_response({"ok": True}, status=202)


async def health(_request):
    return web.json_response({"ok": True, "active_calls": len(SESSIONS)})


async def on_startup(app):
    app["http"] = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15))


async def on_cleanup(app):
    for s in list(SESSIONS.values()):
        await s.close("shutdown", hangup=True)
    await app["http"].close()


def main():
    app = web.Application()
    app.router.add_post("/meta/calls", meta_calls)
    app.router.add_get("/health", health)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    web.run_app(app, host=HOST, port=PORT)


if __name__ == "__main__":
    main()
