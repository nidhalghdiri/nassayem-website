/**
 * Retries sending brokers from /new-broker to NetSuite (customrecord_ns_broker).
 * Picks up rows that are still PENDING (the inline push never ran, or they
 * registered before the Suitelet existed) or FAILED, up to
 * MAX_BROKER_SYNC_ATTEMPTS. Scheduled in vercel.json.
 */

import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { MAX_BROKER_SYNC_ATTEMPTS, syncBrokerToNetsuite } from "@/lib/broker";
import { isBrokerSuiteletConfigured } from "@/lib/netsuite";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  // Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Until the Suitelet URL is set, leave every broker PENDING rather than
  // burning their retry attempts.
  if (!isBrokerSuiteletConfigured()) {
    return NextResponse.json({ skipped: "NETSUITE_BROKER_SUITELET_URL not set" });
  }

  // PENDING rows changed in the last 5 minutes are still being pushed inline.
  const stalePending = new Date(Date.now() - 5 * 60 * 1000);
  const rows = await prisma.broker.findMany({
    where: {
      active: true,
      nsSyncAttempts: { lt: MAX_BROKER_SYNC_ATTEMPTS },
      OR: [
        { nsSyncStatus: "FAILED" },
        { nsSyncStatus: "PENDING", updatedAt: { lt: stalePending } },
      ],
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });

  let synced = 0;
  for (const { id } of rows) {
    if (await syncBrokerToNetsuite(id)) synced++;
  }
  return NextResponse.json({ checked: rows.length, synced, failed: rows.length - synced });
}
