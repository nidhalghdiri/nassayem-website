/**
 * Inbound API for NetSuite — purchase request WhatsApp notifications.
 *
 * NetSuite owns these notifications. A user event fires on every purchase
 * request status change — including the supervisor decisions made on this
 * website, which are saved through the NetSuite API — and POSTs one event
 * here. NetSuite decides who is notified and with which template; this
 * endpoint only sends the messages. Nothing is sent from the supervisor
 * decision action, or everyone would be messaged twice.
 *
 * We:
 *   1. Verify the shared secret (Authorization: Bearer, x-nassayem-secret or
 *      x-netsuite-secret header, checked against NETSUITE_PUR_REQ_NOTIFY_SECRET
 *      — its own secret, not the payment-link endpoint's). NetSuite's
 *      server-side N/https drops x-netsuite-* headers, so the user event sends
 *      the other two.
 *   2. Validate the template name and its body-parameter count.
 *   3. Resolve recipients (NetSuite-supplied, plus website supervisors when
 *      the request is waiting for the supervisor), de-duplicated by phone.
 *   4. Send the template to each, in parallel, and await them all.
 *
 * Always answers 200 with { sent, failed } once authenticated and valid: a
 * failed WhatsApp send is logged to WhatsAppMessageLog, not turned into a 500.
 * NetSuite writes the response to its script log and never retries, so the
 * response body is the only diagnostic available.
 *
 * Exception: ns_spend_request_rejected (spend requests share this endpoint)
 * always has exactly one recipient, so there a failed send is the whole event
 * failing. It answers 400 without a usable phone and 502 with Meta's error.
 */

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import prisma from "@/lib/prisma";
import { verifyPurchaseRequestNotifySecret } from "@/lib/netsuite";
import {
  PURCHASE_REQUEST_TEMPLATES,
  isPurchaseRequestTemplate,
  notifyPurchaseRequest,
  type PurchaseRequestRecipient,
} from "@/lib/whatsapp";

// CORS — matches the payment-link route. The endpoint is protected by the
// x-netsuite-secret header check, so allowing any origin to *attempt* a
// request is safe; only requests with the right secret get a useful response.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, x-netsuite-secret",
  "Access-Control-Max-Age": "86400",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

type NotifyBody = {
  template?: string;
  language?: string;
  requestId?: string;
  requestNumber?: string;
  includeSupervisors?: boolean;
  /** buttonSuffix: this recipient's link suffix, e.g. "ns-<rectype>-<id>" for NetSuite users. */
  recipients?: { name?: string; phone?: string; buttonSuffix?: string }[];
  /** Body variables from {{2}} onwards, already cleaned by NetSuite. */
  params?: string[];
  /**
   * Default URL-button suffix (the request id), used for supervisors and for
   * any recipient without its own. Only sent for templates with a button.
   */
  buttonSuffix?: string;
};

/** A button suffix /pr/[slug] understands: "<id>" or "ns-<rectype>-<id>". */
function cleanButtonSuffix(value: unknown): string | undefined {
  const text = String(value ?? "").trim();
  return /^(ns-\d+-)?\d+$/.test(text) ? text : undefined;
}

/** Fallback for a supervisor with no name set, since {{1}} may never be empty. */
const SUPERVISOR_FALLBACK_NAME = "المشرف";

function badRequest(message: string, details?: unknown) {
  return NextResponse.json(
    { ok: false, error: message, details },
    { status: 400, headers: CORS_HEADERS },
  );
}

