import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { marketingRoute } from "@/lib/marketing/api";
import { CampaignError, editDraft } from "@/lib/marketing/campaigns";
import { listTemplates } from "@/lib/marketing/metaTemplates";
import {
  bodyText,
  campaignTemplateProblem,
  campaignVariableSchema,
  countBodyVariables,
} from "@/lib/marketing/template";

type Context = { params: Promise<{ id: string }> };

const schema = z.object({
  templateName: z.string().min(1),
  templateLanguage: z.string().min(1),
  variables: z.array(campaignVariableSchema).max(20),
});

/** Saves a draft's template and where its variables come from. */
export async function PATCH(req: NextRequest, { params }: Context) {
  const { id } = await params;
  return marketingRoute(async () => {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new CampaignError("VARIABLES");
    const { templateName, templateLanguage, variables } = parsed.data;

    // Read from Meta, not from the browser: the copy is what gets approved.
    const template = (await listTemplates()).find(
      (t) => t.name === templateName && t.language === templateLanguage,
    );
    if (!template || campaignTemplateProblem(template)) {
      throw new CampaignError("TEMPLATE_UNAVAILABLE");
    }
    if (variables.length !== countBodyVariables(bodyText(template.components))) {
      throw new CampaignError("VARIABLES");
    }

    await editDraft(id, (tx, campaign) =>
      tx.campaign.update({
        where: { id },
        data: {
          templateName,
          templateLanguage,
          template: template.components as unknown as Prisma.InputJsonValue,
          variables: variables as Prisma.InputJsonValue,
          // Another template needs its own image.
          ...(campaign.templateName !== templateName ? { headerImageUrl: null } : {}),
        },
      }),
    );
    return { ok: true };
  });
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  return marketingRoute(async () => {
    await editDraft(id, (tx) => tx.campaign.delete({ where: { id } }));
    return { ok: true };
  });
}
