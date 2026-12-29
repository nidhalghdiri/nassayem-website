import { NextResponse } from "next/server";
import { z } from "zod";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchReservationActions,
  omanToday,
  RESERVATION_ACTIONS,
  receptionBuildings,
  reservationStatus,
  runReservationAction,
  type ReservationAction,
} from "@/lib/netsuiteMobile";

export const maxDuration = 300; // contracts + broker commission can take a while

// NetSuite refusals the app explains; anything else is a server error.
const REFUSALS = [
  "WRONG_STATUS",
  "UNIT_NOT_READY",
  "WATER_READING_REQUIRED",
  "ALREADY_EXISTS",
  "NO_PERIODS",
  "CONTRACT_FAILED",
  "NETSUITE_REFUSED",
];

const Body = z.object({
  action: z.enum(Object.keys(RESERVATION_ACTIONS) as [ReservationAction, ...ReservationAction[]]),
});

/** The user's NetSuite buildings, as the Suitelet checks the reservation is in one. */
async function scopeOf(user: Parameters<typeof receptionBuildings>[0]) {
  const buildings = await receptionBuildings(user);
  return buildings.map((b) => b.netsuiteId).sort().join(",");
}

// ── GET /api/mobile/v1/reservations/:id/actions ─────────────────────────────
// What can be done to the reservation right now, and what each action would
// refuse or create — for the buttons and confirmation sheets. Read-only.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);
  const scope = await scopeOf(user);
  if (!scope) return mobileError("NOT_FOUND", 404);

  const result = await fetchReservationActions(id, scope);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] reservation actions failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const a = result.data;
  return NextResponse.json({
    today: omanToday(),
    status: reservationStatus(a.status),
    units: a.units,
    actions: a.actions,
    checkIn: a.checkIn ?? null,
    contractIds: a.contractIds ?? [],
    contractPeriods: a.contracts?.periods ?? [],
    checkOut: a.checkOut ?? null,
  });
}

// ── POST /api/mobile/v1/reservations/:id/actions  { action } ────────────────
// CHECK_IN · CREATE_CONTRACTS · CHECK_OUT · CANCEL, done in NetSuite exactly
// like the reservation form's buttons. Refusals come back as 409 with the
// reason as the message ("UNIT_NOT_READY|BS-703,BS-704" lists the units).
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return mobileError("VALIDATION", 400);
  const scope = await scopeOf(user);
  if (!scope) return mobileError("NOT_FOUND", 404);

  const by = `${user.name || user.email} (${user.role}, app)`;
  const result = await runReservationAction(parsed.data.action, id, scope, by);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    if (result.code && REFUSALS.includes(result.code)) {
      const units = Array.isArray(result.body?.units) ? (result.body.units as unknown[]).map(String) : [];
      if (result.code === "NETSUITE_REFUSED" || result.code === "CONTRACT_FAILED") {
        console.error(`[mobile] reservation ${parsed.data.action} refused by NetSuite:`, result.error);
      }
      return mobileError("REJECTED", 409, units.length ? `${result.code}|${units.join(",")}` : result.code);
    }
    console.error(`[mobile] reservation ${parsed.data.action} failed:`, result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const d = result.data;
  return NextResponse.json({
    ok: true,
    status: d.status ? reservationStatus(d.status) : null,
    contracts: d.contractIds?.length ?? null,
    brokerWarning: d.brokerCommission?.message ?? null,
    journalQueued: d.journalQueued ?? null,
  });
}
