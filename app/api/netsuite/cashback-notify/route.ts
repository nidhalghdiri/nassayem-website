/**
 * Inbound API for NetSuite — cashback WhatsApp messages.
 *
 * Every morning a NetSuite job credits the nights stayed, then POSTs one event
 * per guest here. NetSuite keeps the balance and decides who is messaged and
 * with which values; this endpoint only sends the template.
 *
 * We:
 *   1. Verify the shared secret (Authorization: Bearer or x-nassayem-secret,
 *      checked against NETSUITE_CASHBACK_NOTIFY_SECRET). NetSuite's
 *      server-side N/https drops x-netsuite-* headers, so those are not used.
 *   2. Validate the template (CASHBACK_TEMPLATES: ns_cashback_offer_ar/_en,
 *      ns_cashback_referral_ar/_en), that `language` matches it, and its parameter
 *      count.
 *   3. Claim the idempotencyKey in CashbackNotification. A key already SENT is
 *      not sent again; a FAILED one is retried.
 *   4. Send through notifyCashback (logged to WhatsAppMessageLog), awaited.
 *
 * Once authenticated and valid it always answers 200. NetSuite marks the guest
 * as notified only on `sent: true`, and otherwise retries the next morning (up
 * to 3 days), so a refused send is { ok: true, sent: false, error }.
 *
 * In NetSuite's test mode `phone` is the tester's number and `test` is true.
 * It is sent normally; the flag is only recorded.
 */

import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { verifyCashbackNotifySecret } from "@/lib/netsuite";
import {
  CASHBACK_TEMPLATES,
  isCashbackTemplate,
  notifyCashback,
} from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-nassayem-secret",
  "Access-Control-Max-Age": "86400",
};

/**
 * A PENDING claim older than this is treated as abandoned (the function died
 * mid-send) and may be taken over by a retry. Sends take a few seconds.
 */
const STALE_PENDING_MS = 2 * 60 * 1000;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

type CashbackBody = {
  template?: string;
  language?: string;
  customerId?: string | number;
  phone?: string | number;
  /** All body variables in order: [{{1}} name, {{2}} balance]. */
  params?: unknown[];
  idempotencyKey?: string;
  test?: boolean;
};

function badRequest(message: string, details?: unknown) {
  return NextResponse.json(
    { ok: false, error: message, details },
    { status: 400, headers: CORS_HEADERS },
  );
}

