import { NextResponse } from "next/server";
import { z } from "zod";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import {
  canUseReception,
  fetchPayments,
  newPayment,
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

export const maxDuration = 150;

const MAX_SLIP_BYTES = 4 * 1024 * 1024;
const SLIP_TYPES: Record<string, "jpg" | "png" | "pdf"> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };

// NetSuite refusals the app explains (409, message "CODE" or "CODE|detail").
const PAYMENT_REFUSALS = ["REF_REQUIRED", "DAY_APPROVED", "NO_ACCOUNT", "SLIP_REQUIRED", "INVALID", "NETSUITE_REFUSED"];

const NewPayment = z
  .object({
    check: z.enum(["0", "1"]).default("0"),
    building: z.string().min(1),
    customerId: z.string().regex(/^\d{1,12}$/),
    amount: z.coerce.number().positive().max(100_000),
    method: z.enum(["1", "7", "8"]),
    accountId: z.string().regex(/^\d{1,12}$/).optional(),
    ref: z.string().trim().max(30).regex(/^[A-Za-z0-9-]*$/).optional(),
    note: z.string().trim().max(200).optional(),
    reservationId: z.string().regex(/^\d{1,12}$/).optional(),
  })
  .refine((b) => b.method === "1" || (b.ref ?? "").length >= 3);

// ── POST /api/mobile/v1/payments ── multipart ───────────────────────────────
// A customer payment in one of the user's buildings, saved in NetSuite as
// reception's payment form: account by building and method, memo
// "قبض … - حركة رقم … - بتاريخ … - …", paying the open contracts oldest first
// (the rest stays as the guest's credit). Fields: check (1 = nothing saved),
// building, customerId, amount, method (1 cash · 7 card · 8 transfer), accountId, ref,
// note, reservationId, and file (the card/transfer slip: optional for now).
export async function POST(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return mobileError("VALIDATION", 400);
  }
  const text = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() !== "" ? v : undefined;
  };
  const parsed = NewPayment.safeParse({
    check: text("check"),
    building: text("building"),
    customerId: text("customerId"),
    amount: text("amount"),
    method: text("method"),
    accountId: text("accountId"),
    ref: text("ref"),
    note: text("note"),
    reservationId: text("reservationId"),
  });
  if (!parsed.success) return mobileError("VALIDATION", 400);
  const { check, building: buildingId, ...input } = parsed.data;
  const save = check === "0";

  const buildings = await receptionBuildings(user);
  const building = buildings.find((b) => b.id === buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);
  const scope = buildings.map((b) => b.netsuiteId).join(",");

  let slip: { ext: "jpg" | "png" | "pdf"; bytes: Buffer } | undefined;
  const file = form.get("file");
  if (save && input.method !== "1" && file instanceof File && file.size > 0) {
    // Optional for now. Phones often send JPEGs without a type; default to JPEG.
    const ext = SLIP_TYPES[file.type || "image/jpeg"];
    if (!ext || file.size > MAX_SLIP_BYTES) return mobileError("VALIDATION", 400, "Slip must be a JPG, PNG or PDF up to 4 MB");
    slip = { ext, bytes: Buffer.from(await file.arrayBuffer()) };
  }

  const by = `${user.name || user.email} (${user.role}, app)`;
  const result = await newPayment(input, building.netsuiteId, scope, by, save, slip);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    if (result.code && PAYMENT_REFUSALS.includes(result.code)) {
      if (result.code === "NETSUITE_REFUSED") console.error("[mobile] payment refused by NetSuite:", result.error);
      const detail = result.code === "NETSUITE_REFUSED" || result.code === "INVALID" ? result.error : "";
      return mobileError("REJECTED", 409, detail ? `${result.code}|${detail}` : result.code);
    }
    console.error("[mobile] payment failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }

  const d = result.data;
  return NextResponse.json({
    check: !save,
    id: d.id ?? null,
    ref: d.ref ?? null,
    existing: d.existing ?? false,
    receiptSaved: d.receiptSaved ?? null,
    date: d.date,
    amount: d.amount,
    method: d.method,
    account: d.account?.name ?? null,
    collectedBy: d.collectedBy?.name ?? null,
    memo: d.memo,
    applied: d.applied.map((a) => ({ contractId: a.contractId, ref: a.ref, startDate: a.startDate, endDate: a.endDate, due: a.due, amount: a.amount })),
    credit: d.unapplied,
  });
}
