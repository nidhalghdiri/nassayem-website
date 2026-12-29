// Meta Graph API calls for message templates. Server only.

import {
  draftToComponents,
  type MetaTemplate,
  type TemplateComponent,
  type TemplateDraft,
} from "./template";

const GRAPH = "https://graph.facebook.com/v24.0";

export class MetaApiError extends Error {}

function credentials() {
  const accountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!accountId || !token) {
    throw new MetaApiError(
      "WHATSAPP_BUSINESS_ACCOUNT_ID or WHATSAPP_ACCESS_TOKEN is missing on this server",
    );
  }
  return { accountId, token };
}

async function call<T>(url: string, init: RequestInit = {}, scheme = "Bearer"): Promise<T> {
  const { token } = credentials();
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `${scheme} ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    console.error("[templates] Meta unreachable:", err);
    throw new MetaApiError("Could not reach Meta. Please try again.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[templates] Meta error:", JSON.stringify(json));
    const e = json?.error ?? {};
    // error_user_msg explains the problem in plain words when Meta has one.
    throw new MetaApiError(e.error_user_msg || e.message || `Meta error ${res.status}`);
  }
  return json as T;
}

type RawTemplate = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components?: TemplateComponent[];
  parameter_format?: string;
  rejected_reason?: string;
  quality_score?: { score?: string };
};

export async function listTemplates(): Promise<MetaTemplate[]> {
  const { accountId } = credentials();
  const query = new URLSearchParams({
    fields:
      "id,name,language,status,category,components,parameter_format,rejected_reason,quality_score",
    limit: "100",
  });
  let url: string | undefined = `${GRAPH}/${accountId}/message_templates?${query}`;
  const raw: RawTemplate[] = [];
  for (let page = 0; url && page < 20; page++) {
    const result: { data: RawTemplate[]; paging?: { next?: string } } = await call(url);
    raw.push(...result.data);
    url = result.paging?.next;
  }

  return raw.map((t) => {
    const quality = t.quality_score?.score;
    return {
      id: t.id,
      name: t.name,
      language: t.language,
      status: t.status,
      category: t.category,
      components: t.components ?? [],
      parameterFormat: t.parameter_format ?? "POSITIONAL",
      rejectedReason:
        t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
      quality: quality && quality !== "UNKNOWN" ? quality : null,
    };
  });
}

/** Uploads the sample image Meta reviews with the template; returns its handle. */
async function uploadSample(image: File): Promise<string> {
  const app = await call<{ id: string }>(`${GRAPH}/app?fields=id`);
  const query = new URLSearchParams({
    file_name: "header",
    file_length: String(image.size),
    file_type: image.type,
  });
  const session = await call<{ id: string }>(`${GRAPH}/${app.id}/uploads?${query}`, {
    method: "POST",
  });
  const uploaded = await call<{ h: string }>(
    `${GRAPH}/${session.id}`,
    { method: "POST", headers: { file_offset: "0" }, body: await image.arrayBuffer() },
    "OAuth",
  );
  return uploaded.h;
}

/** Submits a marketing template to Meta for review. */
export async function createTemplate(
  draft: TemplateDraft,
  image: File | null,
): Promise<{ id: string; status: string }> {
  const { accountId } = credentials();
  const handle = draft.headerType === "IMAGE" && image ? await uploadSample(image) : undefined;
  return call(`${GRAPH}/${accountId}/message_templates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: draft.name,
      language: draft.language,
      category: "MARKETING",
      components: draftToComponents(draft, handle),
    }),
  });
}