function jsonOk<T extends object>(body: T, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  // Short correlation id so every line for one request can be grep'd together.
  const reqId = crypto.randomBytes(4).toString("hex");
  const tag = `[ns-pur-req-wa ${reqId}]`;
  const log = (...args: unknown[]) => console.log(tag, ...args);

  try {
    log("▶ POST received", req.headers.get("origin") ?? "(no origin)");

    // 1. Auth ──────────────────────────────────────────────────────────────
    // Purchase request notifications have their own secret, separate from the
    // payment-link endpoint's NETSUITE_INBOUND_SECRET: different NetSuite
    // scripts call them, so one secret leaking or being rotated cannot affect
    // the other, and this one cannot be replayed to create payment links.
    // NetSuite's server-side N/https silently drops x-netsuite-* headers (seen
    // via debug-secret: the header never reached Vercel), so the user event
    // sends Authorization: Bearer and x-nassayem-secret instead.
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const providedSecret =
      bearer ??
      req.headers.get("x-nassayem-secret") ??
      req.headers.get("x-netsuite-secret");
    const expectedSecret = process.env.NETSUITE_PUR_REQ_NOTIFY_SECRET;
    // Never log either secret. These shape hints are enough to tell a missing
    // header from a stale value from a mangled one, which is what a 401 from
    // NetSuite actually needs to be diagnosed.
    const fingerprint = (s: string | null | undefined) =>
      s ? crypto.createHash("sha256").update(s).digest("hex").slice(0, 8) : null;
    log("auth check:", {
      secretConfigured: !!expectedSecret,
      headerProvided: !!providedSecret,
      expectedLen: expectedSecret?.length ?? 0,
      providedLen: providedSecret?.length ?? 0,
      lengthsMatch:
        !!expectedSecret &&
        !!providedSecret &&
        expectedSecret.length === providedSecret.length,
      // Same value → same fingerprint. Different → the values genuinely differ,
      // without revealing either one.
      expectedFp: fingerprint(expectedSecret),
      providedFp: fingerprint(providedSecret),
    });
    if (!verifyPurchaseRequestNotifySecret(providedSecret)) {
      log("✖ 401 Unauthorized — secret missing/mismatch. Nothing sent.");
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }
    log("✓ auth ok");

    // 2. Parse + validate ──────────────────────────────────────────────────
    const rawText = await req.text();
    log("raw body:", rawText.slice(0, 2000));
    let body: NotifyBody;
    try {
      body = JSON.parse(rawText) as NotifyBody;
    } catch {
      log("✖ 400 invalid JSON body");
      return badRequest("Invalid JSON body");
    }

    const {
      template,
      language = "ar",
      requestId,
      requestNumber,
      includeSupervisors = false,
      recipients: rawRecipients,
      params: rawParams,
      buttonSuffix: rawButtonSuffix,
    } = body ?? {};

    if (!template || typeof template !== "string") {
      log("✖ 400 validation: template missing");
      return badRequest("template is required");
    }
    if (!isPurchaseRequestTemplate(template)) {
      log("✖ 400 validation: unknown template ->", template);
      return badRequest("Unknown template", {
        template,
        allowed: Object.keys(PURCHASE_REQUEST_TEMPLATES),
      });
    }

    if (!Array.isArray(rawParams)) {
      log("✖ 400 validation: params not an array ->", typeof rawParams);
      return badRequest("params must be an array");
    }
    // PURCHASE_REQUEST_TEMPLATES counts every body variable including {{1}},
    // the recipient's name, which is added per recipient — so the event
    // carries one fewer: {{2}} onwards.
    const expectedParams = PURCHASE_REQUEST_TEMPLATES[template] - 1;
    if (rawParams.length !== expectedParams) {
      log(
        `✖ 400 validation: ${template} needs ${expectedParams} params, got ${rawParams.length}`,
      );
      return badRequest(
        `${template} expects ${expectedParams} params ({{2}} onwards), got ${rawParams.length}`,
      );
    }
    // Meta rejects a non-text body parameter, so coerce defensively — NetSuite
    // already cleans these (no newlines, never empty, max 300 chars).
    const params = rawParams.map((p) => String(p ?? ""));

    if (rawRecipients !== undefined && !Array.isArray(rawRecipients)) {
      log("✖ 400 validation: recipients not an array ->", typeof rawRecipients);
      return badRequest("recipients must be an array when present");
    }
    log("✓ validation passed", { template, language, requestId, requestNumber });

    const isSpendRequest = template === "ns_spend_request_rejected";

    // 3. Resolve recipients ────────────────────────────────────────────────
    // NetSuite-side people first (accountants, GM, or the receptionist), so a
    // recipient NetSuite named explicitly wins the de-duplication over the
    // same number picked up from the supervisor list.
    // Button links: supervisors open the request on this website (the
    // request id); NetSuite users get their own suffix from NetSuite.
    const defaultSuffix =
      cleanButtonSuffix(rawButtonSuffix) ?? cleanButtonSuffix(requestId);
    const netsuiteRecipients: PurchaseRequestRecipient[] = (rawRecipients ?? [])
      .map((r) => ({
        name: String(r?.name ?? "").trim(),
        phone: String(r?.phone ?? "").trim(),
        buttonSuffix: cleanButtonSuffix(r?.buttonSuffix) ?? defaultSuffix,
      }))
      .filter((r) => r.phone.replace(/\D/g, "") !== "");

    // includeSupervisors is set only while the request waits for the
    // supervisor — then EVERY website supervisor with a WhatsApp number is
    // notified, since any of them may act on it (/admin/purchase-requests is
    // not building-scoped for supervisors).
    let supervisorRecipients: PurchaseRequestRecipient[] = [];
    if (includeSupervisors === true) {
      const supervisors = await prisma.adminUser.findMany({
        where: { role: "SUPERVISOR", whatsappNumber: { not: null } },
        select: { name: true, whatsappNumber: true },
      });
      supervisorRecipients = supervisors
        .map((s) => ({
          name: s.name?.trim() || SUPERVISOR_FALLBACK_NAME,
          phone: (s.whatsappNumber ?? "").trim(),
          buttonSuffix: defaultSuffix,
        }))
        .filter((s) => s.phone.replace(/\D/g, "") !== "");
      log(
        `supervisors: ${supervisors.length} with a number, ${supervisorRecipients.length} usable`,
      );
    }

    const allRecipients = [...netsuiteRecipients, ...supervisorRecipients];
    if (allRecipients.length === 0) {
      if (isSpendRequest) {
        log("✖ 400 spend request without a usable recipient phone");
        return badRequest("No recipient with a valid phone");
      }
      // Not an error: NetSuite may legitimately send an empty list (e.g. no
      // accountant configured). Report it so the script log shows why.
      log("↩ no recipients to notify — nothing sent");
      return jsonOk({ ok: true, sent: 0, failed: 0, recipients: 0 });
    }

    // 4. Send ──────────────────────────────────────────────────────────────
    const { sent, failed, recipients, error } = await notifyPurchaseRequest({
      template,
      language,
      recipients: allRecipients,
      params,
    });

    log(
      `✓ done — ${recipients} unique of ${allRecipients.length} given; sent=${sent} failed=${failed}`,
    );
    if (isSpendRequest && failed > 0) {
      return jsonOk(
        { ok: false, error: (error ?? "WhatsApp send failed").slice(0, 300), sent, failed },
        502,
      );
    }
    return jsonOk({ ok: true, sent, failed, recipients });
  } catch (err) {
    // Anything unexpected (e.g. DB error) — log it instead of failing silently.
    console.error(`${tag} ✖ UNHANDLED ERROR:`, err);
    return NextResponse.json(
      {
        ok: false,
        error: "Internal error",
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
