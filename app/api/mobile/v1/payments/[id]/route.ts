import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, fetchPaymentDetail, receptionBuildings, toAppPayment } from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/payments/:id?fresh=1 ──────────────────────────────────
// One customer payment: method, account, who took it, and the charges it paid.
// Only in a building the user may see.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  const result = await fetchPaymentDetail(id, fresh);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] payment detail failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const { payment: p, customer } = result.data;
  const buildings = await receptionBuildings(user);
  const building = buildings.find((b) => b.netsuiteId === p.buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);
  const { netsuiteId: _n, ...publicBuilding } = building;

  return NextResponse.json({
    payment: {
      ...toAppPayment(p),
      memo: p.memo,
      building: publicBuilding,
      applied: p.applied.map((a) => ({ ref: a.ref, date: a.date, total: a.total, amount: a.amount })),
      unapplied: p.unapplied,
      hasReceipt: p.hasReceipt,
      // Same rule as the daily report: card/bank payments need the slip,
      // which can be added until that day is approved.
      receiptMissing: !!p.needsReceipt && !p.hasReceipt,
      canAddReceipt: !!p.needsReceipt && !p.hasReceipt && !p.dayApproved,
    },
    customer: customer ?? null,
  });
}
