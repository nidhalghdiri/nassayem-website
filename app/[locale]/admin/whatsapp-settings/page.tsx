import Link from "next/link";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import OptOutList from "@/components/admin/marketing/OptOutList";
import TemplateList from "@/components/admin/marketing/TemplateList";
import { primaryBtn } from "@/components/admin/marketing/ui";
import { listTemplates, MetaApiError } from "@/lib/marketing/metaTemplates";
import { canApproveCampaigns, canPrepareCampaigns } from "@/lib/marketing/permissions";

export default async function WhatsAppSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const isEn = locale === "en";
  const user = await getCurrentAdminUser();
  if (!user || !canPrepareCampaigns(user.role)) redirect(`/${locale}/admin`);

  const [templates, optOuts, optOutTotal] = await Promise.all([
    listTemplates().catch((err) => {
      if (err instanceof MetaApiError) return err;
      throw err;
    }),
    prisma.whatsAppOptOut.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.whatsAppOptOut.count(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{isEn ? "WhatsApp Settings" : "إعدادات واتساب"}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {isEn ? "Message templates and their approval status from Meta." : "قوالب الرسائل وحالة موافقة Meta عليها."}
          </p>
        </div>
        <Link href={`/${locale}/admin/whatsapp-settings/new`} className={primaryBtn}>
          {isEn ? "+ New template" : "+ قالب جديد"}
        </Link>
      </div>

      {templates instanceof MetaApiError ? (
        <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          {isEn ? "Templates could not be loaded from Meta: " : "تعذّر تحميل القوالب من Meta: "}
          {templates.message}
        </p>
      ) : (
        <TemplateList templates={templates} locale={locale} />
      )}

      <OptOutList
        optOuts={optOuts.map((o) => ({
          phone: o.phone,
          source: o.source,
          date: new Intl.DateTimeFormat(isEn ? "en-GB" : "ar-OM", { dateStyle: "medium", timeZone: "Asia/Muscat" }).format(o.createdAt),
        }))}
        total={optOutTotal}
        canRemove={canApproveCampaigns(user.role)}
        isEn={isEn}
      />
    </div>
  );
}
