/**
 * Manager-only: send one broker to NetSuite now (the "Sync" button on
 * /admin/brokers).
 */

import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { hasManagerAccess } from "@/lib/tasks/constants";
import { syncBrokerToNetsuite } from "@/lib/broker";
import { isBrokerSuiteletConfigured } from "@/lib/netsuite";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = await getCurrentAdminUser();
  if (!admin || !hasManagerAccess(admin.role)) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  if (!isBrokerSuiteletConfigured()) {
    return NextResponse.json({ ok: false, error: "not-configured" }, { status: 503 });
  }

  const { id } = await params;
  const ok = await syncBrokerToNetsuite(id);
  const row = await prisma.broker.findUnique({
    where: { id },
    select: { nsSyncStatus: true, nsSyncError: true },
  });
  if (!row) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

  return NextResponse.json({ ok, status: row.nsSyncStatus, error: row.nsSyncError });
}
