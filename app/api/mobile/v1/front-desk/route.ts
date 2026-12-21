import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  addDays,
  canUseReception,
  fetchFrontDesk,
  groupFrontDesk,
  omanToday,
  receptionBuildings,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/front-desk?building=<website building id>&fresh=1 ────
// Check-in / check-out board for one building (Oman date): late arrivals,
// today's arrivals and departures (waiting and done), guests who overstayed,
// and tomorrow. Each guest carries phone and balance for a quick call or to
// collect money at check-out. `fresh=1` skips the one-minute cache.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const buildings = await receptionBuildings(user);
  const today = omanToday();
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  const empty = groupFrontDesk([], today, new Map());
  if (buildings.length === 0) {
    return NextResponse.json({ date: today, tomorrow: addDays(today, 1), buildings: [], buildingId: null, ...empty });
  }

  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const result = await fetchFrontDesk(building.netsuiteId, today, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] front desk failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const names = new Map(buildings.map(({ netsuiteId, ...b }) => [netsuiteId, b]));
  return NextResponse.json({
    date: today,
    tomorrow: addDays(today, 1),
    buildings: publicBuildings,
    buildingId: building.id,
    ...groupFrontDesk(result.data.reservations, today, names),
  });
}
