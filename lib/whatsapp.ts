// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp Cloud API — template messaging service
//
// Template sends are mirrored into WhatsAppMessageLog (see logSend below) and
// listed read-only at /admin/whatsapp-log. Free-form chatbot replies to
// customers are not logged there — see the note above logSend.
//
// Env vars required (add to .env):
//   WHATSAPP_ACCESS_TOKEN      — permanent or long-lived token from Meta Business
//   WHATSAPP_PHONE_NUMBER_ID   — the phone number ID from WhatsApp Cloud API
//   NEXT_PUBLIC_APP_URL        — e.g. https://admin.nassayem.com  (no trailing slash)
//
// ── Templates to register in Meta Business Manager ────────────────────────────
//
//   nassayem_task_assigned  (EN)
//   Body params: {{1}} name, {{2}} title, {{3}} building, {{4}} unit,
//                {{5}} dueDate, {{6}} priority
//   Button (URL, index 0):
//     Text: "View Task"
//     URL:  https://yoursite.com/en/admin/tasks?taskId={{1}}
//
//   nassayem_task_assigned_ar  (AR)
//   Body params: same order
//   Button (URL, index 0):
//     Text: "عرض المهمة"
//     URL:  https://yoursite.com/ar/admin/tasks?taskId={{1}}
//
//   nassayem_task_completed  (EN)
//   Body params: {{1}} name, {{2}} title, {{3}} building,
//                {{4}} completedBy, {{5}} date
//   Button (URL, index 0):
//     Text: "View Task"
//     URL:  https://yoursite.com/en/admin/tasks?taskId={{1}}
//
//   nassayem_task_completed_ar  (AR)
//   Body params: same order
//   Button (URL, index 0):
//     Text: "عرض المهمة"
//     URL:  https://yoursite.com/ar/admin/tasks?taskId={{1}}
//
// ── Example template bodies ───────────────────────────────────────────────────
//
//   nassayem_task_assigned (EN):
//     Hello {{1}} 👋
//     You have been assigned a new task:
//     📋 {{2}}
//     🏢 Building: {{3}}
//     🏠 Unit: {{4}}
//     📅 Due: {{5}}
//     ⚡ Priority: {{6}}
//     Tap the button below to open the task.
//
//   nassayem_task_assigned_ar (AR):
//     مرحباً {{1}} 👋
//     تم تعيين مهمة جديدة لك:
//     📋 {{2}}
//     🏢 المبنى: {{3}}
//     🏠 الوحدة: {{4}}
//     📅 الموعد: {{5}}
//     ⚡ الأولوية: {{6}}
//     اضغط على الزر أدناه لفتح المهمة.
//
//   nassayem_task_completed (EN):
//     Hello {{1}},
//     Great news! A task has been completed ✅
//     📋 {{2}}
//     🏢 Building: {{3}}
//     👤 Completed by: {{4}}
//     📅 Date: {{5}}
//     Tap the button below to view the details.
//
//   nassayem_task_completed_ar (AR):
//     مرحباً {{1}}،
//     تم إنجاز المهمة ✅
//     📋 {{2}}
//     🏢 المبنى: {{3}}
//     👤 أنجزها: {{4}}
//     📅 بتاريخ: {{5}}
//     اضغط على الزر أدناه لعرض التفاصيل.
//
// ── Laundry templates (one pair reused for every stage) ───────────────────────
//
//   nassayem_laundry_update  (EN)
//   nassayem_laundry_update_ar  (AR)
//   Body params (the approved templates have NO name): {{1}} orderCode,
//                {{2}} building, {{3}} status, {{4}} neededDate
//   Button (URL, index 0):
//     Text (EN): "View Order"   URL: https://yoursite.com/en/admin/laundry/{{1}}
//     Text (AR): "عرض الطلب"     URL: https://yoursite.com/ar/admin/laundry/{{1}}
//   ({{1}} on the button = the orderId suffix passed by notifyLaundryUpdate.)
//
//   nassayem_laundry_update (EN) body:
//     Hello 👋
//     Laundry order {{1}} update:
//     🏢 Building: {{2}}
//     🧺 Status: {{3}}
//     📅 Needed by: {{4}}
//     Tap the button below to open the order.
//
//   nassayem_laundry_update_ar (AR) body:
//     مرحبا 👋
//     تحديث طلب الغسيل {{1}}:
//     🏨 المبنى: {{2}}
//     📋 الحالة: {{3}}
//     📅 مطلوب بحلول: {{4}}
//     اضغط على الزر أدناه لفتح الطلب.
//
//   When the order reaches READY, the supervisors receive this message with
//   {{3}} = "Ready for collection" / "جاهز للاستلام".
//
// ── Purchase request templates (AR only, NetSuite-triggered) ─────────────────
//
//   ns_purchase_request_to_approve  (AR)
//   Body params: {{1}} approver name, {{2}} request no., {{3}} building,
//                {{4}} requested by, {{5}} priority, {{6}} estimated total,
//                {{7}} reason
//
//   ns_purchase_request_rejected  (AR)
//   Body params: {{1}} receptionist name, {{2}} request no., {{3}} building,
//                {{4}} rejected by, {{5}} reason
//
//   ns_purchase_request_approved  (AR)
//   Body params: {{1}} receptionist name, {{2}} request no., {{3}} building,
//                {{4}} estimated total, {{5}} approval date
//
//   ns_spend_request_rejected  (AR)
//   Body params: {{1}} employee name, {{2}} request no., {{3}} amount in OMR,
//                {{4}} rejected by, {{5}} reason
//
//   Only to_approve has a URL button — see sendPurchaseRequestTemplate.
//   NetSuite decides who receives which template and supplies {{2}} onwards;
//   {{1}} is filled per recipient. See notifyPurchaseRequest at the bottom of
//   this file and /api/netsuite/purchase-request-notify.
// ─────────────────────────────────────────────────────────────────────────────

