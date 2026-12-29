// Shared by the campaign and template API routes.

import { NextResponse } from "next/server";
import type { AdminUser } from "@prisma/client";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { uploadToR2 } from "@/lib/r2";
import { CampaignError } from "./campaigns";
import { ImportError } from "./importFile";
import { MetaApiError } from "./metaTemplates";
import { canPrepareCampaigns } from "./permissions";

/**
 * Runs a route for managers and marketing. Errors come back as `{ code }`,
 * which the forms translate (see errors.ts), or `{ error }` with Meta's text.
 */
export async function marketingRoute(
  handler: (user: AdminUser) => Promise<object>,
): Promise<NextResponse> {
  const user = await getCurrentAdminUser();
  if (!user || !canPrepareCampaigns(user.role)) {
    return NextResponse.json({ code: "FORBIDDEN" }, { status: 403 });
  }
  try {
    return NextResponse.json(await handler(user));
  } catch (err) {
    if (err instanceof CampaignError) {
      return NextResponse.json({ code: err.code, count: err.count }, { status: err.httpStatus });
    }
    if (err instanceof ImportError) return NextResponse.json({ code: err.message }, { status: 400 });
    if (err instanceof MetaApiError) return NextResponse.json({ error: err.message }, { status: 502 });
    console.error("[marketing]", err);
    return NextResponse.json({ code: "SERVER" }, { status: 500 });
  }
}

const IMAGE_EXTENSIONS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // WhatsApp allows 5 MB, Vercel requests 4.5 MB

/** The image of a form, checked against WhatsApp's rules. */
export function readImage(value: FormDataEntryValue | null): File {
  if (!(value instanceof File) || value.size === 0) throw new CampaignError("NO_IMAGE");
  if (!IMAGE_EXTENSIONS[value.type]) throw new CampaignError("IMAGE_TYPE");
  if (value.size > MAX_IMAGE_BYTES) throw new CampaignError("IMAGE_TOO_LARGE");
  return value;
}

export async function storeCampaignImage(image: File): Promise<string> {
  const key = `campaigns/${crypto.randomUUID()}.${IMAGE_EXTENSIONS[image.type]}`;
  return uploadToR2(key, Buffer.from(await image.arrayBuffer()), image.type);
}
