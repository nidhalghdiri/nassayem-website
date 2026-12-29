import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { marketingRoute } from "@/lib/marketing/api";
import { CampaignError } from "@/lib/marketing/campaigns";
import { normalizePhone } from "@/lib/marketing/importFile";
import { addOptOut } from "@/lib/marketing/inbound";
import { canApproveCampaigns } from "@/lib/marketing/permissions";

async function readPhone(req: NextRequest): Promise<string> {
  const body = await req.json().catch(() => null);
  const phone = normalizePhone(String(body?.phone ?? ""));
  if (!phone) throw new CampaignError("INVALID_PHONE");
  return phone;
}

export async function POST(req: NextRequest) {
  return marketingRoute(async () => {
    await addOptOut(await readPhone(req), "staff");
    return { ok: true };
  });
}

/** Managers only: it allows marketing to someone who asked us to stop. */
export async function DELETE(req: NextRequest) {
  return marketingRoute(async (user) => {
    if (!canApproveCampaigns(user.role)) throw new CampaignError("FORBIDDEN", 403);
    await prisma.whatsAppOptOut.deleteMany({ where: { phone: await readPhone(req) } });
    return { ok: true };
  });
}
