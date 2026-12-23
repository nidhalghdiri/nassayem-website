import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  addDays,
  canUseReception,
  fetchAvailability,
  omanToday,
  receptionBuildings,
  type NsAvailability,
} from "@/lib/netsuiteMobile";

type NsRes = NsAvailability["reservations"][number];

const daysBetweenIso = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

const MAX_NIGHTS = 62;
const iso = /^\d{4}-\d{2}-\d{2}$/;

// Order of the dashboard's unit-type list: A, 1BHK, 2BHK, 3BHK, villa 3, villa 5.
const TYPE_ORDER = ["2", "3", "1", "4", "6", "5"];

/** "F" free, "A" booked (pending check-in), "B" guest in the unit. */
type Half = "F" | "A" | "B";

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// ── GET /api/mobile/v1/availability?building&from&to&type&fresh ─────────────
// Which units of one building are free for a stay from check-in `from` to
// check-out `to` — the reception dashboard's "تقرير الشقق المتاحة". A unit is
// available when no active reservation covers any night in between. Each day
// comes as two halves like the dashboard: the morning belongs to last night's
// guest, the evening to tonight's.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const today = omanToday();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (!iso.test(from) || !iso.test(to) || from >= to || from < addDays(today, -31) || to > addDays(from, MAX_NIGHTS)) {
    return mobileError("VALIDATION", 400);
  }
  const type = params.get("type");

  const buildings = await receptionBuildings(user);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  if (buildings.length === 0) {
    return NextResponse.json({ from, to, buildings: [], buildingId: null, types: [], units: [] });
  }
  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];

  const result = await fetchAvailability(building.netsuiteId, from, to, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] availability failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const { units, reservations, prices = {} } = result.data;
  const nights = daysBetweenIso(from, to);

  // Unit types in this building, for the filter chips.
  const typeCount = new Map<string, { id: string; name: string | null; count: number }>();
  for (const u of units) {
    if (!u.typeId) continue;
    const t = typeCount.get(u.typeId) ?? { id: u.typeId, name: u.type, count: 0 };
    t.count += 1;
    typeCount.set(u.typeId, t);
  }
  const rank = (id: string) => (TYPE_ORDER.indexOf(id) === -1 ? 99 : TYPE_ORDER.indexOf(id));
  const types = [...typeCount.values()].sort((a, b) => rank(a.id) - rank(b.id));

  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  const byUnit = new Map<string, NsRes[]>();
  for (const r of reservations) {
    const list = byUnit.get(r.unitId) ?? [];
    list.push(r);
    byUnit.set(r.unitId, list);
  }

  const rows = units
    .filter((u) => !type || u.typeId === type)
    .map((u) => {
      const stays = (byUnit.get(u.id) ?? []).sort((a, b) => a.startDate.localeCompare(b.startDate));
      // Night of day d is taken when a stay starts on/before d and ends after d.
      const night = (d: string): Half => stays.find((r) => r.startDate <= d && r.endDate > d)?.statusCode ?? "F";
      const halves = days.map((d) => [night(addDays(d, -1)), night(d)] as [Half, Half]);
      const blocking = stays.filter((r) => r.startDate < to && r.endDate > from);
      return {
        id: u.id,
        code: u.code,
        typeId: u.typeId,
        type: u.type,
        available: blocking.length === 0,
        // The type's rate to quote (dynamic) and the lowest allowed (final), × nights.
        price: u.typeId && prices[u.typeId]
          ? {
              rate: prices[u.typeId].dynamic,
              total: prices[u.typeId].dynamic * nights,
              minRate: prices[u.typeId].final,
              minTotal: prices[u.typeId].final * nights,
            }
          : null,
        days: halves.map(([am, pm]) => am + pm),
        stays: blocking.map((r) => ({
          id: r.id,
          ref: r.ref,
          status: r.statusCode === "B" ? "CHECKED_IN" : "PENDING",
          guestName: r.guestName,
          startDate: r.startDate,
          endDate: r.endDate,
        })),
      };
    })
    .sort((a, b) => Number(b.available) - Number(a.available) || natural.compare(a.code, b.code));

  return NextResponse.json({
    from,
    to,
    nights,
    buildings: publicBuildings,
    buildingId: building.id,
    types,
    units: rows,
  });
}
