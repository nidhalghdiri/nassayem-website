import { NextResponse } from "next/server";
import { z } from "zod";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { approveDailyReport, canUseReception, omanToday, receptionBuildings } from "@/lib/netsuiteMobile";

export const maxDuration = 120;

const Body = z.object({
  building: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().max(300).optional().default(""), // travels in the URL (GET only)
});

// Refusals the app explains to the user (the Suitelet's codes).
const RULES = ["NOT_YET", "ALREADY_APPROVED", "RECEIPTS_MISSING", "NO_CASH_ACCOUNT"];

// ── POST /api/mobile/v1/daily-report/approve  { building, date, note? } ──────
// The receptionist's end-of-day sign-off, saved in NetSuite like the daily
// report form does. Past days only, once, and every card/bank payment must
// have its slip. NetSuite recomputes the figures itself.
export async function POST(request: Request) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return mobileError("VALIDATION", 400);
  const { building: buildingId, date, note } = parsed.data;
  if (date >= omanToday()) return mobileError("REJECTED", 409, "NOT_YET");

  const building = (await receptionBuildings(user)).find((b) => b.id === buildingId);
  if (!building) return mobileError("NOT_FOUND", 404);

  const result = await approveDailyReport(building.netsuiteId, date, note.trim(), user.name || user.email);
  if (!result.ok) {
    if (result.code && RULES.includes(result.code)) return mobileError("REJECTED", 409, result.code);
    console.error("[mobile] daily report approval failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  return NextResponse.json({ ok: true, approval: result.data.approval });
}