import prisma from "@/lib/prisma";

const BASE_URL = "https://graph.facebook.com/v19.0";

// ── Outbound template log ────────────────────────────────────────────────────
// Only template sends are logged — these go to staff numbers and carry the
// escalation detail worth auditing. The chatbot's free-form replies to
// customers are deliberately NOT logged here: that conversation already lives
// in the chatbot conversation history, and mirroring every customer message
// into this table was not the intent. Surfaced read-only at /admin/whatsapp-log.

type LogSendInput = {
  to: string;
  kind: string; // always "template" — free-form sends are not logged
  status: "SENT" | "FAILED" | "SKIPPED";
  templateName?: string;
  language?: string;
  bodyParams?: string[];
  waMessageId?: string;
  error?: unknown;
};

/**
 * Append one row to the outbound log. Never throws and is always awaited:
 * losing a row must not break the send it describes, but the write has to
 * finish before a serverless invocation is frozen.
 */
async function logSend(input: LogSendInput): Promise<void> {
  try {
    await prisma.whatsAppMessageLog.create({
      data: {
        to: input.to,
        kind: input.kind,
        status: input.status,
        templateName: input.templateName ?? null,
        language: input.language ?? null,
        bodyParams: input.bodyParams ?? undefined,
        waMessageId: input.waMessageId ?? null,
        error:
          input.error === undefined
            ? null
            : typeof input.error === "string"
              ? input.error
              : JSON.stringify(input.error),
      },
    });
  } catch (e) {
    console.error("[WhatsApp] Failed to write send log:", e);
  }
}

// ── Shared low-level POST (free-form chatbot messages) ───────────────────────
// Free-form (non-template) messages are allowed inside WhatsApp's 24-hour
// customer-service window, which every inbound customer message opens — so the
// AI chatbot can reply without registered templates.

export type WhatsAppSendResult = { ok: boolean; error?: unknown };

/**
 * senderPhoneNumberId: prefer the `metadata.phone_number_id` from the inbound
 * webhook — the 24-hour customer-service window belongs to the exact number
 * the customer wrote to; replying from a different number is rejected by Meta.
 * Falls back to the WHATSAPP_PHONE_NUMBER_ID env var.
 */
