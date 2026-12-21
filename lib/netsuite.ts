/**
 * NetSuite integration helpers.
 *
 * Two directions:
 *  1. Inbound: NetSuite → website. Authenticated by a shared secret in the
 *     "x-netsuite-secret" header (env: NETSUITE_INBOUND_SECRET).
 *  2. Outbound: website → NetSuite. Authenticated by a pre-issued M2M access
 *     token (env: NETSUITE_M2M_TOKEN) sent as a Bearer token.
 */

// Top-level reads removed to avoid build-time inlining issues

export type NetsuitePaymentSyncPayload = {
  netsuiteReservationId: string;
  netsuiteReservationRef?: string | null;
  amount: number;
  currency: string;
  paidAt: string; // ISO timestamp
  smartpayOrderId: string;
  smartpayBankRefNo?: string | null;
  customerEmail?: string | null;
  customerName: string;
  paymentLinkId: string; // our internal NetsuitePayment.id, for traceability
};

/**
 * Compares a provided secret against an expected one in constant time, and
 * fails closed when the expected value is not configured.
 *
 * `envName` is only used for the diagnostic log line — each inbound endpoint
 * has its own secret, so one compromised or rotated secret cannot be replayed
 * against a different endpoint.
 */
function verifyInboundSecret(
  providedSecret: string | null | undefined,
  expected: string | undefined,
  envName: string,
): boolean {
  if (!expected) {
    console.error(`[netsuite] ${envName} is not configured.`);
    return false;
  }
  if (!providedSecret) return false;
  // Constant-time comparison to avoid timing attacks
  if (providedSecret.length !== expected.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= providedSecret.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Verifies that an inbound request from NetSuite carries the shared secret.
 * Fails closed if NETSUITE_INBOUND_SECRET is not configured.
 *
 * Used by the payment-link endpoint. Purchase request notifications have their
 * own secret — see verifyPurchaseRequestNotifySecret.
 */
export function verifyNetsuiteInboundSecret(
  providedSecret: string | null | undefined,
): boolean {
  return verifyInboundSecret(
    providedSecret,
    process.env.NETSUITE_INBOUND_SECRET,
    "NETSUITE_INBOUND_SECRET",
  );
}

/**
 * Verifies the inbound secret for purchase request WhatsApp notifications,
 * which has its own env var (NETSUITE_PUR_REQ_NOTIFY_SECRET) set on the
 * NetSuite deployment customdeploy_ns_ue_pur_req.
 *
 * Deliberately separate from NETSUITE_INBOUND_SECRET: these endpoints are
 * reached by different NetSuite scripts, so a secret can be rotated or leaked
 * without exposing the other, and this one cannot create payment links.
 * Fails closed when unset.
 */
export function verifyPurchaseRequestNotifySecret(
  providedSecret: string | null | undefined,
): boolean {
  return verifyInboundSecret(
    providedSecret,
    process.env.NETSUITE_PUR_REQ_NOTIFY_SECRET,
    "NETSUITE_PUR_REQ_NOTIFY_SECRET",
  );
}

/**
 * Verifies the inbound secret for the cashback WhatsApp notifications
 * (app/api/netsuite/cashback-notify), sent by NetSuite's daily cashback job.
 * Its own env var, NETSUITE_CASHBACK_NOTIFY_SECRET, for the same reasons as
 * above. Fails closed when unset.
 */
export function verifyCashbackNotifySecret(
  providedSecret: string | null | undefined,
): boolean {
  return verifyInboundSecret(
    providedSecret,
    process.env.NETSUITE_CASHBACK_NOTIFY_SECRET,
    "NETSUITE_CASHBACK_NOTIFY_SECRET",
  );
}

// ── Chatbot RESTlet (real-time availability + reservation creation) ──────────
// One RESTlet handles both actions (netsuite/rl_chatbot.js), authenticated by
// the same Bearer M2M token. Env: NETSUITE_CHATBOT_RESTLET_URL. When unset,
// isNetsuiteChatbotConfigured() is false and the chatbot falls back to
// website-side availability — deploy-safe before the RESTlet exists.

const RESTLET_TIMEOUT_MS = 20_000; // NetSuite RESTlets can be slow

export function isNetsuiteChatbotConfigured(): boolean {
  return !!(process.env.NETSUITE_CHATBOT_RESTLET_URL && process.env.NETSUITE_M2M_TOKEN);
}

/**
 * Low-level call to an externally-available NetSuite Suitelet.
 *
 * Shared by every outbound Suitelet integration (chatbot, purchase requests),
 * because they all have the same hard constraints:
 *
 *  - GET with query params. Externally-called Suitelets reject POST (405) on
 *    some URL domains.
 *  - Auth is the `token` query param ONLY. An Authorization header must NOT be
 *    sent, because NetSuite intercepts it and tries to validate it as a
 *    NetSuite OAuth token before the Suitelet runs — failing with an HTML
 *    error page.
 *  - `redirect: "follow"`, because NetSuite bounces external URLs.
 *  - A timeout, because NetSuite can be slow.
 *
 * `baseUrl` already carries script/deploy/compid/ns-at, so params are appended
 * to whatever query string it has. Server-side only: it reads the M2M token.
 *
 * Returns the raw Response — JSON parsing is the caller's job, since some
 * actions (file downloads) return binary.
 */
export async function callNetsuiteSuitelet(
  baseUrl: string,
  params: Record<string, unknown>,
  /** Defaults to NETSUITE_M2M_TOKEN; Suitelets with their own secret pass it here. */
  token: string = process.env.NETSUITE_M2M_TOKEN || "",
): Promise<{ ok: true; res: Response } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESTLET_TIMEOUT_MS);
  try {
    const url = new URL(baseUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
    url.searchParams.set("token", token);

    const res = await fetch(url.toString(), {
      method: "GET",
      signal: controller.signal,
      redirect: "follow",
      cache: "no-store",
    });
    return { ok: true, res };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.name === "AbortError"
          ? "NetSuite request timed out"
          : err instanceof Error
            ? err.message
            : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls a Suitelet and parses a JSON `{ ok, ... }` envelope, treating
 * `ok: false` as an error. The common case for JSON Suitelet actions.
 */
export async function callNetsuiteSuiteletJson<T>(
  baseUrl: string,
  params: Record<string, unknown>,
  token?: string,
): Promise<
  | { ok: true; data: T }
  // `body` is the parsed error envelope when NetSuite sent one. Callers need it
  // for codes that carry extra fields (e.g. INVALID_STATUS + the current status).
  | { ok: false; error: string; code?: string; body?: Record<string, unknown> }
> {
  const call = await callNetsuiteSuitelet(baseUrl, params, token);
  if (!call.ok) return { ok: false, error: call.error };

  const { res } = call;
  let text: string;
  try {
    text = await res.text();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!res.ok) {
    return { ok: false, error: `NetSuite ${res.status}: ${text.slice(0, 400)}` };
  }
  let data: T & { ok?: boolean; error?: string; code?: string };
  try {
    data = JSON.parse(text) as T & { ok?: boolean; error?: string; code?: string };
  } catch {
    // NetSuite answers with an HTML error page when the URL or auth is wrong.
    return { ok: false, error: `NetSuite returned non-JSON: ${text.slice(0, 200)}` };
  }
  if (data && data.ok === false) {
    return {
      ok: false,
      error: data.error ?? "NetSuite returned ok:false",
      code: data.code,
      body: data as unknown as Record<string, unknown>,
    };
  }
  return { ok: true, data };
}

async function callChatbotRestlet<T>(
  body: Record<string, unknown>,
): Promise<
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; body?: Record<string, unknown> }
> {
  if (!isNetsuiteChatbotConfigured()) {
    return { ok: false, error: "NetSuite chatbot RESTlet not configured" };
  }
  return callNetsuiteSuiteletJson<T>(
    process.env.NETSUITE_CHATBOT_RESTLET_URL || "",
    body,
  );
}

export type NetsuiteAvailability = {
  ok: boolean;
  totalUnits: number;
  freeUnits: number;
  /** A few free unit codes, informational (e.g. ["OK-305"]). */
  freeUnitCodes?: string[];
};

/**
 * Real-time availability from NetSuite for a (building, unit type, date range).
 * unitType is the WEBSITE enum value (STUDIO/ONE_BEDROOM/...) — the RESTlet's
 * EDIT-ME config maps it to the NetSuite unit-type values (1BHK/2BHK/...).
 */
export async function checkNetsuiteAvailability(params: {
  netsuiteBuildingId?: string | null;
  unitType: string;
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
}): Promise<{ ok: true; data: NetsuiteAvailability } | { ok: false; error: string }> {
  return callChatbotRestlet<NetsuiteAvailability>({
    action: "check_availability",
    ...params,
  });
}

export type NetsuiteReservationCreated = {
  ok: boolean;
  reservationId: string;
  reservationRef?: string;
  unitCode?: string;
  reservationPdfUrl?: string;
};

/** NetSuite refuses reservations for blacklisted guests with this error. */
export const NETSUITE_CUSTOMER_BLOCKED = "CUSTOMER_BLOCKED";

/**
 * The guest-facing refusal NetSuite sends with CUSTOMER_BLOCKED. Show it as is:
 * never tell the guest they are blacklisted.
 */
export type NetsuiteCustomerBlocked = { message: string; messageAr: string };

const CUSTOMER_BLOCKED_FALLBACK: NetsuiteCustomerBlocked = {
  message: "Sorry, we can't complete this booking online. Please contact reception.",
  messageAr: "عذراً، لا يمكن إتمام الحجز عبر الإنترنت. يرجى التواصل مع الاستقبال.",
};

/**
 * Creates a reservation in NetSuite. The RESTlet re-checks availability and
 * picks a free unit of the requested type itself (closest thing to atomicity
 * NetSuite gives us), returning the chosen unit code.
 *
 * When the guest is blacklisted (matched on customer, WhatsApp number or
 * ID/passport), the result carries `blocked`: stop the booking, don't retry.
 */
export async function createNetsuiteReservation(params: {
  netsuiteBuildingId?: string | null;
  unitType: string;
  checkIn: string;
  checkOut: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  /** National ID or passport number — stored on the reservation + customer. */
  idPassport?: string | null;
  totalAmount: number;
  notes?: string;
  /** Keep the DAILY cycle even for 30+ nights (Khareef has no monthly rentals). */
  forceDaily?: boolean;
  conversationId: string;
}): Promise<
  | { ok: true; data: NetsuiteReservationCreated }
  | { ok: false; error: string; blocked?: NetsuiteCustomerBlocked }
> {
  const res = await callChatbotRestlet<NetsuiteReservationCreated>({
    action: "create_reservation",
    source: "chatbot",
    ...params,
  });
  if (res.ok) return res;
  if (res.error === NETSUITE_CUSTOMER_BLOCKED || res.code === NETSUITE_CUSTOMER_BLOCKED) {
    const body = res.body ?? {};
    const text = (v: unknown, fallback: string) =>
      typeof v === "string" && v.trim() ? v : fallback;
    return {
      ok: false,
      error: NETSUITE_CUSTOMER_BLOCKED,
      blocked: {
        message: text(body.message, CUSTOMER_BLOCKED_FALLBACK.message),
        messageAr: text(body.messageAr, CUSTOMER_BLOCKED_FALLBACK.messageAr),
      },
    };
  }
  return { ok: false, error: res.error };
}

/**
 * Notifies NetSuite that a payment link has been paid.
 * Returns { ok: true } on success or { ok: false, error: string } otherwise.
 * Never throws — caller treats failure as a sync issue, not a payment failure.
 */
export async function notifyNetsuitePaymentSucceeded(
  payload: NetsuitePaymentSyncPayload,
): Promise<{ ok: boolean; paymentPdfUrl?: string; error?: string }> {
  const outboundUrl = process.env.NETSUITE_OUTBOUND_URL || "";
  const token = process.env.NETSUITE_M2M_TOKEN || "";

  if (!outboundUrl || !token) {
    return {
      ok: false,
      error: "NetSuite outbound URL or M2M token not configured",
    };
  }

  try {
    const url = new URL(outboundUrl);
    Object.entries(payload).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        url.searchParams.append(key, String(value));
      }
    });
    url.searchParams.append("token", token);

    const res = await fetch(url.toString(), {
      method: "GET",
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        error: `NetSuite responded ${res.status}: ${text.slice(0, 500)}`,
      };
    }
    
    // Parse the response to extract the PDF URL
    const json = await res.json().catch(() => ({}));
    return { ok: true, paymentPdfUrl: json.paymentPdfUrl };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ── Stay feedback (post-checkout WhatsApp) ───────────────────────────────────

/**
 * Verifies the inbound secret for the checkout feedback event
 * (env: NETSUITE_CHECKOUT_NOTIFY_SECRET), set on the ns_ue_reservation user
 * event deployment. Its own secret, like the other inbound endpoints. Fails
 * closed when unset.
 */
export function verifyCheckoutNotifySecret(
  providedSecret: string | null | undefined,
): boolean {
  return verifyInboundSecret(
    providedSecret,
    process.env.NETSUITE_CHECKOUT_NOTIFY_SECRET,
    "NETSUITE_CHECKOUT_NOTIFY_SECRET",
  );
}

export type StayRatingForNetsuite = {
  netsuiteReservationId: string;
  cleanliness: number;
  reception: number;
  facilities: number;
  value: number;
  wouldRecommend: boolean;
  comment?: string | null;
  submittedAt: Date;
};

export function isStayRatingSuiteletConfigured(): boolean {
  return !!(process.env.NETSUITE_STAY_RATING_SUITELET_URL && process.env.NETSUITE_M2M_TOKEN);
}

// Suitelets are called with GET (see callNetsuiteSuitelet), so the comment
// travels in the query string — keep it short enough for the URL limit.
const NS_COMMENT_MAX = 500;

/**
 * Writes a submitted rating onto the NetSuite reservation's custbody_ns_fb_*
 * fields. Server-side only. Env: NETSUITE_STAY_RATING_SUITELET_URL.
 */
export async function pushStayRatingToNetsuite(
  rating: StayRatingForNetsuite,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isStayRatingSuiteletConfigured()) {
    return { ok: false, error: "NetSuite stay-rating Suitelet not configured" };
  }
  const result = await callNetsuiteSuiteletJson<{ ok: true }>(
    process.env.NETSUITE_STAY_RATING_SUITELET_URL || "",
    {
      action: "saveStayRating",
      reservationId: rating.netsuiteReservationId,
      cleanliness: rating.cleanliness,
      reception: rating.reception,
      facilities: rating.facilities,
      value: rating.value,
      recommend: rating.wouldRecommend ? "T" : "F",
      comment: (rating.comment ?? "").slice(0, NS_COMMENT_MAX),
      submittedAt: rating.submittedAt.toISOString(),
    },
  );
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}

