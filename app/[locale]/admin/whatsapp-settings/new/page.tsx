import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import TemplateForm from "@/components/admin/marketing/TemplateForm";
import { listTemplates } from "@/lib/marketing/metaTemplates";
import { canPrepareCampaigns } from "@/lib/marketing/permissions";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ copy?: string }>;
};

export default async function NewTemplatePage({ params, searchParams }: PageProps) {
  const [{ locale }, { copy }] = await Promise.all([params, searchParams]);
  const isEn = locale === "en";
  const user = await getCurrentAdminUser();
  if (!user || !canPrepareCampaigns(user.role)) redirect(`/${locale}/admin`);

  const source = copy
    ? ((await listTemplates().catch(() => [])).find((t) => t.id === copy) ?? null)
    : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/${locale}/admin/whatsapp-settings`} className="text-sm font-medium text-nassayem hover:underline">
          {isEn ? "← WhatsApp Settings" : "→ إعدادات واتساب"}
        </Link>
        <h1 className="mt-1 text-2xl md:text-3xl font-bold text-gray-900">{isEn ? "New template" : "قالب جديد"}</h1>
      </div>
      <TemplateForm copy={source} locale={locale} />
    </div>
  );
}
