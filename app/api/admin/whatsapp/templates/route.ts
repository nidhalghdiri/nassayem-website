import { NextRequest } from "next/server";
import { marketingRoute, readImage } from "@/lib/marketing/api";
import { CampaignError } from "@/lib/marketing/campaigns";
import { createTemplate } from "@/lib/marketing/metaTemplates";
import { templateDraftSchema } from "@/lib/marketing/template";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Submits a new marketing template to Meta. Form fields: draft (JSON), image. */
export async function POST(req: NextRequest) {
  return marketingRoute(async () => {
    const form = await req.formData();
    let json: unknown;
    try {
      json = JSON.parse(String(form.get("draft")));
    } catch {
      throw new CampaignError("INVALID");
    }
    const parsed = templateDraftSchema.safeParse(json);
    if (!parsed.success) {
      // Our own rules use upper-case codes; anything else is a missing field.
      const code = parsed.error.issues.find((i) => /^[A-Z_]+$/.test(i.message))?.message;
      throw new CampaignError(code ?? "INVALID");
    }
    const image = parsed.data.headerType === "IMAGE" ? readImage(form.get("image")) : null;
    return createTemplate(parsed.data, image);
  });
}
