/**
 * Read-only NetSuite data for the staff mobile app (units, customers), served
 * by the "Nassayem Mobile — API" Suitelet (customscript_nass_mob_api). Its
 * source lives in the local SuiteCloud project suitescript/ (not in git).
 *
 * Env: NETSUITE_MOBILE_API_URL (the deployment's External URL) and
 * NETSUITE_MOBILE_TOKEN (same value as the Suitelet's custscript_nass_mob_token).
 *
 * Server-side only. Access control (which buildings a user may see) is done
 * here, never in the Suitelet: it trusts any caller holding the token.
 */
import type { AdminUser } from "@prisma/client";
import { randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { deleteFromR2, uploadToR2 } from "@/lib/r2";
import { callNetsuiteSuiteletJson } from "@/lib/netsuite";
import { canSeeAllTasks } from "@/lib/tasks/permissions";
import { MOBILE_BUILDING_SELECT, type MobileBuilding } from "@/lib/mobileApi";

// ── Suitelet shapes ──────────────────────────────────────────────────────────

/** A, B, C, D = Pending Check-In, Checked-In, Cancelled, Checked-Out. */
export type NsReservationStatus = "A" | "B" | "C" | "D";

export type NsReservation = {
  id: string;
  ref: string | null;
  statusCode: NsReservationStatus;
  customerId: string | null;
  guestName: string | null;
  unitId: string | null;
  unitCode: string | null;
  buildingId: string;
  startDate: string | null;
  endDate: string | null;
  amount: number | null;
  nights: number | null;
};

export type NsUnit = {
  id: string;
  code: string;
  buildingId: string;
  typeId: string | null;
  type: string | null;
  statusId: string | null;
  beds: string | null;
  baths: string | null;
  size: string | null;
  rooms: string | null;
};

export type NsCustomer = {
  id: string;
  number: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  idPassport: string | null;
  nationality: string | null;
  blacklisted: boolean;
  rating: string | null;
  balance: number | null;
};

export type NsCustomerDetail = NsCustomer & {
  blacklistReason: string | null;
  cashbackBalance: number | null;
};

// ── Transport ────────────────────────────────────────────────────────────────

export function isNetsuiteMobileConfigured(): boolean {
  return !!(process.env.NETSUITE_MOBILE_API_URL && process.env.NETSUITE_MOBILE_TOKEN);
}

type SuiteletResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; body?: Record<string, unknown> };

async function callMobileSuitelet<T>(params: Record<string, unknown>, timeoutMs?: number): Promise<SuiteletResult<T>> {
  if (!isNetsuiteMobileConfigured()) {
    return { ok: false, error: "NetSuite mobile API is not configured" };
  }
  // This Suitelet has its own secret, not the shared NETSUITE_M2M_TOKEN.
  return callNetsuiteSuiteletJson<T>(
    process.env.NETSUITE_MOBILE_API_URL as string,
    params,
    process.env.NETSUITE_MOBILE_TOKEN,
    timeoutMs,
  );
}

// ── Dates ────────────────────────────────────────────────────────────────────

// Oman is UTC+4 all year (no daylight saving).
const OMAN_OFFSET_MS = 4 * 60 * 60 * 1000;

export function omanToday(): string {
  return new Date(Date.now() + OMAN_OFFSET_MS).toISOString().slice(0, 10);
}

// ── Access ───────────────────────────────────────────────────────────────────

/** Reception screens: receptionists (their buildings) and supervisors/managers (all). */
export function canUseReception(role: string): boolean {
  return role === "RECEPTIONIST" || canSeeAllTasks(role as Parameters<typeof canSeeAllTasks>[0]);
}

export type ReceptionBuilding = MobileBuilding & { netsuiteId: string };

/** Buildings linked to NetSuite that this user may look at, in name order. */
export async function receptionBuildings(user: AdminUser): Promise<ReceptionBuilding[]> {
  const rows = await prisma.building.findMany({
    where: {
      netsuiteId: { not: null },
      ...(user.role === "RECEPTIONIST" ? { assignedStaff: { some: { adminUserId: user.id } } } : {}),
    },
    select: { ...MOBILE_BUILDING_SELECT, netsuiteId: true },
    orderBy: { nameEn: "asc" },
  });
  return rows.map((b) => ({ ...b, netsuiteId: b.netsuiteId as string }));
}

