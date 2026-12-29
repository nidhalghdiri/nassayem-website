/** Every minute: continues running WhatsApp campaigns (see lib/marketing/sender.ts). */
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { sendCampaign } from "@/lib/marketing/sender";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const BUDGET_MS = 50_000; // finish before the next run starts

export async function GET(req: Request) {
  // Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const running = await prisma.campaign.findMany({
    where: { status: "RUNNING" },
    select: { id: true },
    orderBy: { startedAt: "asc" },
  });
  const deadline = Date.now() + BUDGET_MS;
  for (const { id } of running) {
    await sendCampaign(id, deadline - Date.now()).catch((err) =>
      console.error(`[cron/campaigns] ${id} failed:`, err),
    );
  }
  return NextResponse.json({ running: running.length });
}
