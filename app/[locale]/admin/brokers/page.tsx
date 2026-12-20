import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { hasManagerAccess } from "@/lib/tasks/constants";
import BrokerActions from "@/components/admin/BrokerActions";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
};

const SYNC_BADGE = {
  SYNCED: { cls: "bg-green-100 text-green-700", en: "In NetSuite", ar: "في NetSuite" },
  PENDING: { cls: "bg-amber-100 text-amber-700", en: "Sync pending", ar: "بانتظار المزامنة" },
  FAILED: { cls: "bg-red-100 text-red-700", en: "Sync failed", ar: "فشلت المزامنة" },
} as const;

export default async function BrokersAdminPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  const { q } = await searchParams;
  const isEn = locale === "en";

  const admin = await getCurrentAdminUser();
  // Names and phone numbers: managers only (mirrors the sidebar).
  if (!admin || !hasManagerAccess(admin.role)) redirect(`/${locale}/admin`);

  const query = q?.trim() ?? "";
  const where = query
    ? {
        OR: [
          { name: { contains: query, mode: "insensitive" as const } },
          { phone: { contains: query.replace(/\D/g, "") || query } },
        ],
      }
    : {};

  const [rows, total] = await Promise.all([
    prisma.broker.findMany({ where, orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.broker.count(),
  ]);

  const fmt = (d: Date) =>
    new Intl.DateTimeFormat(isEn ? "en-GB" : "ar-OM", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Muscat",
    }).format(d);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-gray-900">{isEn ? "Brokers" : "الوسطاء"}</h1>
        <p className="text-gray-500 mt-1 text-sm">
          {isEn
            ? `Brokers who registered through the QR code (/new-broker). ${total} in total.`
            : `الوسطاء المسجلون عبر رمز QR (/new-broker). العدد الكلي: ${total}.`}
        </p>
      </div>

      <form className="flex gap-2">
        <input
          name="q"
          defaultValue={query}
          placeholder={isEn ? "Search name or phone" : "ابحث بالاسم أو الرقم"}
          className="w-full max-w-sm rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:border-nassayem focus:outline-none"
        />
        <button className="rounded-xl bg-nassayem px-4 py-2 text-sm font-semibold text-white">
          {isEn ? "Search" : "بحث"}
        </button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-gray-500">
            <tr>
              <th className="px-4 py-3 text-start font-semibold">{isEn ? "Name" : "الاسم"}</th>
              <th className="px-4 py-3 text-start font-semibold">{isEn ? "Phone" : "الهاتف"}</th>
              <th className="px-4 py-3 text-start font-semibold">{isEn ? "Language" : "اللغة"}</th>
              <th className="px-4 py-3 text-start font-semibold">{isEn ? "Registered" : "تاريخ التسجيل"}</th>
              <th className="px-4 py-3 text-start font-semibold">NetSuite</th>
              <th className="px-4 py-3 text-start font-semibold">{isEn ? "Actions" : "إجراءات"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-400">
                  {isEn ? "No brokers yet." : "لا يوجد وسطاء بعد."}
                </td>
              </tr>
            ) : (
              rows.map((b) => (
                <tr key={b.id} className={b.active ? "" : "bg-gray-50 text-gray-400"}>
                  <td className="px-4 py-3 font-medium">
                    <span className={b.active ? "text-gray-900" : "text-gray-400 line-through"}>{b.name}</span>
                    {!b.active && (
                      <span className="ms-2 rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-600">
                        {isEn ? "Inactive" : "غير نشط"}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <a href={`https://wa.me/${b.phone}`} target="_blank" rel="noopener noreferrer" dir="ltr" className="text-nassayem underline underline-offset-4">
                      +{b.phone}
                    </a>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{b.language === "en" ? "English" : "العربية"}</td>
                  <td className="px-4 py-3 text-gray-600">{fmt(b.createdAt)}</td>
                  <td className="px-4 py-3">
                    {(() => {
                      const s = SYNC_BADGE[b.nsSyncStatus];
                      return (
                        <span
                          title={b.nsSyncStatus === "FAILED" ? b.nsSyncError ?? undefined : b.netsuiteId ? `ID ${b.netsuiteId}` : undefined}
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}
                        >
                          {isEn ? s.en : s.ar}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="px-4 py-3">
                    <BrokerActions
                      id={b.id}
                      name={b.name}
                      isEn={isEn}
                      active={b.active}
                      canSync={b.nsSyncStatus !== "SYNCED"}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