/** Every NetSuite-linked building, by NetSuite id — to name buildings in a customer's history. */
export async function buildingsByNetsuiteId(): Promise<Map<string, MobileBuilding>> {
  const rows = await prisma.building.findMany({
    where: { netsuiteId: { not: null } },
    select: { ...MOBILE_BUILDING_SELECT, netsuiteId: true },
  });
  return new Map(rows.map(({ netsuiteId, ...b }) => [netsuiteId as string, b]));
}

// ── Small per-instance cache (NetSuite searches take seconds) ────────────────

const cache = new Map<string, { at: number; value: unknown }>();
const CACHE_LIMIT = 200;

async function cached<T>(key: string, ttlMs: number, load: () => Promise<SuiteletResult<T>>): Promise<SuiteletResult<T>> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return { ok: true, data: hit.value as T };
  const result = await load();
  if (result.ok) {
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), value: result.data });
  }
  return result;
}

// ── Calls ────────────────────────────────────────────────────────────────────

export function fetchUnits(netsuiteBuildingId: string, date: string, fresh = false) {
  const key = `units|${netsuiteBuildingId}|${date}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<{ units: (NsUnit & { current: NsReservation | null })[] }>({
      action: "list_units",
      buildingIds: netsuiteBuildingId,
      date,
    }),
  );
}

export function fetchUnitDetail(unitId: string, date: string) {
  return cached(`unit|${unitId}|${date}`, 30_000, () =>
    callMobileSuitelet<{
      unit: NsUnit;
      current: NsReservation | null;
      upcoming: NsReservation[];
      past: NsReservation[];
    }>({ action: "unit_detail", unitId, date }),
  );
}

export function searchCustomers(q: string) {
  return cached(`customers|${q.toLowerCase()}`, 30_000, () =>
    callMobileSuitelet<{ customers: NsCustomer[] }>({ action: "search_customers", q }),
  );
}

export function fetchCustomerDetail(customerId: string) {
  return cached(`customer|${customerId}`, 30_000, () =>
    callMobileSuitelet<{ customer: NsCustomerDetail; reservations: NsReservation[] }>({
      action: "customer_detail",
      customerId,
    }),
  );
}

// ── App shapes ───────────────────────────────────────────────────────────────

const RESERVATION_STATUS = { A: "PENDING", B: "CHECKED_IN", C: "CANCELLED", D: "CHECKED_OUT" } as const;

// custitem_ns_property_status list ids.
const UNIT_STATUS: Record<string, "VACANT" | "OCCUPIED" | "CLEANING"> = { "1": "VACANT", "2": "OCCUPIED", "3": "CLEANING" };

export function toAppReservation(r: NsReservation, buildings: Map<string, MobileBuilding>) {
  return {
    id: r.id,
    ref: r.ref,
    status: RESERVATION_STATUS[r.statusCode] ?? "PENDING",
    customerId: r.customerId,
    guestName: r.guestName,
    unitId: r.unitId,
    unitCode: r.unitCode,
    building: buildings.get(r.buildingId) ?? null,
    startDate: r.startDate,
    endDate: r.endDate,
    amount: r.amount,
    nights: r.nights,
  };
}

export function toAppUnit(u: NsUnit) {
  return {
    id: u.id,
    code: u.code,
    // NetSuite list labels are lower case ("2bhk", "studio").
    type: u.type ? u.type.toUpperCase() : null,
    status: (u.statusId && UNIT_STATUS[u.statusId]) || "UNKNOWN",
    beds: u.beds,
    baths: u.baths,
    rooms: u.rooms,
    size: u.size,
  };
}

export function toAppCustomer(c: NsCustomer) {
  return {
    id: c.id,
    number: c.number,
    name: c.name,
    phone: c.phone,
    email: c.email,
    idPassport: c.idPassport,
    nationality: c.nationality,
    blacklisted: c.blacklisted,
    balance: c.balance,
  };
}

// ── Front desk (check-in / check-out) ────────────────────────────────────────

export type NsFrontDeskReservation = NsReservation & {
  phone: string | null;
  balance: number | null;
  blacklisted: boolean;
};

/** How far back to look for guests who never arrived or never left. */
export const FRONT_DESK_LOOKBACK_DAYS = 30;

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

/** `netsuiteBuildingIds`: one id or a comma-separated list. */
export function fetchFrontDesk(netsuiteBuildingIds: string, today: string, fresh = false) {
  const key = `frontdesk|${netsuiteBuildingIds}|${today}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<{ reservations: NsFrontDeskReservation[] }>({
      action: "front_desk",
      buildingIds: netsuiteBuildingIds,
      from: addDays(today, -FRONT_DESK_LOOKBACK_DAYS),
      to: addDays(today, 1),
    }),
  );
}

