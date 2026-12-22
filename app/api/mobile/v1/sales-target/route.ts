import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, fetchSalesTarget, omanToday, receptionBuildings } from "@/lib/netsuiteMobile";

const round = (n: number) => Math.round(n * 1000) / 1000;

function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

// ── GET /api/mobile/v1/sales-target?month=YYYY-MM&fresh=1 ────────────────────
// Each of the user's buildings: the month's target and the revenue achieved
// so far. Current month (Oman time) by default, or a past month.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const today = omanToday();
  const thisMonth = today.slice(0, 7);
  const month = params.get("month") ?? thisMonth;
  // Up to two years back; never a future month.
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < shiftMonth(thisMonth, -24) || month > thisMonth) {
    return mobileError("VALIDATION", 400);
  }

  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const daysPassed = month < thisMonth ? daysInMonth : Number(today.slice(8, 10));
  const period = {
    month,
    today,
    daysInMonth,
    daysPassed,
    previous: shiftMonth(month, -1),
    next: month < thisMonth ? shiftMonth(month, 1) : null,
  };

  const buildings = await receptionBuildings(user);
  if (buildings.length === 0) {
    return NextResponse.json({ ...period, buildings: [], total: null });
  }

  const result = await fetchSalesTarget(buildings.map((b) => b.netsuiteId).join(","), month, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] sales target failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const byId = new Map(result.data.buildings.map((r) => [r.buildingId, r]));
  const rows = buildings.map(({ netsuiteId, ...building }) => {
    const r = byId.get(netsuiteId) ?? { target: 0, achieved: 0 };
    return { building, target: r.target, achieved: r.achieved };
  });
  // Biggest target first: the buildings that matter most to the month.
  rows.sort((a, b) => b.target - a.target || b.achieved - a.achieved);

  const sum = (k: "target" | "achieved") => round(rows.reduce((s, r) => s + r[k], 0));
  const total = { target: sum("target"), achieved: sum("achieved") };

  return NextResponse.json({ ...period, buildings: rows, total });
}
