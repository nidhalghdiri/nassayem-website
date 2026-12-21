import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, searchCustomers, toAppCustomer } from "@/lib/netsuiteMobile";

// ── GET /api/mobile/v1/customers?q=… ─────────────────────────────────────────
// Search NetSuite customers by name, phone (last 8 digits), ID/passport or
// customer number. All customers, not only the user's buildings: returning
// guests move between buildings. At most 30 results, newest first.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return mobileError("VALIDATION", 400, "Type at least 2 characters.");

  const result = await searchCustomers(q);
  if (!result.ok) {
    console.error("[mobile] customer search failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  return NextResponse.json({ customers: result.data.customers.map(toAppCustomer) });
}
