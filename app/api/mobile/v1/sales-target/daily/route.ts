import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, fetchDailyRevenue, omanToday, receptionBuildings } from "@/lib/netsuiteMobile";

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * How the dashboard splits the month target: days 1–10 get 50 %, days 11–20
 * get 30 %, the rest 20 %, spread evenly inside each period.
 */
function periods(daysInMonth: number) {
  const rest = Math.max(daysInMonth - 20, 0);
  return [
    { index: 1, startDay: 1, endDay: Math.min(10, daysInMonth), share: 0.5 },
    { index: 2, startDay: 11, endDay: Math.min(20, daysInMonth), share: 0.3 },
    { index: 3, startDay: 21, endDay: 20 + rest, share: 0.2 },
  ].filter((p) => p.endDay >= p.startDay);
}

// ── GET /api/mobile/v1/sales-target/daily?month=YYYY-MM&building=<id>&fresh=1 ─
// "التقرير اليومي للإيرادات" of the reception dashboard for one building, or
// all the user's buildings when `building` is left out: revenue per day
// against the daily target, the three periods, and the month total.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const today = omanToday();
  const thisMonth = today.slice(0, 7);
  const month = params.get("month") ?? thisMonth;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > thisMonth) return mobileError("VALIDATION", 400);

  const buildings = await receptionBuildings(user);
  const requested = params.get("building");
  const scope = requested ? buildings.filter((b) => b.id === requested) : buildings;
  if (requested && scope.length === 0) return mobileError("NOT_FOUND", 404);
  if (scope.length === 0) return NextResponse.json({ month, today, target: 0, days: [], periods: [], total: null });

  const result = await fetchDailyRevenue(
    scope.map((b) => b.netsuiteId).sort().join(","),
    month,
    params.get("fresh") === "1",
  );
  if (!result.ok) {
    console.error("[mobile] daily revenue failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const { target, days } = result.data;
  const split = periods(days.length);
  const dailyTarget = (day: number) => {
    const p = split.find((x) => day >= x.startDay && day <= x.endDay);
    return p ? (target * p.share) / (p.endDay - p.startDay + 1) : 0;
  };

  const rows = days.map((d, i) => ({ date: d.date, revenue: round(d.revenue), target: round(dailyTarget(i + 1)) }));
  const sumOf = (list: typeof rows) => ({
    revenue: round(list.reduce((s, r) => s + r.revenue, 0)),
    target: round(list.reduce((s, r) => s + r.target, 0)),
  });

  return NextResponse.json({
    month,
    today,
    target: round(target),
    days: rows,
    periods: split.map((p) => ({
      index: p.index,
      startDay: p.startDay,
      endDay: p.endDay,
      share: p.share,
      ...sumOf(rows.slice(p.startDay - 1, p.endDay)),
    })),
    total: sumOf(rows),
  });
}
