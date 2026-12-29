import { after, NextRequest } from "next/server";
import { marketingRoute } from "@/lib/marketing/api";
import { CampaignError, isCampaignAction, performAction } from "@/lib/marketing/campaigns";
import { sendCampaign } from "@/lib/marketing/sender";

export const maxDuration = 300;

const BUDGET_MS = 240_000; // the cron job continues what is left

/** Submit, approve, reject, withdraw, run, pause or retry a campaign. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return marketingRoute(async (user) => {
    const body = await req.json().catch(() => null);
    if (!isCampaignAction(body?.action)) throw new CampaignError("INVALID");
    await performAction(id, body.action, user, typeof body.note === "string" ? body.note : undefined);
    if (body.action === "run" || body.action === "retry") {
      after(() =>
        sendCampaign(id, BUDGET_MS).catch((err) => console.error(`[campaign] ${id} failed:`, err)),
      );
    }
    return { ok: true };
  });
}
