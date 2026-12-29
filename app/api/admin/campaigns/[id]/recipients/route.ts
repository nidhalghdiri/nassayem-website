import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { marketingRoute } from "@/lib/marketing/api";
import { CampaignError, editDraft } from "@/lib/marketing/campaigns";
import { guessColumns, normalizePhone, readCustomerFile } from "@/lib/marketing/importFile";

export const maxDuration = 60;

type Context = { params: Promise<{ id: string }> };

/**
 * Reads a customer file. Without `phoneColumn` it only reports the columns, so
 * the user can confirm them; with it, the customers are added to the draft.
 */
export async function POST(req: NextRequest, { params }: Context) {
  const { id } = await params;
  return marketingRoute(async () => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new CampaignError("FILE_TYPE");
    const { columns, rows } = await readCustomerFile(file);

    const phoneColumn = form.get("phoneColumn");
    if (phoneColumn === null) {
      return { columns, guess: guessColumns(columns), sample: rows.slice(0, 3), total: rows.length };
    }
    if (!columns.includes(String(phoneColumn))) throw new CampaignError("PHONE_COLUMN");
    const nameColumn = String(form.get("nameColumn") ?? "");

    const invalid: string[] = [];
    let duplicates = 0;
    const byPhone = new Map<string, Record<string, string>>();
    for (const row of rows) {
      const raw = row[String(phoneColumn)];
      const phone = normalizePhone(raw);
      if (!phone) invalid.push(raw);
      else if (byPhone.has(phone)) duplicates++;
      else byPhone.set(phone, row);
    }

    const optOuts = await prisma.whatsAppOptOut.findMany({ select: { phone: true } });
    let optedOut = 0;
    for (const { phone } of optOuts) if (byPhone.delete(phone)) optedOut++;

    const imported = await editDraft(id, async (tx) => {
      const existing = await tx.campaignCustomer.findMany({
        where: { campaignId: id },
        select: { phone: true },
      });
      for (const { phone } of existing) if (byPhone.delete(phone)) duplicates++;
      const now = Date.now();
      const { count } = await tx.campaignCustomer.createMany({
        data: [...byPhone].map(([phone, data], i) => ({
          campaignId: id,
          phone,
          name: (data[nameColumn] ?? "").slice(0, 200),
          data,
          createdAt: new Date(now + i), // keeps the order of the file
        })),
      });
      return count;
    });
    return { imported, duplicates, optedOut, invalid: invalid.length, invalidSample: invalid.slice(0, 5) };
  });
}

/** Removes all customers from a draft. */
export async function DELETE(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  return marketingRoute(async () => {
    await editDraft(id, (tx) => tx.campaignCustomer.deleteMany({ where: { campaignId: id } }));
    return { ok: true };
  });
}
