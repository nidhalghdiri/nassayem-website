import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchPayments,
  omanToday,
  PAYMENT_RANGES,
  paymentRangeStart,
  receptionBuildings,
  toAppPayment,
  type PaymentKind,
  type PaymentRange,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/payments?range=today|week|month&building=…&fresh=1 ─────
// Customer payments received at one building, newest first, with totals by
// kind (cash, card, transfer…) so the front desk can match the cash drawer.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const range = (params.get("range") ?? "today") as PaymentRange;
  if (!PAYMENT_RANGES.includes(range)) return mobileError("VALIDATION", 400);

  const buildings = await receptionBuildings(user);
  const date = omanToday();
  const from = paymentRangeStart(range, date);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  const empty = { total: 0, count: 0, byKind: [] as { kind: PaymentKind; total: number; count: number }[] };
  if (buildings.length === 0) {
    return NextResponse.json({ date, range, from, to: date, buildings: [], buildingId: null, summary: empty, payments: [] });
  }

  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const result = await fetchPayments(building.netsuiteId, from, date, params.get("fresh") === "1");
  if (!result.ok) {
    console.error("[mobile] payments failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const rows = [...result.data.payments].sort(
    (a, b) => (b.date ?? "").localeCompare(a.date ?? "") || (b.time ?? "").localeCompare(a.time ?? "") || Number(b.id) - Number(a.id),
  );
  const payments = rows.map(toAppPayment);

  const kinds = new Map<PaymentKind, { kind: PaymentKind; total: number; count: number }>();
  for (const p of payments) {
    const k = kinds.get(p.kind) ?? { kind: p.kind, total: 0, count: 0 };
    k.total += p.amount;
    k.count += 1;
    kinds.set(p.kind, k);
  }
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const summary = {
    total: round(payments.reduce((sum, p) => sum + p.amount, 0)),
    count: payments.length,
    byKind: [...kinds.values()].map((k) => ({ ...k, total: round(k.total) })).sort((a, b) => b.total - a.total),
  };

  return NextResponse.json({ date, range, from, to: date, buildings: publicBuildings, buildingId: building.id, summary, payments });
}