function jsonOk<T extends object>(body: T) {
  return NextResponse.json(body, { status: 200, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  // Short correlation id so every line for one request can be grep'd together.
  const reqId = crypto.randomBytes(4).toString("hex");
  const tag = `[ns-cashback-wa ${reqId}]`;
  const log = (...args: unknown[]) => console.log(tag, ...args);

  try {
    // 1. Auth ──────────────────────────────────────────────────────────────
    const bearer = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    const providedSecret = bearer ?? req.headers.get("x-nassayem-secret");
    if (!verifyCashbackNotifySecret(providedSecret)) {
      // Never log either secret — these shape hints are enough to diagnose.
      const expected = process.env.NETSUITE_CASHBACK_NOTIFY_SECRET;
      const fp = (s: string | null | undefined) =>
        s ? crypto.createHash("sha256").update(s).digest("hex").slice(0, 8) : null;
      log("✖ 401 Unauthorized", {
        secretConfigured: !!expected,
        headerProvided: !!providedSecret,
        expectedLen: expected?.length ?? 0,
        providedLen: providedSecret?.length ?? 0,
        expectedFp: fp(expected),
        providedFp: fp(providedSecret),
      });
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: CORS_HEADERS },
      );
    }

    // 2. Parse + validate ──────────────────────────────────────────────────
    let body: CashbackBody;
    try {
      body = (await req.json()) as CashbackBody;
    } catch {
      log("✖ 400 invalid JSON body");
      return badRequest("Invalid JSON body");
    }

    const { template, language: rawLanguage, params: rawParams, test = false } = body ?? {};
    const customerId = String(body?.customerId ?? "").trim();
    const phone = String(body?.phone ?? "").replace(/\D/g, "");
    const idempotencyKey = String(body?.idempotencyKey ?? "").trim();

    if (!template || typeof template !== "string" || !isCashbackTemplate(template)) {
      log("✖ 400 unknown template ->", template);
      return badRequest("Unknown template", {
        template,
        allowed: Object.keys(CASHBACK_TEMPLATES),
      });
    }
    const spec = CASHBACK_TEMPLATES[template];

    // The language must be the one the template was approved in on Meta
    // (ar for _ar, en for _en). Omitted → the template's own language.
    const language = rawLanguage ?? spec.language;
    if (language !== spec.language) {
      log(`✖ 400 ${template} requires language "${spec.language}", got`, rawLanguage);
      return badRequest(
        `${template} requires language "${spec.language}", got "${String(rawLanguage)}"`,
      );
    }

    const expectedParams = spec.params;
    if (!Array.isArray(rawParams) || rawParams.length !== expectedParams) {
      log(`✖ 400 ${template} needs ${expectedParams} params, got`, rawParams);
      return badRequest(
        `${template} expects exactly ${expectedParams} params, got ${
          Array.isArray(rawParams) ? rawParams.length : typeof rawParams
        }`,
      );
    }
    if (!phone) return badRequest("phone is required (digits with country code)");
    if (!customerId) return badRequest("customerId is required");
    if (!idempotencyKey) return badRequest("idempotencyKey is required");

    // Meta rejects a non-text body parameter; NetSuite already cleans these.
    const params = rawParams.map((p) => String(p ?? ""));
    const isTest = test === true;
    log("✓ valid", { template, language, customerId, phone, idempotencyKey, test: isTest });

    // 3. Idempotency claim ─────────────────────────────────────────────────
    try {
      await prisma.cashbackNotification.create({
        data: { idempotencyKey, customerId, phone, template, status: "PENDING", test: isTest },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;

      const existing = await prisma.cashbackNotification.findUnique({
        where: { idempotencyKey },
        select: { status: true },
      });
      if (existing?.status === "SENT") {
        log("↩ duplicate — already sent, not sending again");
        return jsonOk({ ok: true, sent: true, duplicate: true });
      }

      // Retry a FAILED key, or take over an abandoned PENDING one. The
      // conditional update means only one concurrent retry wins the claim.
      const claimed = await prisma.cashbackNotification.updateMany({
        where: {
          idempotencyKey,
          OR: [
            { status: "FAILED" },
            { status: "PENDING", updatedAt: { lt: new Date(Date.now() - STALE_PENDING_MS) } },
          ],
        },
        data: {
          status: "PENDING",
          attempts: { increment: 1 },
          phone,
          customerId,
          template,
          test: isTest,
        },
      });
      if (claimed.count === 0) {
        log("↩ same key is being sent right now — not sending twice");
        return jsonOk({ ok: true, sent: false, error: "Already being sent (concurrent retry)" });
      }
      log("↻ retrying previously failed key");
    }

    // 4. Send ──────────────────────────────────────────────────────────────
    const result = await notifyCashback({ to: phone, template, language, params });

    try {
      await prisma.cashbackNotification.update({
        where: { idempotencyKey },
        data: result.ok
          ? { status: "SENT", error: null }
          : { status: "FAILED", error: result.error ?? "Unknown error" },
      });
    } catch (e) {
      // The message's fate is already decided; report it truthfully anyway.
      console.error(`${tag} ✖ could not record send status:`, e);
    }

    if (result.ok) {
      log("✓ sent");
      return jsonOk({ ok: true, sent: true });
    }
    log("✖ WhatsApp refused:", result.error);
    return jsonOk({ ok: true, sent: false, error: result.error });
  } catch (err) {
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