async function postWhatsAppPayload(
  payload: object,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const phoneNumberId = senderPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !token) {
    console.warn("[WhatsApp] Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN — skipping send.");
    const error =
      "WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN env var is missing/empty on this server";
    return { ok: false, error };
  }
  try {
    const res = await fetch(`${BASE_URL}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("[WhatsApp] Send failed:", JSON.stringify(err));
      return { ok: false, error: err };
    }
    return { ok: true };
  } catch (e) {
    console.error("[WhatsApp] Network error:", e);
    return { ok: false, error: String(e) };
  }
}

/** Free-form text message (chatbot replies). WhatsApp caps body at 4096 chars. */
export async function sendWhatsAppText(
  to: string,
  body: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo || !body.trim()) return { ok: false, error: "empty recipient or body" };
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "text",
      text: { body: body.slice(0, 4096), preview_url: true },
    },
    senderPhoneNumberId,
  );
}

/** Upload media to Meta to get a media ID. */
export async function uploadWhatsAppMedia(
  buffer: Buffer,
  mimeType: string,
  filename: string,
  senderPhoneNumberId?: string
): Promise<string | null> {
  const phoneNumberId = senderPhoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) return null;

  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);

  try {
    const res = await fetch(`${BASE_URL}/${phoneNumberId}/media`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: form,
    });
    
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("[WhatsApp] Media upload failed:", JSON.stringify(err));
      return null;
    }
    const data = await res.json() as { id: string };
    return data.id;
  } catch (e) {
    console.error("[WhatsApp] Media upload network error:", e);
    return null;
  }
}

/** Audio by media ID. */
export async function sendWhatsAppAudio(
  to: string,
  mediaId: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo || !mediaId) return { ok: false, error: "empty recipient or mediaId" };
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "audio",
      audio: { id: mediaId },
    },
    senderPhoneNumberId,
  );
}

/** Image by public URL with optional caption (unit gallery photos). */
export async function sendWhatsAppImage(
  to: string,
  urlOrMediaId: string,
  caption?: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "empty recipient" };
  const isUrl = urlOrMediaId.startsWith("http");
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "image",
      image: {
        ...(isUrl ? { link: urlOrMediaId } : { id: urlOrMediaId }),
        ...(caption ? { caption } : {}),
      },
    },
    senderPhoneNumberId,
  );
}

/** Document (e.g. PDF receipt). */
export async function sendWhatsAppDocument(
  to: string,
  urlOrMediaId: string,
  filename?: string,
  caption?: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "empty recipient" };
  const isUrl = urlOrMediaId.startsWith("http");
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "document",
      document: {
        ...(isUrl ? { link: urlOrMediaId } : { id: urlOrMediaId }),
        ...(filename ? { filename } : {}),
        ...(caption ? { caption } : {}),
      },
    },
    senderPhoneNumberId,
  );
}



/** Native location pin (building position). */
export async function sendWhatsAppLocation(
  to: string,
  latitude: number,
  longitude: number,
  name?: string,
  address?: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "empty recipient" };
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "location",
      location: { latitude, longitude, ...(name ? { name } : {}), ...(address ? { address } : {}) },
    },
    senderPhoneNumberId,
  );
}

/**
 * Notify a staff member about a chatbot escalation, in their language.
 * Templates (register both in Meta Business Manager, same 6 body params):
 *   ar → ns_reception_reminder_ar (lang "ar")
 *   en → ns_reception_reminder_en (lang "en_US")
 * Body params: {{1}} building, {{2}} customer, {{3}} phone, {{4}} dates,
 *              {{5}} persons, {{6}} summary
 * `language` defaults to "ar" so existing callers keep the Arabic template.
 * WhatsApp rejects newlines/tabs in template parameters — values are
 * flattened to single-line strings here.
 */
export async function sendChatbotEscalationTemplate(params: {
  to: string; // recipient WhatsApp number, digits only
  language?: "ar" | "en";
  building: string;
  customer: string;
  phone: string;
  dates: string;
  persons: string;
  summary: string;
}): Promise<void> {
  const flat = (s: string) =>
    (s || "غير محدد").replace(/\s+/g, " ").trim().slice(0, 200) || "غير محدد";
  const isEn = params.language === "en";
  const templateName = isEn ? "ns_reception_reminder_en" : "ns_reception_reminder_ar";
  const languageCode = isEn ? "en_US" : "ar";
  await sendTemplate(params.to, templateName, languageCode, [
    flat(params.building),
    flat(params.customer),
    flat(params.phone),
    flat(params.dates),
    flat(params.persons),
    flat(params.summary),
  ]);
}

/** Native contact card (e.g. the call-center number during handoff). */
export async function sendWhatsAppContact(
  to: string,
  contactName: string,
  contactPhone: string,
  senderPhoneNumberId?: string,
): Promise<WhatsAppSendResult> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "empty recipient" };
  return postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      to: cleanTo,
      type: "contacts",
      contacts: [
        {
          name: { formatted_name: contactName, first_name: contactName },
          phones: [{ phone: contactPhone, type: "CELL" }],
        },
      ],
    },
    senderPhoneNumberId,
  );
}

/** Mark an inbound message as read (blue ticks) — polite chatbot UX. */
export async function markWhatsAppMessageRead(
  messageId: string,
  senderPhoneNumberId?: string,
): Promise<void> {
  await postWhatsAppPayload(
    {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    },
    senderPhoneNumberId,
  );
}

// ── Low-level sender ──────────────────────────────────────────────────────────

async function sendTemplate(
  to: string,
  templateName: string,
  languageCode: string,       // "en_US" | "ar"
  bodyParams: string[],
  buttonUrlSuffix?: string,   // dynamic suffix for URL button (e.g. taskId)
): Promise<WhatsAppSendResult> {
  const components: object[] = [
    {
      type: "body",
      parameters: bodyParams.map((text) => ({ type: "text", text })),
    },
  ];

  // Add URL button component when the template has one registered
  if (buttonUrlSuffix !== undefined) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: buttonUrlSuffix }],
    });
  }

  return sendTemplateMessage({ to, templateName, languageCode, components, bodyParams });
}

export type TemplateSendResult = WhatsAppSendResult & {
  waMessageId?: string;
  /** The server has no WhatsApp credentials; nothing was sent. */
  notConfigured?: boolean;
};

/** Sends an approved template with ready-made components, and logs it. */
export async function sendTemplateMessage({
  to,
  templateName,
  languageCode,
  components,
  bodyParams,
}: {
  to: string;
  templateName: string;
  languageCode: string;
  components: object[];
  /** The body values, for the log. */
  bodyParams: string[];
}): Promise<TemplateSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;

  // Strip any non-digit characters just in case
  const cleanTo = to.replace(/\D/g, "");

  const logBase = {
    to: cleanTo,
    kind: "template",
    templateName,
    language: languageCode,
    bodyParams,
  } as const;

  if (!phoneNumberId || !token) {
    const error =
      "WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN env var is missing/empty on this server";
    console.warn("[WhatsApp] Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN — skipping notification.");
    if (cleanTo) {
      await logSend({
        ...logBase,
        status: "SKIPPED",
        error,
      });
    }
    return { ok: false, error, notConfigured: true };
  }

  if (!cleanTo) return { ok: false, error: "empty recipient" };

  const payload = {
    messaging_product: "whatsapp",
    to: cleanTo,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components,
    },
  };

  try {
    const res = await fetch(`${BASE_URL}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      console.error("[WhatsApp] Send failed:", err);
      await logSend({ ...logBase, status: "FAILED", error: err });
      return { ok: false, error: err };
    }
    const data = await res.json().catch(() => ({}) as Record<string, any>);
    const waMessageId: string | undefined = data?.messages?.[0]?.id;
    await logSend({ ...logBase, status: "SENT", waMessageId });
    return { ok: true, waMessageId };
  } catch (e) {
    console.error("[WhatsApp] Network error:", e);
    await logSend({ ...logBase, status: "FAILED", error: String(e) });
    return { ok: false, error: String(e) };
  }
}