/**
 * Sorts reservations into what the front desk acts on. A reservation can be
 * in two groups (arrives today and leaves tomorrow). Status codes:
 * A pending check-in, B checked in, D checked out (C cancelled never arrives).
 */
export function groupFrontDesk(
  rows: NsFrontDeskReservation[],
  today: string,
  buildings: Map<string, MobileBuilding>,
) {
  const tomorrow = addDays(today, 1);
  const item = (r: NsFrontDeskReservation, extra: { done?: boolean; daysLate?: number } = {}) => ({
    ...toAppReservation(r, buildings),
    phone: r.phone,
    balance: r.balance,
    blacklisted: r.blacklisted,
    done: extra.done ?? false,
    daysLate: extra.daysLate ?? 0,
  });
  const byGuest = (a: { guestName: string | null }, b: { guestName: string | null }) =>
    (a.guestName ?? "").localeCompare(b.guestName ?? "");
  const waitingFirst = (a: { done: boolean; guestName: string | null }, b: { done: boolean; guestName: string | null }) =>
    Number(a.done) - Number(b.done) || byGuest(a, b);
  const mostLateFirst = (a: { daysLate: number }, b: { daysLate: number }) => b.daysLate - a.daysLate;

  const s = (r: NsFrontDeskReservation) => r.statusCode;
  return {
    // Check-in date passed, guest never checked in.
    lateCheckIn: rows
      .filter((r) => s(r) === "A" && r.startDate && r.startDate < today)
      .map((r) => item(r, { daysLate: daysBetween(r.startDate as string, today) }))
      .sort(mostLateFirst),
    checkInToday: rows
      .filter((r) => r.startDate === today && (s(r) === "A" || s(r) === "B" || s(r) === "D"))
      .map((r) => item(r, { done: s(r) !== "A" }))
      .sort(waitingFirst),
    checkInTomorrow: rows.filter((r) => r.startDate === tomorrow && s(r) === "A").map((r) => item(r)).sort(byGuest),
    // Check-out date passed, guest still checked in.
    lateCheckOut: rows
      .filter((r) => s(r) === "B" && r.endDate && r.endDate < today)
      .map((r) => item(r, { daysLate: daysBetween(r.endDate as string, today) }))
      .sort(mostLateFirst),
    checkOutToday: rows
      .filter((r) => r.endDate === today && (s(r) === "B" || s(r) === "D"))
      .map((r) => item(r, { done: s(r) === "D" }))
      .sort(waitingFirst),
    checkOutTomorrow: rows.filter((r) => r.endDate === tomorrow && s(r) === "B").map((r) => item(r)).sort(byGuest),
  };
}

// ── Reservations ─────────────────────────────────────────────────────────────

export const RESERVATION_VIEWS = ["upcoming", "inhouse", "past"] as const;
export type ReservationView = (typeof RESERVATION_VIEWS)[number];

