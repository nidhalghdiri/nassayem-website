import { NextResponse } from "next/server";
import { mobileError, requireMobileUser, type MobileBuilding } from "@/lib/mobileApi";
import {
  buildingsByNetsuiteId,
  canUseReception,
  fetchCustomerStatement,
  omanToday,
  receptionBuildings,
} from "@/lib/netsuiteMobile";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

// NetSuite transaction type → what the statement calls it.
const KIND: Record<string, StatementKind> = {
  CuTrSale: "RESERVATION",
  CustInvc: "INVOICE",
  CustPymt: "PAYMENT",
  CustDep: "PAYMENT",
  CustCred: "CREDIT_MEMO",
  CustRfnd: "REFUND",
  Check: "REFUND",
  Journal: "JOURNAL",
};
type StatementKind = "RESERVATION" | "INVOICE" | "PAYMENT" | "CREDIT_MEMO" | "REFUND" | "JOURNAL" | "OTHER";

const round = (n: number) => Math.round(n * 1000) / 1000;

// ── GET /api/mobile/v1/customers/:id/statement?from&to&building&fresh ───────
// كشف حساب: the customer's receivable transactions with a running balance.
// Receptionists only ever see their own buildings; supervisors and managers
// see every building. Rows before `from` add up into the opening balance.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  const search = new URL(request.url).searchParams;
  const from = search.get("from") || null;
  const to = search.get("to") || null;
  if ((from && !isoDate.test(from)) || (to && !isoDate.test(to)) || (from && to && from > to)) {
    return mobileError("VALIDATION", 400, "Invalid period.");
  }

  // Whose buildings: a receptionist's own list, everyone else all of them.
  const limited = user.role === "RECEPTIONIST";
  const allowed = limited ? await receptionBuildings(user) : [];
  if (limited && allowed.length === 0) return mobileError("NOT_FOUND", 404);
  const scope = limited ? allowed.map((b) => b.netsuiteId).sort().join(",") : "";

  const result = await fetchCustomerStatement(id, scope, search.get("fresh") === "1");
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] customer statement failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const { customer, rows: all, allBalance } = result.data;

  // Building tabs: the buildings this customer has transactions in.
  const names = await buildingsByNetsuiteId();
  const seen = new Map<string, MobileBuilding>();
  for (const r of all) {
    const b = r.buildingId ? names.get(r.buildingId) : undefined;
    if (b && r.buildingId) seen.set(r.buildingId, b);
  }
  const buildings = [...seen.values()].sort((a, b) => a.nameEn.localeCompare(b.nameEn));

  const requested = search.get("building");
  let buildingNsId: string | null = null;
  if (requested) {
    const match = [...names.entries()].find(([, b]) => b.id === requested);
    if (!match || (limited && !allowed.some((b) => b.id === requested))) return mobileError("NOT_FOUND", 404);
    buildingNsId = match[0];
  }

  let opening = 0;
  let running = 0;
  let totalDebit = 0;
  let totalCredit = 0;
  const rows = [];
  for (const r of all) {
    if (buildingNsId && r.buildingId !== buildingNsId) continue;
    if (from && r.date && r.date < from) {
      opening += r.debit - r.credit;
      continue;
    }
    if (to && r.date && r.date > to) continue;
    if (rows.length === 0) running = opening;
    running += r.debit - r.credit;
    totalDebit += r.debit;
    totalCredit += r.credit;
    const known = r.buildingId ? names.get(r.buildingId) : undefined;
    rows.push({
      id: r.id,
      kind: (r.type && KIND[r.type]) || ("OTHER" as StatementKind),
      typeName: r.typeName,
      // "Contract #CNS12588" → "CNS12588"
      number: r.ref ? r.ref.replace(/^.*#\s*/, "") : null,
      date: r.date,
      memo: r.memo,
      building: known ?? null,
      buildingName: known ? null : r.buildingName,
      unit: r.unit,
      startDate: r.startDate,
      endDate: r.endDate,
      debit: round(r.debit),
      credit: round(r.credit),
      balance: round(running),
    });
  }

  // A receptionist sees part of the account when the customer also has
  // transactions in other buildings.
  const scopedTotal = all.reduce((s, r) => s + r.debit - r.credit, 0);
  const partial = limited && Math.abs(allBalance - scopedTotal) > 0.0005;

  return NextResponse.json({
    today: omanToday(),
    printedBy: user.name || user.email,
    customer: {
      id: customer.id,
      number: customer.code,
      name: customer.name ?? "",
      phone: customer.phone,
      idPassport: customer.idPassport,
    },
    from,
    to,
    buildings,
    buildingId: requested,
    partial,
    openingBalance: round(opening),
    totalDebit: round(totalDebit),
    totalCredit: round(totalCredit),
    closingBalance: round(opening + totalDebit - totalCredit),
    rows,
  });
}