// ── Notification helpers ──────────────────────────────────────────────────────

type AssignedUser = {
  name: string | null;
  whatsappNumber: string | null;
  preferredLanguage: string;
};

type NotifyUser = {
  name: string | null;
  whatsappNumber: string | null;
  preferredLanguage: string;
};

/**
 * Notify the assigned user when a new task is created for them.
 * Template: nassayem_task_assigned (EN) / nassayem_task_assigned_ar (AR)
 * Params: [1] name, [2] title, [3] building, [4] unit, [5] dueDate, [6] priority
 * Button URL suffix: taskId
 */
export async function notifyTaskAssigned({
  assignee,
  taskTitle,
  buildingName,
  unitName,
  dueDate,
  priority,
  taskId,
}: {
  assignee: AssignedUser;
  taskTitle: string;
  buildingName: string;
  unitName: string;   // pass "" or "Common Area" when there is no unit
  dueDate: Date;
  priority: string;
  taskId: string;
}): Promise<void> {
  if (!assignee.whatsappNumber) return;

  const isAr = assignee.preferredLanguage === "ar";
  const langCode = isAr ? "ar" : "en_US";
  const name = assignee.name ?? "Team Member";

  const dueDateStr = dueDate.toLocaleDateString(isAr ? "ar-OM" : "en-GB", {
    day: "2-digit", month: "2-digit", year: "numeric",
  });

  const priorityLabels: Record<string, { en: string; ar: string }> = {
    LOW: { en: "Low", ar: "منخفضة" },
    MEDIUM: { en: "Medium", ar: "متوسطة" },
    HIGH: { en: "High", ar: "عالية" },
    URGENT: { en: "Urgent", ar: "عاجلة" },
  };
  const priorityLabel = isAr
    ? (priorityLabels[priority]?.ar ?? priority)
    : (priorityLabels[priority]?.en ?? priority);

  const unitDisplay = unitName || (isAr ? "منطقة مشتركة" : "Common Area");
  const templateName = isAr ? "nassayem_task_assigned_ar" : "nassayem_task_assigned";

  // Fire-and-forget — don't block the task creation
  sendTemplate(assignee.whatsappNumber, templateName, langCode, [
    name,
    taskTitle,
    buildingName,
    unitDisplay,
    dueDateStr,
    priorityLabel,
  ], taskId).catch(console.error);
}

