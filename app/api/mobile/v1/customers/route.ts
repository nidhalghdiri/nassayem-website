import { NextResponse } from "next/server";
import { z } from "zod";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, newCustomer, receptionBuildings, searchCustomers, toAppCustomer } from "@/lib/netsuiteMobile";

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

const NewCustomer = z.object({
  check: z.boolean().default(false),
  building: z.string().min(1),
  name: z.string().trim().min(3).max(80),
  idPassport: z.string().trim().min(4).max(30),
  nationality: z.string().trim().max(60).optional(),
  waCountry: z.string().regex(/^\d{1,6}$/),
  waLocal: z.string().trim().min(4).max(20),
  language: z.enum(["1", "2"]),
});

// ── POST /api/mobile/v1/customers ───────────────────────────────────────────
// A new guest, saved in NetSuite as reception's customer form: full name,
// ID/passport, WhatsApp, message language and the building as its location.
// { check: true } saves nothing. Refusals: 409 with
//   DUPLICATE_ID|<customer id>|<number name>   the ID is already a customer
//   INVALID_WHATSAPP|<NetSuite's message>
//   BLACKLISTED|<reason>
export async function POST(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const parsed = NewCustomer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return mobileError("VALIDATION", 400);
  const { check, building: buildingId, ...input } = parsed.data;

  const buildings = await receptionBuildings(user);
  const building = buildings.find((b) => b.id === buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);
  const scope = buildings.map((b) => b.netsuiteId).join(",");

  const by = `${user.name || user.email} (${user.role}, app)`;
  const result = await newCustomer(input, building.netsuiteId, scope, by, !check);
  if (!result.ok) {
    if (result.code === "DUPLICATE_ID") {
      const first = (result.body?.customers as { id: string; number: string | null; name: string | null }[] | undefined)?.[0];
      const label = [first?.number, first?.name].filter(Boolean).join(" ");
      return mobileError("REJECTED", 409, first ? `DUPLICATE_ID|${first.id}|${label}` : "DUPLICATE_ID");
    }
    if (result.code === "INVALID_WHATSAPP" || result.code === "BLACKLISTED") {
      return mobileError("REJECTED", 409, `${result.code}|${result.error}`);
    }
    if (result.code === "NETSUITE_REFUSED") {
      console.error("[mobile] new customer refused by NetSuite:", result.error);
      return mobileError("REJECTED", 409, `NETSUITE_REFUSED|${result.error}`);
    }
    console.error("[mobile] new customer failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const d = result.data;
  return NextResponse.json({
    check,
    id: d.id ?? null,
    number: d.number ?? null,
    name: d.name,
    phone: d.phone ?? null,
  });
}
