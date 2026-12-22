import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { addDays, canUseReception, fetchDailyReport, omanToday, receptionBuildings } from "@/lib/netsuiteMobile";

const round = (n: number) => Math.round(n * 1000) / 1000;

// ── GET /api/mobile/v1/daily-report?building=…&date=YYYY-MM-DD&fresh=1 ──────
// One building's cash drawer for one day, as in NetSuite's daily report:
// opening balance + cash received − expenses = closing balance. Card and
// booking payments are listed but go to the bank, not the drawer. Managers
// also get the account's real balance to check the closing balance against.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const today = omanToday();
  const date = params.get("date") ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date > today || date < addDays(today, -400)) {
    return mobileError("VALIDATION", 400);
  }

  const buildings = await receptionBuildings(user);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  const period = { date, today, previous: addDays(date, -1), next: date < today ? addDays(date, 1) : null };
  if (buildings.length === 0) {
    return NextResponse.json({ ...period, buildings: [], buildingId: null, report: null });
  }

  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const result = await fetchDailyReport(building.netsuiteId, date, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] daily report failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const r = result.data;
  const sumOf = (rows: { amount: number }[]) => round(rows.reduce((s, x) => s + x.amount, 0));
  const cash = r.income.filter((x) => x.kind === "CASH");
  const bank = r.income.filter((x) => x.kind !== "CASH");
  const cashIn = sumOf(cash);
  const bankIn = sumOf(bank);
  const expensesTotal = sumOf(r.expenses);
  const opening = r.openingBalance;
  const closing = opening === null ? null : round(opening + cashIn - expensesTotal);
  // Reception roles do not see the ledger balance (same rule as NetSuite's form).
  const accountBalance = user.role === "RECEPTIONIST" ? null : r.accountBalance;

  return NextResponse.json({
    ...period,
    buildings: publicBuildings,
    buildingId: building.id,
    report: {
      hasCashAccount: r.hasCashAccount,
      openingBalance: opening,
      cashIn,
      bankIn,
      expensesTotal,
      closingBalance: closing,
      accountBalance,
      matches: accountBalance === null || closing === null ? null : Math.abs(accountBalance - closing) < 0.01,
      income: r.income.map((x) => ({
        id: x.id,
        ref: x.ref ? x.ref.replace(/^Payment #/, "") : null,
        guest: x.guest,
        memo: x.memo,
        amount: x.amount,
        kind: x.kind,
        // Card/bank payments need the slip photo; NetSuite flags the missing ones.
        receiptMissing: x.kind === "BANK" && !x.hasReceipt,
      })),
      expenses: r.expenses.map((x) => ({ id: x.id, ref: x.ref, memo: x.memo, vendor: x.vendor, amount: x.amount, status: x.status })),
      approval: r.approval,
    },
  });
}
