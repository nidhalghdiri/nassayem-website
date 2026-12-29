// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp template shapes and rules shared by the admin forms and the server.
// Safe to import in Client Components: no Meta calls here (see metaTemplates.ts).
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";

export type TemplateButton = {
  type: string; // QUICK_REPLY | URL | PHONE_NUMBER | …
  text: string;
  url?: string;
  phone_number?: string;
};

export type TemplateComponent = {
  type: string; // HEADER | BODY | FOOTER | BUTTONS | …
  format?: string; // HEADER only: TEXT | IMAGE | VIDEO | DOCUMENT
  text?: string;
  buttons?: TemplateButton[];
};

export type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  status: string; // APPROVED | PENDING | REJECTED | PAUSED | DISABLED | …
  category: string; // MARKETING | UTILITY | AUTHENTICATION
  components: TemplateComponent[];
  parameterFormat: string;
  rejectedReason: string | null;
  quality: string | null; // GREEN | YELLOW | RED, null when unknown
};

const VARIABLE = /\{\{\s*([^{}]*?)\s*\}\}/g;

export function componentOf(components: TemplateComponent[], type: string) {
  return components.find((c) => c.type === type);
}

export function bodyText(components: TemplateComponent[]): string {
  return componentOf(components, "BODY")?.text ?? "";
}

/** How many values the body needs: the highest {{n}}. */
export function countBodyVariables(text: string): number {
  return Math.max(0, ...[...text.matchAll(VARIABLE)].map((m) => Number(m[1]) || 0));
}

export function hasImageHeader(components: TemplateComponent[]): boolean {
  return componentOf(components, "HEADER")?.format === "IMAGE";
}

/** The body with {{n}} replaced; a missing value keeps its placeholder. */
export function renderBody(text: string, values: string[]): string {
  return text.replace(VARIABLE, (match, n) => values[Number(n) - 1] || match);
}

export type TemplateProblem = "NOT_APPROVED" | "NOT_MARKETING" | "UNSUPPORTED";