/**
 * Notify users (managers, supervisors, and the task creator) when a task is completed.
 * Template: nassayem_task_completed (EN) / nassayem_task_completed_ar (AR)
 * Params: [1] name, [2] title, [3] building, [4] completedBy, [5] date
 * Button URL suffix: taskId
 */
export async function notifyTaskCompleted({
  notifyUsers,
  taskTitle,
  completedByName,
  buildingName,
  completedAt,
  taskId,
}: {
  notifyUsers: NotifyUser[];
  taskTitle: string;
  completedByName: string;
  buildingName: string;
  completedAt: Date;
  taskId: string;
}): Promise<void> {
  const dateStr = (lang: string) =>
    completedAt.toLocaleDateString(lang === "ar" ? "ar-OM" : "en-GB", {
      day: "2-digit", month: "2-digit", year: "numeric",
    });

  for (const user of notifyUsers) {
    if (!user.whatsappNumber) continue;
    const isAr = user.preferredLanguage === "ar";
    const langCode = isAr ? "ar" : "en_US";
    const name = user.name ?? "Team Member";
    const templateName = isAr ? "nassayem_task_completed_ar" : "nassayem_task_completed";

    sendTemplate(user.whatsappNumber, templateName, langCode, [
      name,
      taskTitle,
      buildingName,
      completedByName,
      dateStr(user.preferredLanguage),
    ], taskId).catch(console.error);
  }
}

/**
 * Notify one or more users about a laundry order status change. A single
 * template pair covers every stage — the localized status label carries the
 * meaning (e.g. "Ready for collection", "Out for delivery").
 *
 * Template: nassayem_laundry_update (EN) / nassayem_laundry_update_ar (AR)
 * Params: [1] orderCode, [2] building, [3] status, [4] neededDate (no name)
 * Button URL suffix: orderId  →  /{locale}/admin/laundry?orderId={{1}}
 *
 * Fire-and-forget and self-disabling: if the WhatsApp credentials or template
 * are not configured, sendTemplate simply logs and returns.
 */
// ── TESTING SWITCH ───────────────────────────────────────────────────────────
// While the laundry module is being built, every laundry WhatsApp message is
// redirected to this number instead of the real staff. The message still goes
// out once per intended recipient, with that person's name in {{1}} so you can
// see who it would have reached. Set to null to go live with real numbers.
const LAUNDRY_TEST_REDIRECT_NUMBER: string | null = null;

