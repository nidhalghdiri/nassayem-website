// Shared look and labels of the WhatsApp Settings and Campaigns screens.

import type { CampaignSendStatus, CampaignStatus, CampaignType } from "@prisma/client";
import { errorText, type ApiError } from "@/lib/marketing/errors";

export const inputCls =
  "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:border-nassayem focus:outline-none disabled:bg-gray-50";
export const cardCls = "rounded-2xl border border-gray-100 bg-white p-5";
export const primaryBtn =
  "rounded-xl bg-nassayem px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-nassayem-dark disabled:opacity-50";
export const secondaryBtn =
  "rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:border-nassayem hover:text-nassayem disabled:opacity-50";
export const dangerBtn =
  "rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50";

type Label = { en: string; ar: string; cls: string };

export const TEMPLATE_STATUS: Record<string, Label> = {
  APPROVED: { en: "Approved", ar: "معتمد", cls: "bg-green-100 text-green-700" },
  PENDING: { en: "In review", ar: "قيد المراجعة", cls: "bg-amber-100 text-amber-700" },
  IN_APPEAL: { en: "In appeal", ar: "قيد الاعتراض", cls: "bg-amber-100 text-amber-700" },
  REJECTED: { en: "Rejected", ar: "مرفوض", cls: "bg-red-100 text-red-700" },
  PAUSED: { en: "Paused by Meta", ar: "أوقفته Meta مؤقتاً", cls: "bg-orange-100 text-orange-700" },
  DISABLED: { en: "Disabled by Meta", ar: "عطّلته Meta", cls: "bg-red-100 text-red-700" },
};

export const CAMPAIGN_STATUS: Record<CampaignStatus, Label> = {
  DRAFT: { en: "Draft", ar: "مسودة", cls: "bg-gray-100 text-gray-700" },
  PENDING_APPROVAL: { en: "Waiting for approval", ar: "بانتظار الموافقة", cls: "bg-amber-100 text-amber-700" },
  APPROVED: { en: "Approved", ar: "تمت الموافقة", cls: "bg-blue-100 text-blue-700" },
  RUNNING: { en: "Sending", ar: "جارٍ الإرسال", cls: "bg-cyan-100 text-cyan-700" },
  PAUSED: { en: "Paused", ar: "متوقفة مؤقتاً", cls: "bg-orange-100 text-orange-700" },
  COMPLETED: { en: "Completed", ar: "مكتملة", cls: "bg-green-100 text-green-700" },
};

export const CAMPAIGN_TYPE: Record<CampaignType, { en: string; ar: string }> = {
  PROMOTION: { en: "Promotion", ar: "عرض تسويقي" },
  SURVEY: { en: "Survey", ar: "استبيان" },
};

export const SEND_STATUS: Record<CampaignSendStatus, Label> = {
  PENDING: { en: "Not sent", ar: "لم تُرسل", cls: "bg-gray-100 text-gray-700" },
  SENDING: { en: "Sending", ar: "جارٍ الإرسال", cls: "bg-cyan-100 text-cyan-700" },
  SENT: { en: "Sent", ar: "أُرسلت", cls: "bg-blue-100 text-blue-700" },
  DELIVERED: { en: "Delivered", ar: "وصلت", cls: "bg-indigo-100 text-indigo-700" },
  READ: { en: "Read", ar: "قُرئت", cls: "bg-green-100 text-green-700" },
  FAILED: { en: "Failed", ar: "فشلت", cls: "bg-red-100 text-red-700" },
  SKIPPED: { en: "Opted out", ar: "ألغى الاشتراك", cls: "bg-purple-100 text-purple-700" },
};

/** Calls the marketing API; throws an Error with a text ready to show. */
export async function callApi<T = { ok: true }>(
  url: string,
  init: { method: string; json?: unknown; form?: FormData },
  isEn: boolean,
): Promise<T> {
  let body: unknown = null;
  let ok = false;
  try {
    const res = await fetch(url, {
      method: init.method,
      ...(init.json !== undefined
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.json) }
        : { body: init.form }),
    });
    ok = res.ok;
    body = await res.json();
  } catch {
    ok = false; // offline, or an error page instead of JSON
  }
  if (!ok) throw new Error(errorText((body ?? {}) as ApiError, isEn));
  return body as T;
}
