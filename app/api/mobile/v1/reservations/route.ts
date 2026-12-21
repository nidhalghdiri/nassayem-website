import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchReservations,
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