export async function notifyLaundryUpdate({
  recipients,
  orderCode,
  buildingName,
  orderId,
  statusLabelEn,
  statusLabelAr,
  neededDate,
}: {
  recipients: NotifyUser[];
  orderCode: string;
  buildingName: string;
  orderId: string;
  statusLabelEn: string;
  statusLabelAr: string;
  neededDate: Date;
}): Promise<void> {
  for (const user of recipients) {
    if (!user.whatsappNumber) continue;
    const isAr = user.preferredLanguage === "ar";
    const langCode = isAr ? "ar" : "en_US";
    const toNumber = LAUNDRY_TEST_REDIRECT_NUMBER ?? user.whatsappNumber;
    const templateName = isAr
      ? "nassayem_laundry_update_ar"
      : "nassayem_laundry_update";
    const neededStr = neededDate.toLocaleDateString(isAr ? "ar-OM" : "en-GB", {
      day: "2-digit", month: "2-digit", year: "numeric",
    });

    sendTemplate(
      toNumber,
      templateName,
      langCode,
      [orderCode, buildingName, isAr ? statusLabelAr : statusLabelEn, neededStr],
      orderId,
    ).catch(console.error);
  }
}

// ── Purchase request notifications (NetSuite-triggered) ──────────────────────
// NetSuite owns these notifications: a user event fires on every purchase
// request status change — including the supervisor decisions made on this
// website, which are saved through the NetSuite API — and POSTs a single event
// to /api/netsuite/purchase-request-notify. This website only sends what that
// event asks for. Nothing here is called from the supervisor decision action;
// doing so would message everyone twice.

/**
 * Templates approved with a dynamic URL button (index 0). Its {{1}} is the
 * recipient's link suffix for https://www.nassayem.com/pr/{{1}} — see
 * app/[locale]/pr/[slug]/route.ts.
 */
const PURCHASE_REQUEST_BUTTON_TEMPLATES: ReadonlySet<string> = new Set([
  "ns_purchase_request_to_approve",
]);

/** The templates NetSuite may ask for, with their total body-variable count. */
export const PURCHASE_REQUEST_TEMPLATES = {
  ns_purchase_request_to_approve: 7,
  ns_purchase_request_rejected: 5,
  ns_purchase_request_approved: 5,
  ns_spend_request_rejected: 5,
} as const;

export type PurchaseRequestTemplate = keyof typeof PURCHASE_REQUEST_TEMPLATES;

export function isPurchaseRequestTemplate(
  value: string,
): value is PurchaseRequestTemplate {
  return Object.prototype.hasOwnProperty.call(PURCHASE_REQUEST_TEMPLATES, value);
}

/**
 * One template send for a purchase request.
 *
 * Body parameters, plus the URL button for the templates in
 * PURCHASE_REQUEST_BUTTON_TEMPLATES. Only those get a button component: Meta
 * rejects one the template does not declare. A button template without a
 * suffix is not sent, since Meta would reject the missing parameter.
 *
 * Reuses the shared postWhatsAppPayload + logSend, so the send is logged to
 * WhatsAppMessageLog and shows on /admin/whatsapp-log like every other
 * template. Note waMessageId is not captured on this path, because
 * postWhatsAppPayload does not surface the Graph response body.
 *
 * Unlike sendTemplate this returns a result, because the endpoint has to
 * report { sent, failed } back to NetSuite.
 */
async function sendPurchaseRequestTemplate(
  to: string,
  templateName: PurchaseRequestTemplate,
  languageCode: string,
  bodyParams: string[],
  buttonSuffix?: string,
): Promise<{ ok: boolean; error?: string }> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "empty recipient" };

  const hasButton = PURCHASE_REQUEST_BUTTON_TEMPLATES.has(templateName);
  if (hasButton && !buttonSuffix) {
    console.error(`[WhatsApp] ${templateName} to ${cleanTo}: no button suffix, not sent`);
    return { ok: false, error: "no button suffix" };
  }

  const logBase = {
    to: cleanTo,
    kind: "template",
    templateName,
    language: languageCode,
    bodyParams,
  } as const;

  const result = await postWhatsAppPayload({
    messaging_product: "whatsapp",
    to: cleanTo,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components: [
        {
          type: "body",
          parameters: bodyParams.map((text) => ({ type: "text", text })),
        },
        ...(hasButton
          ? [
              {
                type: "button",
                sub_type: "url",
                index: "0",
                parameters: [{ type: "text", text: buttonSuffix }],
              },
            ]
          : []),
      ],
    },
  });

  // A missing token/phone-number-id is a configuration gap, not a send
  // failure — logged as SKIPPED so it is distinguishable in the log.
  const isConfigGap =
    typeof result.error === "string" && result.error.includes("env var is missing");

  await logSend({
    ...logBase,
    status: result.ok ? "SENT" : isConfigGap ? "SKIPPED" : "FAILED",
    error: result.ok ? undefined : result.error,
  });

  if (result.ok) return { ok: true };
  // Graph errors arrive as { error: { message, error_data: { details } } }.
  const graph = (result.error as { error?: { message?: string; error_data?: { details?: string } } })
    ?.error;
  const error =
    typeof result.error === "string"
      ? result.error
      : [graph?.message, graph?.error_data?.details].filter(Boolean).join(" — ") ||
        "WhatsApp send failed";
  return { ok: false, error };
}

