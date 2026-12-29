import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  addDays,
  canUseReception,
  fetchAvailability,
  fetchNewReservationOptions,
  omanToday,
  receptionBuildings,
} from "@/lib/netsuiteMobile";

const iso = /^\d{4}-\d{2}-\d{2}$/;
const MAX_NIGHTS = 400;
/** Stays may start a few days back (a guest already in, entered late). */
const BACKDATE_DAYS = 7;

const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Whole calendar months, as the NetSuite form counts a monthly stay (days ignored). */
function monthsBetween(from: string, to: string) {
  const [y1, m1] = from.split("-").map(Number);
  const [y2, m2] = to.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

// ── GET /api/mobile/v1/reservations/new?building&from&to&fresh ──────────────
// What the new reservation form needs: the user's buildings, NetSuite's lists
// (sources, sales channels, brokers, dial codes, languages) and the units of
// the building that are free for the stay, with the suggested nightly price
// (السعر الديناميكي) and the lowest allowed (النهائي) when NetSuite has one.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const today = omanToday();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  if (
    !iso.test(from) ||
    !iso.test(to) ||
    from >= to ||
    from < addDays(today, -BACKDATE_DAYS) ||
    to > addDays(from, MAX_NIGHTS)
  ) {
    return mobileError("VALIDATION", 400);
  }
  const fresh = params.get("fresh") === "1";

  const buildings = await receptionBuildings(user);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  const options = await fetchNewReservationOptions(fresh);
  if (!options.ok) {
    console.error("[mobile] new reservation options failed:", options.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const nights = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
  const months = monthsBetween(from, to);
  const base = { today, from, to, nights, months, buildings: publicBuildings, options: options.data };
  if (buildings.length === 0) return NextResponse.json({ ...base, buildingId: null, units: [] });

  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const result = await fetchAvailability(building.netsuiteId, from, to, fresh);
  if (!result.ok) {
    console.error("[mobile] new reservation units failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const { units, reservations, prices = {} } = result.data;
  const taken = new Set(reservations.filter((r) => r.startDate < to && r.endDate > from).map((r) => r.unitId));
  const free = units
    .filter((u) => u.typeId && !taken.has(u.id))
    .map((u) => {
      const price = u.typeId ? prices[u.typeId] : undefined;
      return {
        id: u.id,
        code: u.code,
        typeId: u.typeId,
        type: u.type,
        rate: price?.dynamic ?? null,
        minRate: price?.final ?? null,
      };
    })
    .sort((a, b) => natural.compare(a.code, b.code));

  return NextResponse.json({ ...base, buildingId: building.id, units: free });
}
