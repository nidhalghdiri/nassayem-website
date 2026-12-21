import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  buildingsByNetsuiteId,
  canUseReception,
  fetchCustomerDetail,
  toAppCustomer,
  toAppReservation,
} from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/customers/:id ─────────────────────────────────────────
// A NetSuite customer with their reservations (newest first).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  const result = await fetchCustomerDetail(id);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] customer detail failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const names = await buildingsByNetsuiteId();
  const { customer, reservations } = result.data;
  return NextResponse.json({
    customer: {
      ...toAppCustomer(customer),
      blacklistReason: customer.blacklistReason,
      cashbackBalance: customer.cashbackBalance,
    },
    reservations: reservations.map((r) => toAppReservation(r, names)),
  });
}