export type PurchaseRequestRecipient = {
  name: string;
  phone: string;
  /** This recipient's URL-button suffix (button templates only). */
  buttonSuffix?: string;
};

/**
 * Sends one purchase request template to every recipient, in parallel.
 *
 * `params` are the body variables from {{2}} onwards, already cleaned by
 * NetSuite; each recipient's own name is prepended as {{1}}.
 *
 * Duplicate phone numbers are collapsed on the digits-only form, so
 * "+968 9859 0405" and "96898590405" count as one recipient — during testing
 * every NetSuite recipient is the same number. The first occurrence wins, so
 * an explicitly named recipient keeps their name over a later duplicate.
 *
 * Sends are awaited: on serverless, a floating promise can be frozen before
 * the request completes.
 */
export async function notifyPurchaseRequest({
  template,
  language = "ar",
  recipients,
  params,
}: {
  template: PurchaseRequestTemplate;
  language?: string;
  recipients: PurchaseRequestRecipient[];
  params: string[];
}): Promise<{ sent: number; failed: number; recipients: number; error?: string }> {
  const unique = new Map<string, PurchaseRequestRecipient>();
  for (const r of recipients) {
    const digits = (r?.phone ?? "").replace(/\D/g, "");
    if (!digits) continue;
    if (!unique.has(digits)) {
      unique.set(digits, { name: r.name, phone: digits, buttonSuffix: r.buttonSuffix });
    }
  }

  const targets = [...unique.values()];
  if (targets.length === 0) return { sent: 0, failed: 0, recipients: 0 };

  const results = await Promise.all(
    targets.map((r) =>
      sendPurchaseRequestTemplate(
        r.phone,
        template,
        language,
        [r.name, ...params],
        r.buttonSuffix,
      ).catch<{ ok: boolean; error?: string }>(
        // sendPurchaseRequestTemplate already handles its own errors; this is
        // belt-and-braces so one rejection cannot sink the whole batch.
        (e) => {
          console.error("[WhatsApp] purchase request send threw:", e);
          return { ok: false, error: String(e) };
        },
      ),
    ),
  );

  const sent = results.filter((r) => r.ok).length;
  return {
    sent,
    failed: results.length - sent,
    recipients: targets.length,
    // First failure's reason, for callers that report it back to NetSuite.
    error: results.find((r) => !r.ok)?.error,
  };
}

// ── Cashback (NetSuite-triggered, daily) ─────────────────────────────────────
// NetSuite's daily cashback job POSTs one event per guest to
// app/api/netsuite/cashback-notify. NetSuite decides who is messaged and with
// which values; this only sends.

/**
 * Allowed cashback templates → Meta language code and number of body
 * variables. Body parameters only (no header variables, no buttons). The
 * event's `language` must match. Add a template with one line here.
 *   offer:    {{1}} guest name, {{2}} balance with currency ("2.50 ر.ع" / "OMR 2.50").
 *   referral: {{1}} referrer name, {{2}} amount added, {{3}} current balance —
 *             sent to a referrer for each night their friend stays.
 */
export const CASHBACK_TEMPLATES = {
  ns_cashback_offer_ar: { language: "ar", params: 2 },
  ns_cashback_offer_en: { language: "en", params: 2 },
  ns_cashback_referral_ar: { language: "ar", params: 3 },
  ns_cashback_referral_en: { language: "en", params: 3 },
} as const;

