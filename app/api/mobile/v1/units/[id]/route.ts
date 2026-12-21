import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchUnitDetail,
  omanToday,
  receptionBuildings,
  toAppReservation,
  toAppUnit,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/units/:id ─────────────────────────────────────────────
// A NetSuite unit (item internal id): current guest, next arrivals, last stays.
// Only for units in a building the user may see.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  const result = await fetchUnitDetail(id, omanToday());
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] unit detail failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const buildings = await receptionBuildings(user);
  const names = new Map(buildings.map(({ netsuiteId, ...b }) => [netsuiteId, b]));
  const building = names.get(result.data.unit.buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);

  const { unit, current, upcoming, past } = result.data;
  return NextResponse.json({
    unit: { ...toAppUnit(unit), building },
    current: current ? toAppReservation(current, names) : null,
    upcoming: upcoming.map((r) => toAppReservation(r, names)),
    past: past.map((r) => toAppReservation(r, names)),
  });
}
