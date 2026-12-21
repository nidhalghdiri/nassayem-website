import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchReservationDetail,
  receptionBuildings,
  reservationStatus,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/reservations/:id?fresh=1 ──────────────────────────────
// One NetSuite reservation with its units, amounts and the guest's contact and
// balance. Only in a building the user may see.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  const fresh = new URL(request.url).searchParams.get("fresh") === "1";
  const result = await fetchReservationDetail(id, fresh);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] reservation detail failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const buildings = await receptionBuildings(user);
  const { reservation: r, customer } = result.data;
  const building = buildings.find((b) => b.netsuiteId === r.buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);
  const { netsuiteId: _n, ...publicBuilding } = building;

  return NextResponse.json({
    reservation: {
      id: r.id,
      ref: r.ref,
      status: reservationStatus(r.statusCode),
      customerId: r.customerId,
      guestName: r.guestName,
      building: publicBuilding,
      startDate: r.startDate,
      endDate: r.endDate,
      createdAt: r.createdAt,
      cycle: r.cycle,
      period: r.period,
      salesPerson: r.salesPerson,
      broker: r.broker,
      commissionAmount: r.commissionAmount,
      note: r.note,
      total: r.total,
      lines: r.lines,
    },
    customer: customer ?? null,
  });
}
