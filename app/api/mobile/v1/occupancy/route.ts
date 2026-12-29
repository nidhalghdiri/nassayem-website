import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, fetchUnitStatus, omanToday, receptionBuildings } from "@/lib/netsuiteMobile";

const STATUS = { "1": "VACANT", "2": "OCCUPIED", "3": "CLEANING", "4": "MAINTENANCE" } as const;
type Status = (typeof STATUS)[keyof typeof STATUS];

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function countOf(units: { status: Status }[]) {
  const c = { total: units.length, VACANT: 0, OCCUPIED: 0, CLEANING: 0, MAINTENANCE: 0 };
  for (const u of units) c[u.status] += 1;
  return c;
}

// ── GET /api/mobile/v1/occupancy?building=<id>&fresh=1 ──────────────────────
// The reception dashboard's "تقرير نسبة الإشغال" and "تقرير حالة الشقق": how
// many units are vacant, occupied, cleaning or under maintenance right now,
// for one building or all the user's buildings (`building` left out), and —
// for one building — every unit by floor.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const buildings = await receptionBuildings(user);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  const date = omanToday();
  if (buildings.length === 0) {
    return NextResponse.json({ date, buildings: [], buildingId: null, counts: null, byBuilding: [], floors: [] });
  }

  // One building unless the user has several and asked for all of them.
  const requested = params.get("building");
  const building = requested
    ? buildings.find((b) => b.id === requested)
    : buildings.length === 1
      ? buildings[0]
      : null;
  if (requested && !building) return mobileError("NOT_FOUND", 404);

  const ids = (building ? [building] : buildings).map((b) => b.netsuiteId).sort().join(",");
  const result = await fetchUnitStatus(ids, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] unit status failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  // Active units only, so the rate and the unit grid always agree.
  const units = result.data.units
    .filter((u) => !u.inactive)
    .map((u) => ({
      id: u.id,
      code: u.code,
      buildingId: u.buildingId,
      floor: u.floor,
      typeId: u.typeId,
      status: (u.statusId && STATUS[u.statusId as keyof typeof STATUS]) || ("VACANT" as Status),
    }));

  const byBuilding = building
    ? []
    : buildings
        .map(({ netsuiteId, ...b }) => ({ building: b, counts: countOf(units.filter((u) => u.buildingId === netsuiteId)) }))
        .filter((r) => r.counts.total > 0)
        .sort((a, b) => b.counts.OCCUPIED / b.counts.total - a.counts.OCCUPIED / a.counts.total);

  // Floors, ground first, each with its units in number order.
  const floors = building
    ? [...new Set(units.map((u) => u.floor ?? "—"))]
        .sort((a, b) => natural.compare(a, b))
        .map((floor) => ({
          floor,
          units: units
            .filter((u) => (u.floor ?? "—") === floor)
            .sort((a, b) => natural.compare(a.code, b.code))
            .map(({ id, code, status, typeId }) => ({ id, code, status, typeId })),
        }))
    : [];

  return NextResponse.json({
    date,
    buildings: publicBuildings,
    buildingId: building?.id ?? null,
    counts: countOf(units),
    byBuilding,
    floors,
  });
}