/** Why a campaign cannot use this template, or null when it can. */
export function campaignTemplateProblem(t: MetaTemplate): TemplateProblem | null {
  if (t.category !== "MARKETING") return "NOT_MARKETING";
  if (t.status !== "APPROVED") return "NOT_APPROVED";

  const known = ["HEADER", "BODY", "FOOTER", "BUTTONS"];
  const header = componentOf(t.components, "HEADER");
  const headerOk =
    !header ||
    header.format === "IMAGE" ||
    (header.format === "TEXT" && !header.text?.includes("{{"));
  const buttonsOk = (componentOf(t.components, "BUTTONS")?.buttons ?? []).every(
    (b) =>
      ["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type) && !b.url?.includes("{{"),
  );
  const supported =
    t.parameterFormat !== "NAMED" &&
    t.components.every((c) => known.includes(c.type)) &&
    headerOk &&
    buttonsOk;
  return supported ? null : "UNSUPPORTED";
}

// ── New template form ────────────────────────────────────────────────────────

const text = (max: number) => z.string().trim().min(1).max(max);
const noVariables = (s: string) => !s.includes("{{");

export const templateDraftSchema = z
  .object({
    name: z.string().trim().max(512).regex(/^[a-z0-9_]+$/, "NAME"),
    language: z.enum(["ar", "en", "en_US"]),
    headerType: z.enum(["NONE", "TEXT", "IMAGE"]),
    headerText: z.string().trim().max(60).refine(noVariables, "HEADER_VARIABLE").default(""),
    body: text(1024),
    examples: z.array(z.string().trim().max(200)).max(20),
    footer: z.string().trim().max(60).refine(noVariables, "FOOTER_VARIABLE").default(""),
    buttons: z
      .array(
        z.discriminatedUnion("type", [
          z.object({ type: z.literal("QUICK_REPLY"), text: text(25) }),
          z.object({
            type: z.literal("URL"),
            text: text(25),
            url: z.url({ protocol: /^https?$/ }).max(2000).refine(noVariables, "URL_VARIABLE"),
          }),
          z.object({
            type: z.literal("PHONE_NUMBER"),
            text: text(25),
            phone_number: z.string().trim().regex(/^\+[0-9]{8,15}$/, "PHONE"),
          }),
        ]),
      )
      .max(5),
  })
  .superRefine((draft, ctx) => {
    const fail = (message: string, path: string) =>
      ctx.addIssue({ code: "custom", message, path: [path] });

    if (draft.headerType === "TEXT" && !draft.headerText) fail("HEADER_EMPTY", "headerText");

    const names = [...draft.body.matchAll(VARIABLE)].map((m) => m[1]);
    const count = countBodyVariables(draft.body);
    const used = new Set(names);
    const sequential = Array.from({ length: count }, (_, i) => String(i + 1)).every((n) => used.has(n));
    if (names.some((n) => !/^[1-9][0-9]*$/.test(n)) || !sequential) fail("VARIABLE_ORDER", "body");
    else if (/^\{\{|\}\}$/.test(draft.body)) fail("VARIABLE_EDGE", "body");
    if (draft.examples.length < count || draft.examples.slice(0, count).some((e) => !e)) {
      fail("EXAMPLES", "examples");
    }

    const max = { QUICK_REPLY: 3, URL: 2, PHONE_NUMBER: 1 } as const;
    for (const [type, limit] of Object.entries(max)) {
      if (draft.buttons.filter((b) => b.type === type).length > limit) fail("TOO_MANY_BUTTONS", "buttons");
    }
  });

export type TemplateDraft = z.infer<typeof templateDraftSchema>;

/** The draft in Meta's format. `headerHandle` is the uploaded sample image. */
export function draftToComponents(draft: TemplateDraft, headerHandle?: string): object[] {
  const components: object[] = [];
  if (draft.headerType === "TEXT") {
    components.push({ type: "HEADER", format: "TEXT", text: draft.headerText });
  } else if (draft.headerType === "IMAGE") {
    components.push({
      type: "HEADER",
      format: "IMAGE",
      example: { header_handle: [headerHandle] },
    });
  }

  const count = countBodyVariables(draft.body);
  components.push({
    type: "BODY",
    text: draft.body,
    ...(count ? { example: { body_text: [draft.examples.slice(0, count)] } } : {}),
  });
  if (draft.footer) components.push({ type: "FOOTER", text: draft.footer });
  if (draft.buttons.length) {
    // Meta requires quick replies to be next to each other.
    const quick = draft.buttons.filter((b) => b.type === "QUICK_REPLY");
    const others = draft.buttons.filter((b) => b.type !== "QUICK_REPLY");
    components.push({ type: "BUTTONS", buttons: [...others, ...quick] });
  }
  return components;
}

// ── Campaign variables ───────────────────────────────────────────────────────

/** Where the value of one {{n}} comes from. */
export const campaignVariableSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("name"), fallback: z.string().trim().max(200).default("") }),
  z.object({
    source: z.literal("column"),
    column: z.string().min(1).max(200),
    fallback: z.string().trim().max(200).default(""),
  }),
  z.object({ source: z.literal("text"), text: text(200) }),
]);
export type CampaignVariable = z.infer<typeof campaignVariableSchema>;

/**
 * The value of every {{n}} for one customer; "" marks a missing value. Meta
 * rejects parameters with line breaks, tabs or long runs of spaces.
 */
export function resolveVariables(
  variables: CampaignVariable[],
  customer: { name: string; data: unknown },
): string[] {
  const data = (customer.data ?? {}) as Record<string, unknown>;
  return variables.map((v) => {
    const raw =
      v.source === "text"
        ? v.text
        : v.source === "name"
          ? customer.name
          : String(data[v.column] ?? "");
    const value = raw.replace(/\s+/g, " ").trim().slice(0, 500);
    return value || (v.source === "text" ? "" : v.fallback);
  });
}

/** Labels of the "stop" button and the replies that count as opting out. */
export const OPT_OUT_BUTTON = { ar: "إيقاف العروض", en: "Stop promotions" } as const;
const OPT_OUT_REPLIES = [
  OPT_OUT_BUTTON.ar,
  OPT_OUT_BUTTON.en,
  "stop",
  "unsubscribe",
  "إيقاف",
  "ايقاف",
  "الغاء الاشتراك",
  "إلغاء الاشتراك",
].map((s) => s.toLowerCase());

export function isOptOutReply(message: string): boolean {
  return OPT_OUT_REPLIES.includes(message.trim().replace(/[.!]+$/, "").toLowerCase());
}