export function fetchReservations(netsuiteBuildingId: string, view: ReservationView, today: string, fresh = false) {
  const key = `reservations|${netsuiteBuildingId}|${view}|${today}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<{ reservations: (NsReservation & { phone: string | null })[] }>({
      action: "list_reservations",
      buildingIds: netsuiteBuildingId,
      view,
      date: today,
    }),
  );
}

export type NsReservationDetail = {
  id: string;
  ref: string | null;
  statusCode: NsReservationStatus | null;
  customerId: string | null;
  guestName: string | null;
  buildingId: string;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
  cycle: string | null;
  period: number | null;
  salesPerson: string | null;
  broker: string | null;
  commissionAmount: number | null;
  note: string | null;
  total: number | null;
  lines: { unitId: string | null; unitCode: string | null; amount: number | null }[];
};

export function fetchReservationDetail(id: string, fresh = false) {
  const key = `reservation|${id}`;
  if (fresh) cache.delete(key);
  return cached(key, 30_000, () =>
    callMobileSuitelet<{
      reservation: NsReservationDetail;
      customer: {
        phone: string | null;
        balance: number | null;
        blacklisted: boolean;
        idPassport: string | null;
        nationality: string | null;
      } | null;
    }>({ action: "reservation_detail", id }),
  );
}

export function reservationStatus(code: NsReservationStatus | null) {
  return code ? RESERVATION_STATUS[code] : "PENDING";
}

// ── Customer payments ────────────────────────────────────────────────────────

export type NsPayment = {
  id: string;
  ref: string | null;
  date: string | null;
  time: string | null;
  amount: number;
  customerId: string | null;
  customerName: string | null;
  buildingId: string;
  methodId: string | null;
  method: string | null;
  account: string | null;
  note: string | null;
  memo: string | null;
  txnRef: string | null;
  collectedBy: string | null;
  status: string | null;
};

export type NsPaymentDetail = NsPayment & {
  applied: { type: string | null; ref: string | null; date: string | null; total: number | null; amount: number }[];
  unapplied: number | null;
  hasReceipt: boolean;
  /** Paid into a card/bank account, so it needs the slip photo. */
  needsReceipt?: boolean;
  /** That day's daily report is approved: no more slips can be added. */
  dayApproved?: boolean;
};

export const PAYMENT_RANGES = ["today", "week", "month"] as const;
export type PaymentRange = (typeof PAYMENT_RANGES)[number];

/** First day of a range, counted back from today (week = last 7 days, month = since the 1st). */
export function paymentRangeStart(range: PaymentRange, today: string): string {
  if (range === "today") return today;
  if (range === "week") return addDays(today, -6);
  return `${today.slice(0, 8)}01`;
}

export function fetchPayments(netsuiteBuildingId: string, from: string, to: string, fresh = false) {
  const key = `payments|${netsuiteBuildingId}|${from}|${to}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<{ payments: NsPayment[] }>({
      action: "list_payments",
      buildingIds: netsuiteBuildingId,
      from,
      to,
    }),
  );
}

export function fetchPaymentDetail(id: string, fresh = false) {
  const key = `payment|${id}`;
  if (fresh) cache.delete(key);
  return cached(key, 30_000, () =>
    callMobileSuitelet<{
      payment: NsPaymentDetail;
      customer: { phone: string | null; balance: number | null; blacklisted: boolean } | null;
    }>({ action: "payment_detail", id }),
  );
}

// NetSuite payment method ids → how the front desk thinks about the money.
const PAYMENT_KIND: Record<string, "CASH" | "CARD" | "TRANSFER" | "CHEQUE"> = {
  "1": "CASH",
  "3": "CARD", // Discover
  "4": "CARD", // Master Card
  "5": "CARD", // VISA
  "6": "CARD", // American Express
  "7": "CARD", // ATM (card machine)
  "8": "TRANSFER", // Bank Transfer
  "11": "TRANSFER", // Deposit
  "2": "CHEQUE",
  "9": "CHEQUE",
};

export type PaymentKind = "CASH" | "CARD" | "TRANSFER" | "CHEQUE" | "OTHER";

export function paymentKind(methodId: string | null): PaymentKind {
  return (methodId && PAYMENT_KIND[methodId]) || "OTHER";
}

export function toAppPayment(p: NsPayment) {
  return {
    id: p.id,
    ref: p.ref,
    date: p.date,
    amount: p.amount,
    kind: paymentKind(p.methodId),
    method: p.method,
    account: p.account,
    customerId: p.customerId,
    customerName: p.customerName,
    // The short "what for" note; the full memo repeats method and date.
    note: p.note ?? p.memo,
    txnRef: p.txnRef,
    collectedBy: p.collectedBy,
  };
}

// ── Sales target (تقرير هدف المبيعات) ─────────────────────────────────────────

export type NsSalesTargetRow = {
  buildingId: string;
  target: number;
  achieved: number;
  future: number;
  previousMonth: number;
  lastYear: number;
};