export type CashbackTemplate = keyof typeof CASHBACK_TEMPLATES;

export function isCashbackTemplate(value: string): value is CashbackTemplate {
  return Object.prototype.hasOwnProperty.call(CASHBACK_TEMPLATES, value);
}

/** Meta's error payload (or a network/config message) as one short line. */
function describeWhatsAppError(error: unknown): string {
  if (!error) return "Unknown WhatsApp error";
  if (typeof error === "string") return error;
  const e = (error as { error?: { message?: string; code?: number; error_data?: { details?: string } } })
    .error;
  if (e?.message) {
    const details = e.error_data?.details ? ` — ${e.error_data.details}` : "";
    return `${e.code ? `(#${e.code}) ` : ""}${e.message}${details}`;
  }
  return JSON.stringify(error);
}

/**
 * Sends one cashback template. `params` are all the body variables in order,
 * already cleaned by NetSuite. Logged to WhatsAppMessageLog like every other
 * template; returns the reason on failure so NetSuite can log it.
 */
export async function notifyCashback({
  to,
  template,
  language = "ar",
  params,
}: {
  to: string;
  template: CashbackTemplate;
  language?: string;
  params: string[];
}): Promise<{ ok: boolean; error?: string }> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, error: "phone has no digits" };

  const result = await postWhatsAppPayload({
    messaging_product: "whatsapp",
    to: cleanTo,
    type: "template",
    template: {
      name: template,
      language: { code: language },
      components: [
        {
          type: "body",
          parameters: params.map((text) => ({ type: "text", text })),
        },
      ],
    },
  });

  const isConfigGap =
    typeof result.error === "string" && result.error.includes("env var is missing");

  await logSend({
    to: cleanTo,
    kind: "template",
    templateName: template,
    language,
    bodyParams: params,
    status: result.ok ? "SENT" : isConfigGap ? "SKIPPED" : "FAILED",
    error: result.ok ? undefined : result.error,
  });

  return result.ok ? { ok: true } : { ok: false, error: describeWhatsAppError(result.error) };
}

// ── Stay feedback (NetSuite-triggered, after checkout) ───────────────────────

/**
 * Template ns_stay_feedback (AR) — "thank you for your stay" with two buttons:
 *   0: URL   "قيّم إقامتك"   https://www.nassayem.com/rate/{{1}}
 *   1: phone "تواصل معنا"    (static call-centre number, no parameter)
 * Body variables: {{1}} guest first name, {{2}} building name.
 * Only the URL button carries a parameter — the guest's rating token.
 */
export const STAY_FEEDBACK_TEMPLATE = "ns_stay_feedback";

export async function notifyStayFeedback({
  to,
  name,
  building,
  token,
  language = "ar",
}: {
  to: string;
  name: string;
  building: string;
  token: string;
  language?: string;
}): Promise<{ ok: boolean; status: "SENT" | "FAILED" | "SKIPPED" }> {
  const cleanTo = to.replace(/\D/g, "");
  if (!cleanTo) return { ok: false, status: "SKIPPED" };

  // Body variables may not contain newlines/tabs or be empty (Meta rejects them).
  const clean = (v: string, fallback: string) =>
    v.replace(/\s+/g, " ").trim().slice(0, 100) || fallback;
  const bodyParams = [clean(name, "عميلنا العزيز"), clean(building, "نسائم صلالة")];

  const result = await postWhatsAppPayload({
    messaging_product: "whatsapp",
    to: cleanTo,
    type: "template",
    template: {
      name: STAY_FEEDBACK_TEMPLATE,
      language: { code: language },
      components: [
        {
          type: "body",
          parameters: bodyParams.map((text) => ({ type: "text", text })),
        },
        {
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [{ type: "text", text: token }],
        },
      ],
    },
  });

  const isConfigGap =
    typeof result.error === "string" && result.error.includes("env var is missing");
  const status = result.ok ? "SENT" : isConfigGap ? "SKIPPED" : "FAILED";

  // The token is deliberately not logged: it is the guest's private link.
  await logSend({
    to: cleanTo,
    kind: "template",
    templateName: STAY_FEEDBACK_TEMPLATE,
    language,
    bodyParams,
    status,
    error: result.ok ? undefined : result.error,
  });

  return { ok: result.ok, status };
}
