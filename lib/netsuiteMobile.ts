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
import prisma from "@/lib/prisma";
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
  | { ok: false; error: string; code?: string };

async function callMobileSuitelet<T>(params: Record<string, unknown>): Promise<SuiteletResult<T>> {
  if (!isNetsuiteMobileConfigured()) {
    return { ok: false, error: "NetSuite mobile API is not configured" };
  }
  // This Suitelet has its own secret, not the shared NETSUITE_M2M_TOKEN.
  return callNetsuiteSuiteletJson<T>(
    process.env.NETSUITE_MOBILE_API_URL as string,
    params,
    process.env.NETSUITE_MOBILE_TOKEN,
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