/**
 * Same figures as NetSuite's "تقرير محقق و أهداف البنايات" Suitelet:
 * target = forecast records, achieved = posted revenue on account 1388,
 * future = pending reservations prorated into the month.
 */
export function fetchSalesTarget(netsuiteBuildingIds: string, month: string, fresh = false) {
  const key = `target|${netsuiteBuildingIds}|${month}`;
  if (fresh) cache.delete(key);
  return cached(key, 5 * 60_000, () =>
    callMobileSuitelet<{ from: string; to: string; buildings: NsSalesTargetRow[] }>({
      action: "sales_target",
      buildingIds: netsuiteBuildingIds,
      month,
    }),
  );
}

// ── Daily report (التقرير اليومي) ────────────────────────────────────────────

export type NsDailyReport = {
  date: string;
  hasCashAccount: boolean;
  openingBalance: number | null;
  accountBalance: number | null;
  income: {
    id: string;
    ref: string | null;
    guest: string | null;
    memo: string | null;
    method: string | null;
    account: string | null;
    amount: number;
    kind: "CASH" | "BANK" | "BOOKING";
    hasReceipt: boolean;
  }[];
  expenses: {
    id: string;
    ref: string | null;
    memo: string | null;
    vendor: string | null;
    account: string | null;
    amount: number;
    status: string | null;
  }[];
  approval: { id: string; by: string | null; at: string | null; note: string | null; closingBalance: number | null } | null;
};

/** Same figures as NetSuite's daily report form (daily_report_form.js) for one building and day. */
export function fetchDailyReport(netsuiteBuildingId: string, date: string, fresh = false) {
  const key = `daily|${netsuiteBuildingId}|${date}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<NsDailyReport>({ action: "daily_report", buildingId: netsuiteBuildingId, date }),
  );
}

export type NsDailyApproval = NonNullable<NsDailyReport["approval"]>;

/**
 * Attach a card/bank slip to a payment of this building. The Suitelet only
 * takes GET (its external URL answers POST with 405), so the file can't ride
 * in the request: it is parked in R2 as base64 text under a random name,
 * NetSuite downloads it, and the copy is deleted right after.
 */
export async function uploadPaymentReceipt(
  netsuiteBuildingId: string,
  paymentId: string,
  ext: "jpg" | "png" | "pdf",
  bytes: Buffer,
): Promise<SuiteletResult<{ fileId: string }>> {
  const key = `receipts-tmp/${randomUUID()}.b64`;
  let fileUrl: string;
  try {
    fileUrl = await uploadToR2(key, Buffer.from(bytes.toString("base64")), "text/plain");
  } catch (err) {
    return { ok: false, error: `R2 upload failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  try {
    const result = await callMobileSuitelet<{ fileId: string }>({
      action: "upload_receipt",
      paymentId,
      buildingId: netsuiteBuildingId,
      ext,
      fileUrl,
    });
    if (result.ok) {
      // The day's report and the payment now show the slip.
      for (const k of [...cache.keys()]) {
        if (k.startsWith(`daily|${netsuiteBuildingId}|`) || k === `payment|${paymentId}`) cache.delete(k);
      }
    }
    return result;
  } finally {
    await deleteFromR2(key).catch((err) => console.error("[mobile] receipt temp delete failed:", err));
  }
}

/**
 * Approve one building's day in NetSuite (customrecord_ns_daily_report), as
 * the daily report form does. The Suitelet recomputes and checks everything.
 */
export async function approveDailyReport(netsuiteBuildingId: string, date: string, note: string, approvedBy: string) {
  const result = await callMobileSuitelet<{ reportId: string; closingBalance: number; approval: NsDailyApproval | null }>({
    action: "approve_daily_report",
    buildingId: netsuiteBuildingId,
    date,
    note,
    approvedBy,
  });
  cache.delete(`daily|${netsuiteBuildingId}|${date}`);
  return result;
}

// ── Available units (تقرير الشقق المتاحة) ─────────────────────────────────────

export type NsAvailability = {
  units: { id: string; code: string; buildingId: string; typeId: string | null; type: string | null }[];
  reservations: {
    id: string;
    ref: string | null;
    unitId: string;
    statusCode: "A" | "B";
    guestName: string | null;
    startDate: string;
    endDate: string;
  }[];
  /** Nightly prices by unit type id, as the dashboard's prices report. */
  prices?: Record<string, { initial: number; final: number; dynamic: number }>;
};

