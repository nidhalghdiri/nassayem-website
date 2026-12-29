const CACHE_MS = 60 * 60 * 1000;
const cache = new Map<string, { text: string | null; expiresAt: number }>();

type MetaTemplate = {
  name: string;
  language: string;
  components?: { type: string; text?: string }[];
};

/**
 * Header, body and footer text of a sent Arabic template, read from Meta, or
 * null when it cannot be read. Never throws: a customer reply must not depend
 * on this lookup.
 */
export async function getSentTemplateText(name: string): Promise<string | null> {
  const cached = cache.get(name);
  if (cached && cached.expiresAt > Date.now()) return cached.text;

  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!accountId || !token) return null;

  try {
    const query = new URLSearchParams({ name, fields: "name,language,components" });
    const res = await fetch(
      `https://graph.facebook.com/v19.0/${accountId}/message_templates?${query}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) },
    );
    if (!res.ok) {
      console.error("[campaign] Template lookup failed:", res.status);
      return null;
    }
    const { data } = (await res.json()) as { data?: MetaTemplate[] };
    // Meta's name filter also returns partial matches; campaigns send Arabic.
    const template = data?.find((t) => t.name === name && t.language === "ar");
    const text =
      template?.components
        ?.map((c) => c.text)
        .filter(Boolean)
        .join("\n") || null;
    cache.set(name, { text, expiresAt: Date.now() + CACHE_MS });
    return text;
  } catch (err) {
    console.error("[campaign] Template lookup failed:", err);
    return null;
  }
}
