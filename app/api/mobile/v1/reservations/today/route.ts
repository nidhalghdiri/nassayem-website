import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchFrontDesk,
  groupFrontDesk,
  omanToday,
  receptionBuildings,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/reservations/today ────────────────────────────────────
// Today's check-ins and check-outs (Oman date) from NetSuite, for the Home
// screen's Reception card: a receptionist's own buildings, or every building
// for managers. Same data as /front-desk, counted.
// { date, checkIns: { total, done }, checkOuts: { total, done } }
export async function GET() {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const date = omanToday();
  const ids = (await receptionBuildings(user)).map((b) => b.netsuiteId).sort();
  if (ids.length === 0) {
    return NextResponse.json({ date, checkIns: { total: 0, done: 0 }, checkOuts: { total: 0, done: 0 } });
  }

  const result = await fetchFrontDesk(ids.join(","), date);
  if (!result.ok) {
    console.error("[mobile] today movements failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const { checkInToday, checkOutToday } = groupFrontDesk(result.data.reservations, date, new Map());
  return NextResponse.json({
    date,
    checkIns: { total: checkInToday.length, done: checkInToday.filter((r) => r.done).length },
    checkOuts: { total: checkOutToday.length, done: checkOutToday.filter((r) => r.done).length },
  });
}
