// Campaign rules: who may do what, in which state, and what must be ready
// before a campaign can be submitted. Server only.

import type { Campaign, CampaignStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@/lib/prisma";
import {
  bodyText,
  campaignVariableSchema,
  countBodyVariables,
  hasImageHeader,
  resolveVariables,
  type CampaignVariable,
  type TemplateComponent,
} from "./template";
import { canApproveCampaigns, canPrepareCampaigns } from "./permissions";

export type CampaignAction =
  | "submit"
  | "approve"
  | "reject"
  | "withdraw"
  | "run"
  | "pause"
  | "retry";

type Rule = {
  from: CampaignStatus[];
  to: CampaignStatus;
  allowed: (role: string) => boolean;
};

const RULES: Record<CampaignAction, Rule> = {
  submit: { from: ["DRAFT"], to: "PENDING_APPROVAL", allowed: canPrepareCampaigns },
  approve: { from: ["PENDING_APPROVAL"], to: "APPROVED", allowed: canApproveCampaigns },
  reject: { from: ["PENDING_APPROVAL"], to: "DRAFT", allowed: canApproveCampaigns },
  // Any change after submitting needs a new approval, so it goes back to draft.
  withdraw: { from: ["PENDING_APPROVAL", "APPROVED"], to: "DRAFT", allowed: canPrepareCampaigns },
  run: { from: ["APPROVED", "PAUSED"], to: "RUNNING", allowed: canPrepareCampaigns },
  pause: { from: ["RUNNING"], to: "PAUSED", allowed: canPrepareCampaigns },
  retry: { from: ["COMPLETED", "PAUSED"], to: "RUNNING", allowed: canPrepareCampaigns },
};

export function isCampaignAction(value: unknown): value is CampaignAction {
  return typeof value === "string" && Object.hasOwn(RULES, value);
}

export function availableActions(status: CampaignStatus, role: string): CampaignAction[] {
  return (Object.keys(RULES) as CampaignAction[]).filter(
    (a) => RULES[a].from.includes(status) && RULES[a].allowed(role),
  );
}

export class CampaignError extends Error {
  constructor(
    public code: string,
    public httpStatus = 400,
    public count?: number,
  ) {
    super(code);
  }
}

export type ReadyTemplate = {
  name: string;
  language: string;
  components: TemplateComponent[];
};

export function campaignTemplate(c: Campaign): ReadyTemplate | null {
  if (!c.templateName || !c.templateLanguage || !c.template) return null;
  return {
    name: c.templateName,
    language: c.templateLanguage,
    components: c.template as unknown as TemplateComponent[],
  };
}

export function campaignVariables(c: Pick<Campaign, "variables">): CampaignVariable[] {
  return z.array(campaignVariableSchema).catch([]).parse(c.variables);
}

/** Throws the first thing that stops this campaign from being sent. */
export async function assertReady(campaign: Campaign): Promise<void> {
  const template = campaignTemplate(campaign);
  if (!template) throw new CampaignError("NO_TEMPLATE");
  if (hasImageHeader(template.components) && !campaign.headerImageUrl) {
    throw new CampaignError("NO_IMAGE");
  }
  const variables = campaignVariables(campaign);
  if (variables.length !== countBodyVariables(bodyText(template.components))) {
    throw new CampaignError("VARIABLES");
  }

  const recipients = await prisma.campaignCustomer.findMany({
    where: { campaignId: campaign.id },
    select: { name: true, data: true },
  });
  if (recipients.length === 0) throw new CampaignError("NO_RECIPIENTS");
  const missing = recipients.filter((r) => resolveVariables(variables, r).some((v) => !v)).length;
  if (missing > 0) throw new CampaignError("MISSING_VALUES", 400, missing);
}

export async function performAction(
  id: string,
  action: CampaignAction,
  user: { role: string; name: string | null; email: string },
  note?: string,
): Promise<void> {
  const rule = RULES[action];
  if (!rule.allowed(user.role)) throw new CampaignError("FORBIDDEN", 403);

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) throw new CampaignError("NOT_FOUND", 404);
  if (!rule.from.includes(campaign.status)) throw new CampaignError("WRONG_STATUS", 409);
  if (["submit", "approve", "run", "retry"].includes(action)) await assertReady(campaign);

  const now = new Date();
  const data: Prisma.CampaignUpdateManyMutationInput = { status: rule.to };
  if (action === "submit") Object.assign(data, { submittedAt: now, rejectionNote: null });
  if (action === "approve") Object.assign(data, { approvedAt: now, approvedBy: user.name ?? user.email });
  if (action === "reject") data.rejectionNote = note?.trim().slice(0, 1000) || null;
  if (rule.to === "DRAFT") Object.assign(data, { approvedAt: null, approvedBy: null });
  if (rule.to === "RUNNING") {
    Object.assign(data, {
      startedAt: campaign.startedAt ?? now,
      completedAt: null,
      pauseReason: null,
    });
  }

  await prisma.$transaction(async (tx) => {
    // Conditional on the status, so two people clicking at once cannot both win.
    // updatedAt too: what is approved is exactly what was checked above.
    const { count } = await tx.campaign.updateMany({
      where: { id, status: campaign.status, updatedAt: campaign.updatedAt },
      data,
    });
    if (count === 0) throw new CampaignError("WRONG_STATUS", 409);
    if (action === "retry") {
      await tx.campaignCustomer.updateMany({
        where: { campaignId: id, sendStatus: "FAILED" },
        data: { sendStatus: "PENDING", sendError: null, waMessageId: null },
      });
    }
  });
}

/**
 * Runs a change to a draft's content. Holds the campaign row, so it cannot be
 * submitted or approved while its template or recipients are changing.
 */
export async function editDraft<T>(
  id: string,
  edit: (tx: Prisma.TransactionClient, campaign: Campaign) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const { count } = await tx.campaign.updateMany({
        where: { id, status: "DRAFT" },
        data: { updatedAt: new Date() },
      });
      if (count === 0) throw new CampaignError("NOT_DRAFT", 409);
      return edit(tx, await tx.campaign.findUniqueOrThrow({ where: { id } }));
    },
    { timeout: 30_000 },
  );
}
