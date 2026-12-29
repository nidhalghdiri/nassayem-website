import type { CampaignSendStatus } from "@prisma/client";
import prisma from "@/lib/prisma";

export type CampaignStats = {
  total: number;
  /** Cumulative: a read message also counts as sent and delivered. */
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
  byStatus: Partial<Record<CampaignSendStatus, number>>;
};

/** Results of one campaign, or of all of them; look them up by campaign id. */
export async function loadCampaignStats(id?: string): Promise<(id: string) => CampaignStats> {
  const [statuses, replies] = await Promise.all([
    prisma.campaignCustomer.groupBy({
      by: ["campaignId", "sendStatus"],
      where: { campaignId: id },
      _count: { _all: true },
    }),
    prisma.campaignCustomer.groupBy({
      by: ["campaignId"],
      // Survey customers from before replies were recorded have a feedback status.
      where: {
        campaignId: id,
        OR: [{ repliedAt: { not: null } }, { status: { in: ["IN_PROGRESS", "DONE"] } }],
      },
      _count: { _all: true },
    }),
  ]);

  return (campaignId) => {
    const byStatus: CampaignStats["byStatus"] = {};
    for (const s of statuses) if (s.campaignId === campaignId) byStatus[s.sendStatus] = s._count._all;
    const read = byStatus.READ ?? 0;
    const delivered = read + (byStatus.DELIVERED ?? 0);
    return {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      sent: delivered + (byStatus.SENT ?? 0),
      delivered,
      read,
      replied: replies.find((r) => r.campaignId === campaignId)?._count._all ?? 0,
      failed: byStatus.FAILED ?? 0,
      byStatus,
    };
  };
}
