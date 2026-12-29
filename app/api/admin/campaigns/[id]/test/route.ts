import prisma from "@/lib/prisma";
import { marketingRoute } from "@/lib/marketing/api";
import {
  assertReady,
  CampaignError,
  campaignTemplate,
  campaignVariables,
} from "@/lib/marketing/campaigns";
import { MetaApiError } from "@/lib/marketing/metaTemplates";
import { sendToCustomer } from "@/lib/marketing/sender";
import { resolveVariables } from "@/lib/marketing/template";

export const maxDuration = 60;

/**
 * Sends the message, with the first customer's values, to the signed-in
 * user's own number only: a test must not be a way around the approval.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return marketingRoute(async (user) => {
    if (!user.whatsappNumber) throw new CampaignError("NO_OWN_NUMBER");
    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new CampaignError("NOT_FOUND", 404);
    await assertReady(campaign);
    const first = await prisma.campaignCustomer.findFirstOrThrow({
      where: { campaignId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const result = await sendToCustomer(
      campaignTemplate(campaign)!,
      campaign.headerImageUrl,
      user.whatsappNumber,
      resolveVariables(campaignVariables(campaign), first),
    );
    if (!result.ok) {
      const error = result.error as { error?: { message?: string } } | string;
      throw new MetaApiError(
        typeof error === "string" ? error : (error.error?.message ?? "Meta refused the message"),
      );
    }
    return { to: user.whatsappNumber };
  });
}
