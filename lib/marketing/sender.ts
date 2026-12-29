// Sends campaigns in the background: started by "Run", continued every minute
// by /api/cron/campaigns, so closing the browser does not stop it.

import type { Campaign } from "@prisma/client";
import prisma from "@/lib/prisma";
import { sendTemplateMessage, type TemplateSendResult } from "@/lib/whatsapp";
import { campaignTemplate, campaignVariables, CampaignError, type ReadyTemplate } from "./campaigns";
import { hasImageHeader, resolveVariables } from "./template";

const BATCH_SIZE = 10;
const STALE_CLAIM_MS = 10 * 60 * 1000;

/** Meta is throttling us: leave the message pending and continue later. */
const THROTTLED = [4, 80007, 130429];
/**
 * Every message would fail the same way (token, payment, template, account):
 * pause instead of failing the whole list.
 */
const FATAL = [10, 190, 200, 131005, 131031, 131042, 131048, 132000, 132001, 132005, 132007, 132012, 132015, 132016, 133010, 368];

export function metaErrorCode(error: unknown): number | null {
  const code = (error as { error?: { code?: unknown } })?.error?.code;
  return typeof code === "number" ? code : null;
}

function metaErrorText(error: unknown): string {
  const e = (error as { error?: { message?: string; error_data?: { details?: string } } })?.error;
  return e?.error_data?.details || e?.message || (typeof error === "string" ? error : JSON.stringify(error));
}

export function sendToCustomer(
  template: ReadyTemplate,
  headerImageUrl: string | null,
  to: string,
  values: string[],
): Promise<TemplateSendResult> {
  const components: object[] = [];
  if (hasImageHeader(template.components)) {
    components.push({
      type: "header",
      parameters: [{ type: "image", image: { link: headerImageUrl } }],
    });
  }
  if (values.length) {
    components.push({ type: "body", parameters: values.map((text) => ({ type: "text", text })) });
  }
  return sendTemplateMessage({
    to,
    templateName: template.name,
    languageCode: template.language,
    components,
    bodyParams: values,
  });
}

type Claimed = { id: string; phone: string; name: string; data: unknown };

/** Takes the next pending customers; parallel workers never get the same row. */
function claimBatch(campaignId: string): Promise<Claimed[]> {
  return prisma.$queryRaw<Claimed[]>`
    UPDATE "CampaignCustomer"
    SET "sendStatus" = 'SENDING', "claimedAt" = NOW() AT TIME ZONE 'UTC'
    WHERE "id" IN (
      SELECT "id" FROM "CampaignCustomer"
      WHERE "campaignId" = ${campaignId} AND "sendStatus" = 'PENDING'
      ORDER BY "createdAt", "id"
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "phone", "name", "data"`;
}

type Outcome = { kind: "done" | "throttled" } | { kind: "fatal"; reason: string };

async function deliver(
  campaign: Campaign,
  template: ReadyTemplate,
  customer: Claimed,
  optedOut: boolean,
): Promise<Outcome> {
  const update = (data: object) =>
    prisma.campaignCustomer.update({ where: { id: customer.id }, data });

  if (optedOut) {
    await update({ sendStatus: "SKIPPED", sendError: "OPTED_OUT" });
    return { kind: "done" };
  }

  const values = resolveVariables(campaignVariables(campaign), customer);
  const result = await sendToCustomer(template, campaign.headerImageUrl, customer.phone, values);
  if (result.ok) {
    await update({
      sendStatus: "SENT",
      sendError: null,
      sentAt: new Date(),
      waMessageId: result.waMessageId ?? null,
      status: "SENT_WAITING",
    });
    return { kind: "done" };
  }

  const code = metaErrorCode(result.error);
  const reason = metaErrorText(result.error);
  if (code !== null && THROTTLED.includes(code)) {
    await update({ sendStatus: "PENDING" });
    return { kind: "throttled" };
  }
  if (result.notConfigured || (code !== null && FATAL.includes(code))) {
    await update({ sendStatus: "PENDING" });
    return { kind: "fatal", reason };
  }
  await update({ sendStatus: "FAILED", sendError: reason });
  return { kind: "done" };
}

/** Sends until the list is finished, the campaign stops, or `budgetMs` is used up. */
export async function sendCampaign(id: string, budgetMs: number): Promise<void> {
  const deadline = Date.now() + budgetMs;

  // A worker died between claiming and saving. The message may have gone out,
  // so it is never resent automatically.
  await prisma.campaignCustomer.updateMany({
    where: {
      campaignId: id,
      sendStatus: "SENDING",
      claimedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) },
    },
    data: { sendStatus: "FAILED", sendError: "INTERRUPTED" },
  });

  while (Date.now() < deadline) {
    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (campaign?.status !== "RUNNING") return;
    const template = campaignTemplate(campaign);
    if (!template) throw new CampaignError("NO_TEMPLATE");

    const batch = await claimBatch(id);
    if (batch.length === 0) {
      const inFlight = await prisma.campaignCustomer.count({
        where: { campaignId: id, sendStatus: { in: ["PENDING", "SENDING"] } },
      });
      if (inFlight === 0) {
        await prisma.campaign.updateMany({
          where: { id, status: "RUNNING" },
          data: { status: "COMPLETED", completedAt: new Date() },
        });
      }
      return;
    }

    const optOuts = await prisma.whatsAppOptOut.findMany({
      where: { phone: { in: batch.map((c) => c.phone) } },
      select: { phone: true },
    });
    const blocked = new Set(optOuts.map((o) => o.phone));
    const outcomes = await Promise.all(
      batch.map((c) => deliver(campaign, template, c, blocked.has(c.phone))),
    );

    const fatal = outcomes.find((o) => o.kind === "fatal");
    if (fatal) {
      await prisma.campaign.updateMany({
        where: { id, status: "RUNNING" },
        data: { status: "PAUSED", pauseReason: fatal.reason },
      });
      return;
    }
    if (outcomes.some((o) => o.kind === "throttled")) return;
  }
}
