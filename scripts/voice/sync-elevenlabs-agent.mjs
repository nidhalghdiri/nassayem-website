// ─────────────────────────────────────────────────────────────────────────────
// Sync the ElevenLabs voice agent (WhatsApp calls) with this repo:
//   • system prompt  ← lib/voice/system-prompt.md
//   • server tools   ← TOOLS below, pointing at /api/voice/tools/{name}
//
// Idempotent: tools are matched by name and updated in place.
//
//   node --env-file=.env scripts/voice/sync-elevenlabs-agent.mjs [--prompt-only|--tools-only]
//
// Env: ELEVENLABS_API_KEY, ELEVENLABS_AGENT_ID, VOICE_TOOLS_SECRET,
//      VOICE_TOOLS_BASE_URL (default https://www.nassayem.com)
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "node:fs";

const API = "https://api.elevenlabs.io/v1/convai";
const KEY = process.env.ELEVENLABS_API_KEY;
const AGENT_ID = process.env.ELEVENLABS_AGENT_ID;
const SECRET = process.env.VOICE_TOOLS_SECRET;
const BASE = (process.env.VOICE_TOOLS_BASE_URL || "https://www.nassayem.com").replace(/\/$/, "");
const SECRET_NAME = "nassayem_voice_tools_secret";

if (!KEY || !AGENT_ID) throw new Error("ELEVENLABS_API_KEY and ELEVENLABS_AGENT_ID are required");

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 800)}`);
  return text ? JSON.parse(text) : {};
}

// ── Tool definitions ─────────────────────────────────────────────────────────

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const DATE = "YYYY-MM-DD";
const UNIT_TYPES = ["STUDIO", "ONE_BEDROOM", "TWO_BEDROOM", "THREE_BEDROOM", "VILLA"];
const MONTHLY = str("Monthly stays only, once the caller chose: INCLUSIVE = شامل (water+electricity included), EXCLUSIVE = غير شامل", { enum: ["INCLUSIVE", "EXCLUSIVE"] });
const SYSTEM_PROPS = {
  conversation_id: { type: "string", dynamic_variable: "system__conversation_id" },
  // Set by voice-bridge/ (WebSocket conversations get no system__caller_id).
  caller_id: { type: "string", dynamic_variable: "caller_phone" },
};

const TOOLS = [
  {
    name: "search_units",
    description:
      "Search our available apartments. Use whenever the caller describes what they need. With check_in and check_out, results contain only available apartments with exact total prices (and any active promotion). Results are ordered best-to-recommend first. Group size never restricts the type — ask which type they prefer.",
    properties: {
      unit_type: str("Apartment type the caller chose: STUDIO (استوديو), ONE_BEDROOM (غرفة فقط), TWO_BEDROOM (غرفتين وصالة), THREE_BEDROOM (ثلاث غرف وصالة), VILLA (فيلا)", { enum: UNIT_TYPES }),
      building_id: str("Optional: limit to one building, id from get_building_info"),
      check_in: str(`Check-in date ${DATE}`),
      check_out: str(`Check-out date ${DATE}`),
      rent_type: str("DAILY for short stays, MONTHLY for 30+ nights outside July/August", { enum: ["DAILY", "MONTHLY"] }),
      monthly_option: MONTHLY,
    },
    required: [],
  },
  {
    name: "check_availability",
    description:
      "Check whether ONE specific apartment is free for exact dates and get its exact total price. Always use before confirming availability or a total for specific dates.",
    properties: {
      unit_id: str("Unit id copied exactly from search_units"),
      check_in: str(`Check-in date ${DATE}`),
      check_out: str(`Check-out date ${DATE}`),
      monthly_option: MONTHLY,
    },
    required: ["unit_id", "check_in", "check_out"],
  },
  {
    name: "get_unit_details",
    description:
      "Full details of one apartment: description, amenities and its building's location and area (nearby places). Use when the caller asks what an apartment is like or what is around it. Never read URLs aloud.",
    properties: { unit_id: str("Unit id copied exactly from search_units") },
    required: ["unit_id"],
  },
  {
    name: "get_building_info",
    description:
      "Our buildings: location, area description with nearby landmarks, and the apartment types each has. Call without building_id to list all buildings (e.g. 'where are you?', 'what's nearby?').",
    properties: { building_id: str("Optional: one building's id") },
    required: [],
  },
  {
    name: "get_active_promotions",
    description:
      "Current offers with their valid dates and discounted prices. Use only when the caller asks about offers or discounts. Pass the caller's dates if known so only applicable offers return.",
    properties: {
      check_in: str(`Optional check-in date ${DATE}`),
      check_out: str(`Optional check-out date ${DATE}`),
    },
    required: [],
  },
];

async function ensureSecret() {
  if (!SECRET) throw new Error("VOICE_TOOLS_SECRET is required to sync tools");
  const { secrets = [] } = await api("GET", "/secrets");
  const existing = secrets.find((s) => s.name === SECRET_NAME);
  if (existing) {
    await api("PATCH", `/secrets/${existing.secret_id}`, { type: "update", name: SECRET_NAME, value: SECRET });
    return existing.secret_id;
  }
  const created = await api("POST", "/secrets", { type: "new", name: SECRET_NAME, value: SECRET });
  return created.secret_id;
}

async function syncTools() {
  const secretId = await ensureSecret();
  const { tools: existing = [] } = await api("GET", "/tools");
  const ids = [];
  for (const t of TOOLS) {
    const tool_config = {
      type: "webhook",
      name: t.name,
      description: t.description,
      // Dated searches hit NetSuite once per building+type (8–13s seen).
      response_timeout_secs: 25,
      api_schema: {
        url: `${BASE}/api/voice/tools/${t.name}`,
        method: "POST",
        request_headers: { "x-voice-tool-secret": { secret_id: secretId } },
        request_body_schema: {
          type: "object",
          description: `Arguments for ${t.name}`,
          properties: { ...t.properties, ...SYSTEM_PROPS },
          required: t.required,
        },
      },
    };
    const found = existing.find((e) => e.tool_config?.name === t.name);
    const res = found
      ? await api("PATCH", `/tools/${found.id}`, { tool_config })
      : await api("POST", "/tools", { tool_config });
    ids.push(res.id ?? found.id);
    console.log(`${found ? "updated" : "created"} tool ${t.name} → ${res.id ?? found.id}`);
  }
  return ids;
}

const mode = process.argv[2];
const promptPatch = {};
if (mode !== "--tools-only") {
  promptPatch.prompt = readFileSync(new URL("../../lib/voice/system-prompt.md", import.meta.url), "utf8");
}
if (mode !== "--prompt-only") {
  promptPatch.tool_ids = await syncTools();
}

const agent = await api("PATCH", `/agents/${AGENT_ID}`, {
  conversation_config: {
    agent: {
      prompt: promptPatch,
      // Used when testing in the ElevenLabs UI; the bridge sends the real value.
      dynamic_variables: { dynamic_variable_placeholders: { caller_phone: "unknown" } },
    },
  },
});
const p = agent.conversation_config.agent.prompt;
console.log(`agent ${AGENT_ID}: prompt ${p.prompt.length} chars, tool_ids ${JSON.stringify(p.tool_ids)}`);
