// What the WhatsApp webhook tells us about campaigns: delivery statuses,
// replies and opt-outs.

import prisma from "@/lib/prisma";
import { sendWhatsAppText } from "@/lib/whatsapp";
import { isOptOutReply } from "./template";

/** How long after a campaign message a reply is still treated as related to it. */
export const CAMPAIGN_REPLY_MS = 14 * 24 * 60 * 60 * 1000;

const USER_STOPPED_MARKETING = 131050;

export type MetaStatus = {
  id?: string;
  status?: string;
  recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[];
};

/** Statuses can arrive out of order, so each one only moves a message forward. */
export async function applyCampaignStatus(st: MetaStatus): Promise<void> {
  if (!st.id) return;
  const now = new Date();

  if (st.status === "delivered") {
    await prisma.campaignCustomer.updateMany({
      where: { waMessageId: st.id, sendStatus: "SENT" },
      data: { sendStatus: "DELIVERED", deliveredAt: now },
    });
  } else if (st.status === "read") {
    await prisma.campaignCustomer.updateMany({
      where: { waMessageId: st.id, sendStatus: { in: ["SENT", "DELIVERED"] } },
      data: { sendStatus: "READ", readAt: now },
    });
  } else if (st.status === "failed") {
    const error = st.errors?.[0];
    await prisma.campaignCustomer.updateMany({
      where: { waMessageId: st.id, sendStatus: "SENT" },
      data: {
        sendStatus: "FAILED",
        sendError: error?.error_data?.details || error?.message || error?.title || "Delivery failed",
        // Never received, so a later message from them is not a reply to it.
        status: "PENDING",
      },
    });
    if (error?.code === USER_STOPPED_MARKETING && st.recipient_id) {
      await addOptOut(st.recipient_id, "meta");
    }
  }
}

/** Returns true when the number was not on the list yet. */
export async function addOptOut(
  phone: string,
  source: "customer" | "meta" | "staff",
): Promise<boolean> {
  const { count } = await prisma.whatsAppOptOut.createMany({
    data: [{ phone: phone.replace(/\D/g, ""), source }],
    skipDuplicates: true,
  });
  return count > 0;
}

/**
 * Records a reply against the last campaign message this customer received.
 * Returns true when the message was an opt-out, which is fully handled here
 * and must not reach the chatbot.
 */
export async function handleCampaignReply(
  from: string,
  message: string | null,
  senderPhoneNumberId?: string,
): Promise<boolean> {
  const last = await prisma.campaignCustomer.findFirst({
    where: { phone: from, sentAt: { gte: new Date(Date.now() - CAMPAIGN_REPLY_MS) } },
    orderBy: { sentAt: "desc" },
    select: { id: true, repliedAt: true },
  });
  if (last && !last.repliedAt) {
    await prisma.campaignCustomer.update({ where: { id: last.id }, data: { repliedAt: new Date() } });
  }

  if (!message || !isOptOutReply(message)) return false;
  // Only confirmed once, also when Meta delivers the same webhook twice.
  if (await addOptOut(from, "customer")) {
    const isAr = /[\u0600-\u06ff]/.test(message);
    await sendWhatsAppText(
      from,
      isAr
        ? "تم إيقاف الرسائل التسويقية. لن نرسل لك عروضاً بعد الآن، ويمكنك مراسلتنا هنا في أي وقت."
        : "You will no longer receive promotions from us. You can still message us here anytime.",
      senderPhoneNumberId,
    );
  }
  return true;
}
