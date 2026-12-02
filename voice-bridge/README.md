# Voice bridge — WhatsApp calls ⇄ ElevenLabs agent

Answers WhatsApp Business calls to the Nassayem number with the ElevenLabs agent
(NassayemBot). Meta's calls use WebRTC media (ICE + DTLS-SRTP + Opus), which the
ElevenLabs SIP trunk can't handle, so this small service terminates the WebRTC
leg itself (aiortc) and streams audio to the agent's WebSocket.

```
Guest → WhatsApp → Meta "calls" webhook → nassayem.com/api/chatbot/whatsapp
      → POST {bridge}/meta/calls → aiortc answers (Graph API pre_accept/accept)
      ⇄ ElevenLabs agent WebSocket (same prompt + /api/voice/tools/* server tools)
```

## Production (current)

- VPS `145.14.157.244` (Ubuntu 22.04), shared with other apps.
- Code in `/opt/voice-bridge` (`bridge.py`, `venv313/`, `.env` mode 600), systemd unit
  `voice-bridge.service`, listening on `127.0.0.1:8090` only.
- nginx site `/etc/nginx/sites-available/voice-bridge` for
  `145-14-157-244.sslip.io` (free hostname that resolves to the IP — no DNS
  change) → `127.0.0.1:8090`, Let's Encrypt cert via certbot (auto-renews).
- Call audio uses random UDP ports — keep UDP open if a firewall is enabled.
- **Python 3.13 + `requirements.lock` exactly** (private Python via `uv` in
  `/opt/voice-bridge/python`, venv `venv313`). With the distro's Python 3.10 pip
  resolved aioice 0.10 / cryptography 51 and the DTLS handshake with Meta
  never completed (no audio). Reinstall: `VIRTUAL_ENV=/opt/voice-bridge/venv313
  uv-tool/bin/uv pip install -r requirements.lock`.

Update after changing `bridge.py`:

```bash
scp voice-bridge/bridge.py root@145.14.157.244:/opt/voice-bridge/
ssh root@145.14.157.244 'systemctl restart voice-bridge && journalctl -u voice-bridge -n 20 --no-pager'
```

Logs: `journalctl -u voice-bridge -f` · Health: `https://145-14-157-244.sslip.io/health`

`.env` keys: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, ELEVENLABS_API_KEY,
ELEVENLABS_AGENT_ID, VOICE_BRIDGE_SECRET (= VOICE_TOOLS_SECRET on Vercel),
HOST=127.0.0.1, PORT=8090. `docker-compose.yml` / `Dockerfile` are an
alternative for a dedicated Docker host.

## Switch calls on / off

- Bridge URL: `ChatbotConfig` key `voice_bridge_url` (e.g. `"https://voice.nassayem.com"`).
  Empty/missing → the website doesn't forward calls.
- Meta settings (`POST /{phone_number_id}/settings`): `calling.sip.status` must be
  **DISABLED** (Graph API calling), and `call_icon_visibility` `DEFAULT` to let
  guests call (`DISABLE_ALL` hides the button).

## Local test

`python bridge.py` with the env above, exposed through an HTTPS tunnel, and
`voice_bridge_url` pointed at the tunnel.
