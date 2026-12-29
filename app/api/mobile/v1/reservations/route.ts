import { NextResponse } from "next/server";
import { z } from "zod";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchReservations,
  newReservation,
  omanToday,
  receptionBuildings,
  RESERVATION_VIEWS,
  toAppReservation,
  type ReservationView,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/reservations?view=upcoming|inhouse|past&building=…&fresh=1
// A building's reservations from NetSuite for one list:
//   upcoming  pending check-in, arriving today to 60 days ahead (soonest first)
//   inhouse   checked in now (leaving soonest first)
//   past      checked out or cancelled in the last 30 days (latest first)
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const view = (params.get("view") ?? "upcoming") as ReservationView;
  if (!RESERVATION_VIEWS.includes(view)) return mobileError("VALIDATION", 400);

  const buildings = await receptionBuildings(user);
  const date = omanToday();
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  if (buildings.length === 0) {
    return NextResponse.json({ date, view, buildings: [], buildingId: null, reservations: [] });
  }

  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const result = await fetchReservations(building.netsuiteId, view, date, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] reservations failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const names = new Map(buildings.map(({ netsuiteId, ...b }) => [netsuiteId, b]));
  const reservations = result.data.reservations.map((r) => ({ ...toAppReservation(r, names), phone: r.phone }));
  const by = (field: "startDate" | "endDate", dir: 1 | -1) => (a: (typeof reservations)[number], b: (typeof reservations)[number]) =>
    dir * (a[field] ?? "").localeCompare(b[field] ?? "") || (a.unitCode ?? "").localeCompare(b.unitCode ?? "", undefined, { numeric: true });
  reservations.sort(view === "upcoming" ? by("startDate", 1) : view === "inhouse" ? by("endDate", 1) : by("endDate", -1));

  return NextResponse.json({ date, view, buildings: publicBuildings, buildingId: building.id, reservations });
}

// NetSuite refusals the app explains (409, message "CODE" or "CODE|detail").
const REFUSALS = [
  "UNIT_BUSY",
  "BLACKLISTED",
  "INVALID_REFERRAL",
  "COMMISSION_REQUIRED",
  "BROKER_DAILY_ONLY",
  "REFERRAL_DAILY_ONLY",
  "INVALID",
  "NETSUITE_REFUSED",
];

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().regex(/^\d{1,12}$/);
const NewReservation = z
  .object({
    check: z.boolean().default(false),
    building: z.string().min(1),
    customerId: id.optional(),
    guestName: z.string().trim().max(80).optional(),
    from: iso,
    to: iso,
    cycle: z.enum(["1", "2"]),
    lines: z.array(z.object({ unitId: id, rate: z.number().positive().max(100_000) })).min(1).max(10),
    source: id,
    salesChannel: id.optional(),
    commissionPercent: z.number().positive().max(100).optional(),
    commissionAmount: z.number().positive().max(100_000).optional(),
    brokerId: id.optional(),
    refCountry: id.optional(),
    refLocal: z.string().trim().max(20).optional(),
    memo: z.string().trim().max(300).optional(),
  })
  .refine((b) => b.from < b.to)
  .refine((b) => b.check || !!b.customerId)
  .refine((b) => b.commissionPercent === undefined || b.commissionAmount === undefined);

// ── POST /api/mobile/v1/reservations ────────────────────────────────────────
// A new pending reservation in one of the user's buildings, saved in NetSuite
// as the reservation form does. { check: true } runs every check and saves
// nothing (for the review step; the guest may not exist yet). Refusals: 409
// with "CODE|detail" — UNIT_BUSY|SAD-101,SAD-102, BLACKLISTED|reason,
// INVALID_REFERRAL|NO_CUSTOMER, COMMISSION_REQUIRED, …
export async function POST(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const parsed = NewReservation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return mobileError("VALIDATION", 400);
  const { check, building: buildingId, ...input } = parsed.data;

  const buildings = await receptionBuildings(user);
  const building = buildings.find((b) => b.id === buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);
  const scope = buildings.map((b) => b.netsuiteId).join(",");

  const by = `${user.name || user.email} (${user.role}, app)`;
  const result = await newReservation(input, building.netsuiteId, scope, by, !check);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    if (result.code && REFUSALS.includes(result.code)) {
      const body = result.body ?? {};
      const detail = Array.isArray(body.units)
        ? (body.units as unknown[]).map(String).join(",")
        : result.code === "INVALID_REFERRAL"
          ? String(body.reason ?? "")
          : result.code === "BLACKLISTED" || result.code === "NETSUITE_REFUSED" || result.code === "INVALID"
            ? result.error
            : "";
      if (result.code === "NETSUITE_REFUSED") console.error("[mobile] new reservation refused by NetSuite:", result.error);
      return mobileError("REJECTED", 409, detail ? `${result.code}|${detail}` : result.code);
    }
    console.error("[mobile] new reservation failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const d = result.data;
  return NextResponse.json({
    check,
    id: d.id ?? null,
    ref: d.ref ?? null,
    existing: d.existing ?? false,
    cycle: d.cycle === "2" ? "MONTHLY" : "DAILY",
    period: d.period,
    nights: d.nights ?? null,
    guestName: d.guestName ?? null,
    lines: d.lines ?? [],
    total: d.total,
    commissionPercent: d.commissionPercent ?? null,
    commissionAmount: d.commissionAmount ?? null,
    referral: d.referrerId ? true : false,
    referralDropped: d.referralDropped ?? false,
    brokerDropped: d.brokerDropped ?? false,
  });
}