/** Units and their active (A/B) reservations touching [from, to], as the reception dashboard. */
export function fetchAvailability(netsuiteBuildingId: string, from: string, to: string, fresh = false) {
  const key = `avail|${netsuiteBuildingId}|${from}|${to}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () =>
    callMobileSuitelet<NsAvailability>({ action: "availability", buildingIds: netsuiteBuildingId, from, to }),
  );
}

// ── Daily revenue (التقرير اليومي للإيرادات) ──────────────────────────────────

export type NsDailyRevenue = { month: string; target: number; days: { date: string; revenue: number }[] };

/** Revenue spread over each stay's nights, per day of the month, and the month target. */
export function fetchDailyRevenue(netsuiteBuildingIds: string, month: string, fresh = false) {
  const key = `drr|${netsuiteBuildingIds}|${month}`;
  if (fresh) cache.delete(key);
  return cached(key, 5 * 60_000, () =>
    callMobileSuitelet<NsDailyRevenue>({ action: "daily_revenue", buildingIds: netsuiteBuildingIds, month }),
  );
}

// ── Occupancy and unit status (تقرير نسبة الإشغال / حالة الشقق) ───────────────

export type NsUnitStatus = {
  units: {
    id: string;
    code: string;
    buildingId: string;
    floor: string | null;
    statusId: string | null;
    typeId: string | null;
    inactive: boolean;
  }[];
};

/** Every unit the reception dashboard counts, with floor and current status. */
export function fetchUnitStatus(netsuiteBuildingIds: string, fresh = false) {
  const key = `ustatus|${netsuiteBuildingIds}`;
  if (fresh) cache.delete(key);
  return cached(key, 60_000, () => callMobileSuitelet<NsUnitStatus>({ action: "unit_status", buildingIds: netsuiteBuildingIds }));
}

// ── Customer statement (كشف حساب) ─────────────────────────────────────────────

export type NsStatementRow = {
  id: string;
  type: string | null;
  typeName: string | null;
  ref: string | null;
  date: string | null;
  memo: string | null;
  guest: string | null;
  buildingId: string | null;
  buildingName: string | null;
  debit: number;
  credit: number;
  balance: number;
  unit: string | null;
  startDate: string | null;
  endDate: string | null;
};

export type NsStatement = {
  customer: {
    id: string;
    code: string | null;
    name: string | null;
    phone: string | null;
    idPassport: string | null;
    balance: number | null;
  };
  allBalance: number;
  noBuilding: number;
  rows: NsStatementRow[];
};

/**
 * Every receivable transaction of the customer, oldest first. With buildings
 * (comma list of NetSuite ids) only those buildings; "" = all buildings —
 * never pass "" for a receptionist.
 */
export function fetchCustomerStatement(customerId: string, netsuiteBuildingIds: string, fresh = false) {
  const key = `statement|${customerId}|${netsuiteBuildingIds}`;
  if (fresh) cache.delete(key);
  return cached(key, 30_000, () =>
    callMobileSuitelet<NsStatement>({
      action: "customer_statement",
      customerId,
      ...(netsuiteBuildingIds ? { buildingIds: netsuiteBuildingIds } : {}),
    }),
  );
}

// ── Reservation actions (check-in, contracts, check-out, cancel) ─────────────

export type NsReservationActions = {
  status: NsReservationStatus;
  units: string[];
  actions: ("CHECK_IN" | "CANCEL" | "CREATE_CONTRACTS" | "CHECK_OUT")[];
  checkIn?: { notReady: string[]; waterMissing: string[] };
  contractIds?: string[];
  contracts?: { periods: { start: string; end: string; days: number }[] };
  checkOut?: { waterMissing: string[] };
};

/** What can be done to the reservation now (read-only, never cached). */
export function fetchReservationActions(id: string, netsuiteBuildingIds: string) {
  return callMobileSuitelet<NsReservationActions>({ action: "reservation_actions", id, buildingIds: netsuiteBuildingIds });
}

export const RESERVATION_ACTIONS = {
  CHECK_IN: "check_in",
  CREATE_CONTRACTS: "create_contracts",
  CHECK_OUT: "check_out",
  CANCEL: "cancel_reservation",
} as const;
export type ReservationAction = keyof typeof RESERVATION_ACTIONS;

/**
 * Runs a reservation action in NetSuite. Afterwards every cached NetSuite read
 * is dropped: units, reservations, front desk and occupancy all change.
 */
export async function runReservationAction(action: ReservationAction, id: string, netsuiteBuildingIds: string, by: string) {
  const result = await callMobileSuitelet<{
    status?: NsReservationStatus;
    units?: string[];
    contractIds?: string[];
    brokerCommission?: { ok: false; message: string } | null;
    journalQueued?: boolean | null;
  }>({ action: RESERVATION_ACTIONS[action], id, buildingIds: netsuiteBuildingIds, by }, 240_000);
  cache.clear();
  return result;
}

// ── New guest & new reservation ──────────────────────────────────────────────

export type NsOption = { id: string; name: string };

export type NsNewReservationOptions = {
  sources: NsOption[];
  salesChannels: NsOption[];
  brokers: NsOption[];
  dialCodes: (NsOption & { code: string })[];
  languages: NsOption[];
  rules: { bookingCom: string; masara: string; masaraPercent: number };
};

/** Lists for the new reservation form (sources, channels, brokers, dial codes). Cached an hour. */
export function fetchNewReservationOptions(fresh = false) {
  const key = "newres-options";
  if (fresh) cache.delete(key);
  return cached(key, 60 * 60_000, () =>
    callMobileSuitelet<NsNewReservationOptions>({ action: "new_reservation_options" }),
  );
}

export type NewCustomerInput = {
  name: string;
  idPassport: string;
  nationality?: string;
  waCountry: string;
  waLocal: string;
  language: string;
};

/** check_customer (nothing saved) or create_customer, in one of the user's buildings. */
export async function newCustomer(
  input: NewCustomerInput,
  netsuiteBuildingId: string,
  scope: string,
  by: string,
  save: boolean,
) {
  const result = await callMobileSuitelet<{
    id?: string;
    number?: string | null;
    name: string;
    whatsapp?: string;
    phone?: string;
  }>(
    {
      action: save ? "create_customer" : "check_customer",
      ...input,
      buildingId: netsuiteBuildingId,
      buildingIds: scope,
      by,
    },
    save ? 60_000 : undefined,
  );
  if (save) cache.clear();
  return result;
}

export type NewReservationInput = {
  customerId?: string;
  guestName?: string;
  from: string;
  to: string;
  cycle: "1" | "2";
  lines: { unitId: string; rate: number }[];
  source: string;
  salesChannel?: string;
  commissionPercent?: number;
  commissionAmount?: number;
  brokerId?: string;
  refCountry?: string;
  refLocal?: string;
  memo?: string;
};

export type NsNewReservation = {
  existing?: boolean;
  id?: string;
  ref?: string | null;
  total: number;
  cycle: "1" | "2";
  period: number;
  nights?: number;
  guestName?: string | null;
  lines?: { unitId: string; code: string; rate: number; amount: number }[];
  commissionPercent?: number | null;
  commissionAmount?: number | null;
  referrerId?: string | null;
  referralDropped?: boolean;
  brokerDropped?: boolean;
};

/** check_reservation (nothing saved) or create_reservation, in one of the user's buildings. */
export async function newReservation(
  input: NewReservationInput,
  netsuiteBuildingId: string,
  scope: string,
  by: string,
  save: boolean,
) {
  const { lines, ...rest } = input;
  const params: Record<string, unknown> = {
    action: save ? "create_reservation" : "check_reservation",
    buildingId: netsuiteBuildingId,
    buildingIds: scope,
    lines: lines.map((l) => `${l.unitId}:${l.rate}`).join(","),
    by,
  };
  for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== "") params[k] = v;
  const result = await callMobileSuitelet<NsNewReservation>(params, save ? 120_000 : 60_000);
  if (save) cache.clear();
  return result;
}

// ── Take a payment ───────────────────────────────────────────────────────────

export type NsPaymentAccount = { id: string; name: string | null } | null;
export type NsPaymentSetup = {
  buildingId: string;
  todayApproved: boolean;
  collectedBy: { id: string; name: string | null } | null;
  /** Suggested account per method (the first of accountOptions). */
  accounts: { "1": NsPaymentAccount; "7": NsPaymentAccount; "8": NsPaymentAccount };
  /** The accounts the payment form offers this building, per method. */
  accountOptions?: Record<"1" | "7" | "8", { id: string; name: string | null }[]>;
};

/** Each building's accounts per method, "Collected by" and today's approval. Cached 5 minutes. */
export function fetchPaymentSetup(netsuiteBuildingIds: string, fresh = false) {
  const key = `pay-setup|${netsuiteBuildingIds}`;
  if (fresh) cache.delete(key);
  return cached(key, 5 * 60_000, () =>
    callMobileSuitelet<{ today: string; buildings: NsPaymentSetup[] }>({
      action: "payment_options",
      buildingIds: netsuiteBuildingIds,
    }),
  );
}

export type NsOpenCharge = {
  contractId: string;
  ref: string | null;
  reservationId: string | null;
  startDate: string | null;
  endDate: string | null;
  total: number;
  due: number;
};

/** A guest's unpaid contracts in one building (one reservation when given), oldest first. */
export function fetchOpenCharges(customerId: string, netsuiteBuildingId: string, scope: string, reservationId?: string) {
  return callMobileSuitelet<{ charges: NsOpenCharge[]; totalDue: number; otherDue: number }>({
    action: "open_charges",
    customerId,
    buildingId: netsuiteBuildingId,
    buildingIds: scope,
    ...(reservationId ? { reservationId } : {}),
  });
}

export type PaymentMethodId = "1" | "7" | "8";

export type NewPaymentInput = {
  customerId: string;
  amount: number;
  method: PaymentMethodId;
  /** The account picked on the form; empty = the suggested one. */
  accountId?: string;
  ref?: string;
  note?: string;
  reservationId?: string;
};

export type NsPaymentPreview = {
  existing?: boolean;
  id?: string;
  ref?: string | null;
  receiptSaved?: boolean | null;
  date: string;
  amount: number;
  method: PaymentMethodId;
  account: { id: string; name: string | null };
  collectedBy: { id: string; name: string | null } | null;
  memo: string;
  applied: (NsOpenCharge & { amount: number })[];
  unapplied: number;
  netsuiteUnapplied: number;
  openTotal: number;
};

/**
 * check_payment (nothing saved) or create_payment. For card / transfer the
 * slip rides like uploadPaymentReceipt: parked in R2 as base64, fetched by
 * NetSuite before it saves, then deleted.
 */
export async function newPayment(
  input: NewPaymentInput,
  netsuiteBuildingId: string,
  scope: string,
  by: string,
  save: boolean,
  slip?: { ext: "jpg" | "png" | "pdf"; bytes: Buffer },
): Promise<SuiteletResult<NsPaymentPreview>> {
  const params: Record<string, unknown> = {
    action: save ? "create_payment" : "check_payment",
    buildingId: netsuiteBuildingId,
    buildingIds: scope,
    by,
  };
  for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== "") params[k] = v;
  if (!save) return callMobileSuitelet<NsPaymentPreview>(params, 60_000);

  // The slip is optional for now: if it can't be parked, save the payment
  // without it (receiptSaved false: staff add it later from the payment).
  let key: string | null = null;
  let slipFailed = false;
  if (slip) {
    key = `receipts-tmp/${randomUUID()}.b64`;
    try {
      params.fileUrl = await uploadToR2(key, Buffer.from(slip.bytes.toString("base64")), "text/plain");
      params.ext = slip.ext;
    } catch (err) {
      console.error("[mobile] payment slip R2 upload failed, saving without it:", err);
      key = null;
      slipFailed = true;
    }
  }
  try {
    const result = await callMobileSuitelet<NsPaymentPreview>(params, 120_000);
    if (result.ok && slipFailed && !result.data.existing) result.data.receiptSaved = false;
    return result;
  } finally {
    // New payment: lists, the day's report and the guest's figures change.
    cache.clear();
    if (key) await deleteFromR2(key).catch((err) => console.error("[mobile] payment slip temp delete failed:", err));
  }
}
