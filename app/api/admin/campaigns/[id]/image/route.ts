import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { marketingRoute, readImage, storeCampaignImage } from "@/lib/marketing/api";
import { CampaignError, editDraft } from "@/lib/marketing/campaigns";

export const maxDuration = 60;

/** Sets the header image every customer of this campaign receives. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return marketingRoute(async () => {
    const image = readImage((await req.formData()).get("image"));
    const campaign = await prisma.campaign.findUnique({ where: { id }, select: { status: true } });
    if (campaign?.status !== "DRAFT") throw new CampaignError("NOT_DRAFT", 409);
    const headerImageUrl = await storeCampaignImage(image);
    await editDraft(id, (tx) => tx.campaign.update({ where: { id }, data: { headerImageUrl } }));
    return { headerImageUrl };
  });
}
