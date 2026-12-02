// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp Cloud API "calls" webhook field — logging only.
//
// Nothing answers calls yet (that is the future AI voice agent). We record
// every call event in WhatsAppCallLog so we can see who tries to call, when,
// and what Meta sends, before building the voice integration.
//
// Meta sends a `connect` event when a call starts ringing (it carries a WebRTC
// SDP offer, which we strip — it is large and useless without a media server)
// and a `terminate` event when it ends (status, start/end time, duration).
// One row per call id: connect creates it, terminate updates it.
// ─────────────────────────────────────────────────────────────────────────────

import prisma from "@/lib/prisma";

export type WaCallEvent = {
  id?: string;
  from?: string;
  to?: string;
  event?: string; // "connect" | "terminate"
  direction?: string; // "USER_INITIATED" | "BUSINESS_INITIATED"
  timestamp?: string; // unix seconds
  status?: string | string[]; // on terminate: "COMPLETED" | "FAILED"
  start_time?: string; // unix seconds
  end_time?: string; // unix seconds
  duration?: number | string; // seconds
  session?: unknown; // SDP offer — never stored
  [key: string]: unknown;
};

export type WaCallsValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  calls?: WaCallEvent[];
};

const digits = (s: string | undefined) => (s ? s.replace(/\D/g, "") : undefined);

// ── Voice bridge forwarding ──────────────────────────────────────────────────
// The bridge (voice-bridge/ in this repo, runs on its own server) answers calls
// with the ElevenLabs agent. Its URL lives in ChatbotConfig key
// "voice_bridge_url" so it can be switched (or cleared to disable) without a
// redeploy. Auth: VOICE_TOOLS_SECRET, shared with the bridge.

const BRIDGE_URL_CACHE_MS = 30_000;
let bridgeUrlCache: { url: string | null; at: number } | null = null;

async function getVoiceBridgeUrl(): Promise<string | null> {
  if (bridgeUrlCache && Date.now() - bridgeUrlCache.at < BRIDGE_URL_CACHE_MS) return bridgeUrlCache.url;
  const row = await prisma.chatbotConfig.findUnique({ where: { key: "voice_bridge_url" } }).catch(() => null);
  const url = typeof row?.value === "string" && row.value.trim() ? row.value.trim().replace(/\/$/, "") : null;
  bridgeUrlCache = { url, at: Date.now() };
  return url;
}

/**
 * Forward connect/terminate call events to the voice bridge. Never throws.
 * Returns a short outcome ("202", "skipped: no bridge url", "error: …") that is
 * stored on the call-log row so a missed call can be diagnosed from the DB.
 */
export async function forwardCallsToVoiceBridge(value: WaCallsValue): Promise<string> {
  const calls = (value.calls ?? []).filter((c) => c.event === "connect" || c.event === "terminate");
  if (!calls.length) return `skipped: event ${value.calls?.[0]?.event ?? "none"}`;
  const url = await getVoiceBridgeUrl();
  const secret = process.env.VOICE_TOOLS_SECRET;
  if (!url) return "skipped: no bridge url";
  if (!secret) return "skipped: no VOICE_TOOLS_SECRET";
  try {
    const res = await fetch(`${url}/meta/calls`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-voice-bridge-secret": secret },
      body: JSON.stringify({ calls, metadata: value.metadata }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error(`[chatbot/whatsapp] voice bridge answered ${res.status}`);
    return String(res.status);
  } catch (err) {
    console.error("[chatbot/whatsapp] voice bridge unreachable:", err);
    return `error: ${err instanceof Error ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? "")}` : String(err)}`.slice(0, 300);
  }
}

function fromUnix(s: string | number | undefined): Date | undefined {
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : undefined;
}

export async function handleWhatsAppCallEvents(value: WaCallsValue, bridgeForward?: string): Promise<void> {
  for (const call of value.calls ?? []) {
    if (!call.id || !call.from) continue;

    const from = digits(call.from)!;
    const profileName = value.contacts?.find((c) => c.wa_id === call.from)?.profile?.name;
    const { session: _sdp, ...raw } = call; // eslint-disable-line @typescript-eslint/no-unused-vars

    const isTerminate = call.event === "terminate";
    const metaStatus = Array.isArray(call.status) ? call.status[0] : call.status;
    const status = isTerminate ? (metaStatus || "ENDED").toUpperCase() : "RINGING";
    const durationSec = call.duration != null ? Math.round(Number(call.duration)) || 0 : undefined;

    console.log(
      `[chatbot/whatsapp] call ${call.event ?? "?"} ${call.id} from ${from}` +
        (profileName ? ` (${profileName})` : "") +
        ` → ${status}` +
        (durationSec != null ? ` ${durationSec}s` : ""),
    );

    const fields = {
      to: digits(call.to) ?? digits(value.metadata?.display_phone_number),
      ...(profileName ? { profileName } : {}),
      ...(call.direction ? { direction: call.direction } : {}),
      startedAt: fromUnix(call.start_time),
      endedAt: fromUnix(call.end_time),
      durationSec,
      raw: (bridgeForward ? { ...raw, bridge_forward: bridgeForward } : raw) as object,
    };

    try {
      await prisma.whatsAppCallLog.upsert({
        where: { callId: call.id },
        create: { callId: call.id, from, status, ...fields },
        // A late connect (out-of-order delivery) must not reopen an ended call.
        update: isTerminate ? { status, ...fields } : { ...fields, raw: undefined },
      });
    } catch (err) {
      // e.g. the migration isn't applied yet — the console line above still has it.
      console.error("[chatbot/whatsapp] failed to store call event:", err);
    }
  }
}
