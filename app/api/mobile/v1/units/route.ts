import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchUnits,
  omanToday,
  receptionBuildings,
  toAppReservation,
  toAppUnit,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/units?building=<website building id>&fresh=1 ─────────
// One building's units from NetSuite with today's status and current guest.
// Defaults to the user's first building; `buildings` lists the ones they can
// switch to. `fresh=1` (pull-to-refresh) skips the one-minute cache.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const buildings = await receptionBuildings(user);
  const date = omanToday();
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  if (buildings.length === 0) {
    return NextResponse.json({ date, buildings: [], buildingId: null, units: [] });
  }

  const requested = params.get("building");
  const building = buildings.find((b) => b.id === requested) ?? buildings[0];

  const result = await fetchUnits(building.netsuiteId, date, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] units failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const names = new Map(buildings.map(({ netsuiteId, ...b }) => [netsuiteId, b]));
  return NextResponse.json({
    date,
    buildings: publicBuildings,
    buildingId: building.id,
    units: result.data.units.map((u) => ({
      ...toAppUnit(u),
      current: u.current ? toAppReservation(u.current, names) : null,
    })),
  });
}
