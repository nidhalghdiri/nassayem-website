import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchOpenCharges,
  fetchPaymentSetup,
  omanToday,
  receptionBuildings,
} from "@/lib/netsuiteMobile";

const METHODS = [
  { id: "1", kind: "CASH" },
  { id: "7", kind: "CARD" },
  { id: "8", kind: "TRANSFER" },
] as const;

// ── GET /api/mobile/v1/payments/new?building&customer&reservation&fresh ─────
// What the payment form needs: the user's buildings and, for the chosen one,
// the account each method goes to, who it's "collected by" and whether
// today's daily report is approved (then no payment can be taken). With a
// customer: their unpaid contracts there (the reservation's only, when given),
// oldest first — what the payment will pay.
export async function GET(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const params = new URL(request.url).searchParams;
  const customerId = params.get("customer");
  const reservationId = params.get("reservation");
  if ((customerId && !/^\d+$/.test(customerId)) || (reservationId && !/^\d+$/.test(reservationId))) {
    return mobileError("VALIDATION", 400);
  }

  const buildings = await receptionBuildings(user);
  const publicBuildings = buildings.map(({ netsuiteId: _n, ...b }) => b);
  if (buildings.length === 0) {
    return NextResponse.json({ today: omanToday(), buildings: [], buildingId: null, setup: null, charges: null });
  }
  const building = buildings.find((b) => b.id === params.get("building")) ?? buildings[0];
  const scope = buildings.map((b) => b.netsuiteId).join(",");

  const [setup, charges] = await Promise.all([
    fetchPaymentSetup(building.netsuiteId, params.get("fresh") === "1"),
    customerId ? fetchOpenCharges(customerId, building.netsuiteId, scope, reservationId ?? undefined) : null,
  ]);
  if (!setup.ok || (charges && !charges.ok)) {
    const error = !setup.ok ? setup.error : charges && !charges.ok ? charges.error : "";
    console.error("[mobile] payment form failed:", error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const s = setup.data.buildings[0];
  return NextResponse.json({
    today: setup.data.today,
    buildings: publicBuildings,
    buildingId: building.id,
    setup: {
      todayApproved: s?.todayApproved ?? false,
      collectedBy: s?.collectedBy?.name ?? null,
      methods: METHODS.map((m) => ({
        id: m.id,
        kind: m.kind,
        account: s?.accounts[m.id]?.name ?? null,
        // First = suggested. Staff pick one like "Account" on the NetSuite form.
        accounts: (s?.accountOptions?.[m.id] ?? (s?.accounts[m.id] ? [s.accounts[m.id]!] : [])).map((a) => ({
          id: a.id,
          name: a.name ?? a.id,
        })),
      })),
    },
    charges: charges?.ok
      ? {
          list: charges.data.charges.map((c) => ({
            contractId: c.contractId,
            ref: c.ref,
            reservationId: c.reservationId,
            startDate: c.startDate,
            endDate: c.endDate,
            total: c.total,
            due: c.due,
          })),
          totalDue: charges.data.totalDue,
          otherDue: charges.data.otherDue,
        }
      : null,
  });
}
