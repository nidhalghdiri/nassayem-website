// ─────────────────────────────────────────────────────────────────────────────
// Server tools for the ElevenLabs voice agent (WhatsApp calls via Meta SIP).
//
//   POST /api/voice/tools/{tool}   body = the tool's arguments (JSON)
//
// Thin adapter over the text chatbot's tool registry (lib/chatbot/tools.ts) so
// voice and chat quote the same availability and prices. Only READ-ONLY tools
// are exposed — bookings, holds and escalations stay in the WhatsApp chat.
//
// Auth: ElevenLabs sends the shared secret in the x-voice-tool-secret header
// (VOICE_TOOLS_SECRET). ElevenLabs also injects `conversation_id` and
// `caller_id` into the body from system dynamic variables.
// Tool definitions on the ElevenLabs side: scripts/voice/sync-elevenlabs-agent.mjs
// ─────────────────────────────────────────────────────────────────────────────

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { executeChatbotTool } from "@/lib/chatbot/tools";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const VOICE_TOOLS = new Set([
  "search_units",
  "check_availability",
  "get_unit_details",
  "get_building_info",
  "get_active_promotions",
]);

function authorized(req: NextRequest): boolean {
  const expected = process.env.VOICE_TOOLS_SECRET;
  const got = req.headers.get("x-voice-tool-secret");
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { tool } = await params;
  if (!VOICE_TOOLS.has(tool)) {
    return NextResponse.json({ error: `Unknown tool: ${tool}` }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { conversation_id, caller_id, ...args } = body;
  // ElevenLabs sends empty strings for optional params the model left out;
  // drop them so the shared zod schemas treat them as absent.
  for (const k of Object.keys(args)) {
    if (args[k] === "" || args[k] === null) delete args[k];
  }

  const started = Date.now();
  const { result, isError } = await executeChatbotTool(tool, args, {
    conversationId: `voice:${typeof conversation_id === "string" ? conversation_id : "unknown"}`,
  });

  console.log(
    `[voice/tools] ${tool} ${isError ? "ERROR" : "ok"} ${Date.now() - started}ms` +
      ` caller=${typeof caller_id === "string" ? caller_id : "?"} args=${JSON.stringify(args)}`,
  );

  // Always 200 with the result — an error object is something the agent can
  // apologise about; a non-2xx makes ElevenLabs report a generic tool failure.
  return NextResponse.json(result);
}
