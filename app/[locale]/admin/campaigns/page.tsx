import Link from "next/link";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import NewCampaignForm from "@/components/admin/marketing/NewCampaignForm";
import { CAMPAIGN_STATUS, CAMPAIGN_TYPE } from "@/components/admin/marketing/ui";
import { canPrepareCampaigns } from "@/lib/marketing/permissions";
import { loadCampaignStats } from "@/lib/marketing/stats";

export default async function CampaignsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const isEn = locale === "en";
  const user = await getCurrentAdminUser();
  if (!user || !canPrepareCampaigns(user.role)) redirect(`/${locale}/admin`);

  const [campaigns, stats] = await Promise.all([
    prisma.campaign.findMany({ orderBy: { createdAt: "desc" } }),
    loadCampaignStats(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{isEn ? "Customer Campaigns" : "حملات العملاء"}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {isEn ? "Send an approved WhatsApp template to a list of customers and follow the results." : "أرسل قالب واتساب معتمداً إلى قائمة عملاء وتابع النتائج."}
          </p>
        </div>
        <NewCampaignForm locale={locale} />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500">
            <tr>
              {(isEn
                ? ["Campaign", "Status", "Customers", "Sent", "Delivered", "Read", "Replied", "Failed"]
                : ["الحملة", "الحالة", "العملاء", "أُرسلت", "وصلت", "قُرئت", "ردّوا", "فشلت"]
              ).map((h) => <th key={h} className="px-4 py-3 text-start font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {campaigns.length === 0 && (
              <tr><td colSpan={8} className="p-8 text-center text-gray-400">{isEn ? "No campaigns yet." : "لا توجد حملات بعد."}</td></tr>
            )}
            {campaigns.map((c) => {
              const s = stats(c.id);
              const status = CAMPAIGN_STATUS[c.status];
              return (
                <tr key={c.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <Link href={`/${locale}/admin/campaigns/${c.id}`} className="font-semibold text-nassayem hover:underline">{c.name}</Link>
                    <p className="text-xs text-gray-400">{isEn ? CAMPAIGN_TYPE[c.type].en : CAMPAIGN_TYPE[c.type].ar}{c.createdBy ? ` · ${c.createdBy}` : ""}</p>
                  </td>
                  <td className="px-4 py-3"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${status.cls}`}>{isEn ? status.en : status.ar}</span></td>
                  {[s.total, s.sent, s.delivered, s.read, s.replied, s.failed].map((n, i) => <td key={i} className="px-4 py-3 text-gray-700">{n}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
