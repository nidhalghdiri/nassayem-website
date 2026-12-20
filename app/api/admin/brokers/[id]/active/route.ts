/**
 * Manager-only: mark a broker inactive, or active again, on the website
 * (the "Inactive" / "Reactivate" buttons on /admin/brokers). NetSuite is not
 * changed; inactive brokers are just no longer sent there.
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { hasManagerAccess } from "@/lib/tasks/constants";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ active: z.boolean() });

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = await getCurrentAdminUser();
  if (!admin || !hasManagerAccess(admin.role)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  const { id } = await params;
  const { active } = parsed.data;
  const { count } = await prisma.broker.updateMany({
    where: { id },
    data: { active, inactiveAt: active ? null : new Date() },
  });
  if (count === 0) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

  return NextResponse.json({ ok: true, active });
}