export function isBrokerSuiteletConfigured(): boolean {
  return !!(process.env.NETSUITE_BROKER_SUITELET_URL && process.env.NETSUITE_M2M_TOKEN);
}

/**
 * Creates or updates a broker (customrecord_ns_broker) in NetSuite. The
 * Suitelet looks the broker up by phone first, so a resend never makes a
 * duplicate. Server-side only. Env: NETSUITE_BROKER_SUITELET_URL.
 */
export async function pushBrokerToNetsuite(broker: {
  websiteId: string;
  name: string;
  /** Digits with country code, e.g. 96899123456. */
  phone: string;
}): Promise<{ ok: true; netsuiteId: string } | { ok: false; error: string }> {
  if (!isBrokerSuiteletConfigured()) {
    return { ok: false, error: "NetSuite broker Suitelet not configured" };
  }
  const result = await callNetsuiteSuiteletJson<{ ok: true; id: string | number }>(
    process.env.NETSUITE_BROKER_SUITELET_URL || "",
    {
      action: "upsertBroker",
      websiteId: broker.websiteId,
      name: broker.name,
      phone: broker.phone,
    },
  );
  if (!result.ok) return { ok: false, error: result.error };
  if (result.data.id == null || result.data.id === "") {
    return { ok: false, error: "NetSuite did not return the broker id" };
  }
  return { ok: true, netsuiteId: String(result.data.id) };
}

export type NetsuiteMovement = {
  id: string;
  ref: string | null;
  /** NetSuite location id (= Building.netsuiteId). */
  buildingId: string;
  guestName: string | null;
  unitCode: string | null;
  /** Trailing status letter: A pending check-in · B checked in · D checked out. */
  status: string;
  /** Arrival: already checked in. Departure: already checked out. */
  done: boolean;
};

export type NetsuiteTodayMovements = {
  date: string;
  arrivals: NetsuiteMovement[];
  departures: NetsuiteMovement[];
};

/**
 * Reservations arriving and departing on `date` (YYYY-MM-DD) in the given
 * NetSuite locations — the staff app's front-desk numbers.
 */
export async function fetchNetsuiteTodayMovements(params: {
  netsuiteBuildingIds: string[];
  date: string;
}): Promise<{ ok: true; data: NetsuiteTodayMovements } | { ok: false; error: string }> {
  return callChatbotRestlet<NetsuiteTodayMovements>({
    action: "today_movements",
    netsuiteBuildingIds: params.netsuiteBuildingIds.join(","),
    date: params.date,
  });
}
