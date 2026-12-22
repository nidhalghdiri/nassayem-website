import { NextResponse } from "next/server";
import { mobileError, requireMobileUser } from "@/lib/mobileApi";
import { canUseReception, fetchPaymentDetail, receptionBuildings, uploadPaymentReceipt } from "@/lib/netsuiteMobile";

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const EXTENSIONS: Record<string, "jpg" | "png" | "pdf"> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf" };

// ── POST /api/mobile/v1/payments/:id/receipt ── multipart: file ──────────────
// Attaches the card/bank slip to a payment, as NetSuite's daily report form
// does (custbody_ns_pay_bank_receipt). Only for a building the user may see.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireMobileUser();
  if (user instanceof NextResponse) return user;
  if (!canUseReception(user.role)) return mobileError("FORBIDDEN", 403);

  const { id } = await params;
  if (!/^\d+$/.test(id)) return mobileError("NOT_FOUND", 404);

  let upload: File | null = null;
  try {
    const value = (await request.formData()).get("file");
    upload = value instanceof File ? value : null;
  } catch {
    upload = null;
  }
  // Phones often send JPEGs without a type; default to JPEG.
  const ext = upload ? EXTENSIONS[upload.type || "image/jpeg"] : undefined;
  if (!upload || !ext || upload.size === 0 || upload.size > MAX_BYTES) return mobileError("VALIDATION", 400);

  const detail = await fetchPaymentDetail(id, true);
  if (!detail.ok) {
    if (detail.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] receipt: payment lookup failed:", detail.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  const buildingId = detail.data.payment.buildingId;
  const allowed = (await receptionBuildings(user)).some((b) => b.netsuiteId === buildingId);
  if (!allowed || !buildingId) return mobileError("NOT_FOUND", 404);

  const result = await uploadPaymentReceipt(buildingId, id, ext, Buffer.from(await upload.arrayBuffer()));
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return mobileError("NOT_FOUND", 404);
    console.error("[mobile] receipt upload failed:", result.error);
    return mobileError("SERVER", 502, "NetSuite is not reachable right now.");
  }
  return NextResponse.json({ ok: true });
}
