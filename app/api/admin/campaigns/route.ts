import { NextRequest } from "next/server";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { marketingRoute } from "@/lib/marketing/api";
import { CampaignError } from "@/lib/marketing/campaigns";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(["PROMOTION", "SURVEY"]),
});

export async function POST(req: NextRequest) {
  return marketingRoute(async (user) => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new CampaignError("INVALID");
    const { id } = await prisma.campaign.create({
      data: { ...parsed.data, createdBy: user.name ?? user.email },
    });
    return { id };
  });
}
