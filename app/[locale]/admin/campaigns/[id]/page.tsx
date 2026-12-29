import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { CampaignSendStatus, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import CampaignActions from "@/components/admin/marketing/CampaignActions";
import CampaignMessage from "@/components/admin/marketing/CampaignMessage";
import MessagePreview from "@/components/admin/marketing/MessagePreview";
import RecipientsImport from "@/components/admin/marketing/RecipientsImport";
import {
  CAMPAIGN_STATUS,
  CAMPAIGN_TYPE,
  cardCls,
  inputCls,
  secondaryBtn,
  SEND_STATUS,
} from "@/components/admin/marketing/ui";
import { canViewChatbot } from "@/lib/chatbot/permissions";
import { availableActions, campaignTemplate, campaignVariables } from "@/lib/marketing/campaigns";
import { listTemplates, MetaApiError } from "@/lib/marketing/metaTemplates";
import { canPrepareCampaigns } from "@/lib/marketing/permissions";
import { loadCampaignStats } from "@/lib/marketing/stats";
import { campaignTemplateProblem, resolveVariables } from "@/lib/marketing/template";

const PAGE_SIZE = 50;

type PageProps = {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
};

export default async function CampaignPage({ params, searchParams }: PageProps) {
  const [{ locale, id }, sp] = await Promise.all([params, searchParams]);
  const isEn = locale === "en";
  const user = await getCurrentAdminUser();
  if (!user || !canPrepareCampaigns(user.role)) redirect(`/${locale}/admin`);

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) notFound();
  const isDraft = campaign.status === "DRAFT";
  const isSurvey = campaign.type === "SURVEY";

  const statusFilter = Object.hasOwn(SEND_STATUS, sp.status ?? "") ? (sp.status as CampaignSendStatus) : null;
  const repliedOnly = sp.status === "REPLIED";
  const q = sp.q?.trim() ?? "";
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const where: Prisma.CampaignCustomerWhereInput = {
    campaignId: id,
    ...(statusFilter ? { sendStatus: statusFilter } : {}),
    AND: [
      repliedOnly ? { OR: [{ repliedAt: { not: null } }, { status: { in: ["IN_PROGRESS", "DONE"] } }] } : {},
      q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q.replace(/^\+/, "") } },
              { building: { contains: q, mode: "insensitive" } },
              { summary: { contains: q, mode: "insensitive" } },
              { subjects: { has: q.toUpperCase() } },
            ],
          }
        : {},
    ],
  };

  const [stats, rows, matching, first, templates] = await Promise.all([
    loadCampaignStats(id).then((get) => get(id)),
    prisma.campaignCustomer.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.campaignCustomer.count({ where }),
    prisma.campaignCustomer.findFirst({
      where: { campaignId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { name: true, data: true },
    }),
    isDraft
      ? listTemplates().catch((err) => {
          if (err instanceof MetaApiError) return err;
          throw err;
        })
      : [],
  ]);

  const chats = canViewChatbot(user.role)
    ? await prisma.chatbotConversation.findMany({
        where: { channel: "WHATSAPP", externalId: { in: rows.map((r) => r.phone.replace(/\D/g, "")) } },
        select: { id: true, externalId: true },
      })
    : [];
  const chatByPhone = new Map(chats.map((c) => [c.externalId, c.id]));

  const template = campaignTemplate(campaign);
  const variables = campaignVariables(campaign);
  const usable = templates instanceof MetaApiError ? [] : templates.filter((t) => !campaignTemplateProblem(t));
  const status = CAMPAIGN_STATUS[campaign.status];
  const pending = stats.byStatus.PENDING ?? 0;
  const actions = availableActions(campaign.status, user.role).filter(
    // Khareef 2026 was sent before templates were stored, so it cannot be resent.
    (a) => a !== "retry" || (stats.failed > 0 && template),
  );

  const href = (patch: { status?: string; page?: number }) => {
    const p = new URLSearchParams();
    const nextStatus = patch.status ?? sp.status ?? "";
    if (nextStatus) p.set("status", nextStatus);
    if (q) p.set("q", q);
    if (patch.page && patch.page > 1) p.set("page", String(patch.page));
    return `/${locale}/admin/campaigns/${id}${p.size ? `?${p}` : ""}`;
  };
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat(isEn ? "en-GB" : "ar-OM", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Muscat" }).format(d);
  const sendErrors: Record<string, string> = {
    OPTED_OUT: isEn ? "Asked to stop marketing messages" : "طلب إيقاف الرسائل التسويقية",
    INTERRUPTED: isEn ? "Interrupted while sending; it may have been received" : "انقطع الإرسال؛ قد تكون الرسالة وصلت",
  };
  /** Meta's raw error JSON (older rows) shortened to its message. */
  const sendError = (e: string) => sendErrors[e] ?? e.match(/"details":"([^"]+)"/)?.[1] ?? e;

  const cards = [
    { label: isEn ? "Customers" : "العملاء", n: stats.total, filter: "" },
    { label: isEn ? "Sent" : "أُرسلت", n: stats.sent },
    { label: isEn ? "Delivered" : "وصلت", n: stats.delivered },
    { label: isEn ? "Read" : "قُرئت", n: stats.read },
    { label: isEn ? "Replied" : "ردّوا", n: stats.replied },
    { label: isEn ? "Failed" : "فشلت", n: stats.failed },
  ];
  const pages = Math.ceil(matching / PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={`/${locale}/admin/campaigns`} className="text-sm font-medium text-nassayem hover:underline">
            {isEn ? "← Customer Campaigns" : "→ حملات العملاء"}
          </Link>
          <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl md:text-3xl font-bold text-gray-900">
            {campaign.name}
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${status.cls}`}>{isEn ? status.en : status.ar}</span>
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {isEn ? CAMPAIGN_TYPE[campaign.type].en : CAMPAIGN_TYPE[campaign.type].ar}
            {campaign.createdBy && ` · ${isEn ? "Created by" : "أنشأها"} ${campaign.createdBy}`}
            {campaign.approvedBy && ` · ${isEn ? "Approved by" : "وافق عليها"} ${campaign.approvedBy}`}
          </p>
        </div>
        <CampaignActions
          id={id}
          locale={locale}
          actions={actions}
          canDelete={isDraft}
          canTest={Boolean(template) && stats.total > 0 && campaign.status !== "COMPLETED"}
          running={campaign.status === "RUNNING"}
          pending={pending}
          failed={stats.failed}
        />
      </div>

      {isDraft && campaign.rejectionNote && (
        <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-800">
          {isEn ? "Changes requested: " : "المطلوب تعديله: "}{campaign.rejectionNote}
        </p>
      )}
      {campaign.status === "PAUSED" && campaign.pauseReason && (
        <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          {isEn ? "Sending stopped because Meta refused the messages: " : "توقف الإرسال لأن Meta رفضت الرسائل: "}
          <span dir="ltr">{campaign.pauseReason}</span>
        </p>
      )}

      {isDraft && (
        <>
          <RecipientsImport id={id} count={stats.total} isEn={isEn} />
          {templates instanceof MetaApiError ? (
            <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
              {isEn ? "Templates could not be loaded from Meta: " : "تعذّر تحميل القوالب من Meta: "}{templates.message}
            </p>
          ) : (
            <CampaignMessage
              // Start again from what was saved, e.g. after another tab changed it.
              key={`${campaign.templateName}:${campaign.templateLanguage}`}
              id={id}
              isEn={isEn}
              templates={usable}
              saved={{
                templateId: usable.find((t) => t.name === campaign.templateName && t.language === campaign.templateLanguage)?.id ?? "",
                variables,
                headerImageUrl: campaign.headerImageUrl,
              }}
              columns={Object.keys((first?.data as object | null) ?? {})}
              sample={first}
            />
          )}
        </>
      )}

      {!isDraft && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {cards.map((c) => (
            <div key={c.label} className="rounded-2xl border border-gray-100 bg-white p-4">
              <p className="text-xs text-gray-500">{c.label}</p>
              <p className="mt-1 text-2xl font-extrabold text-gray-900">{c.n}</p>
              {c.filter === undefined && stats.total > 0 && (
                <p className="text-xs text-gray-400">{Math.round((c.n / stats.total) * 100)}%</p>
              )}
            </div>
          ))}
        </div>
      )}

      {!isDraft && template && (
        <div className={cardCls}>
          <p className="mb-3 text-sm font-bold text-gray-900">
            {isEn ? "Message" : "الرسالة"} <span dir="ltr" className="font-normal text-gray-400">{template.name}</span>
          </p>
          <MessagePreview
            components={template.components}
            values={first ? resolveVariables(variables, first) : []}
            imageUrl={campaign.headerImageUrl}
            isEn={isEn}
          />
        </div>
      )}

      {stats.total > 0 && (
        <div className="space-y-3">
          <form className="flex flex-wrap items-center gap-2">
            <select name="status" defaultValue={sp.status ?? ""} aria-label={isEn ? "Status" : "الحالة"} className={`${inputCls} !w-auto`}>
              <option value="">{isEn ? "All customers" : "كل العملاء"}</option>
              {(Object.keys(SEND_STATUS) as CampaignSendStatus[]).map((s) => (
                <option key={s} value={s}>{`${isEn ? SEND_STATUS[s].en : SEND_STATUS[s].ar} (${stats.byStatus[s] ?? 0})`}</option>
              ))}
              <option value="REPLIED">{`${isEn ? "Replied" : "ردّوا"} (${stats.replied})`}</option>
            </select>
            <input name="q" defaultValue={q} placeholder={isEn ? isSurvey ? "Search name, phone, building, feedback…" : "Search name or phone…" : "بحث بالاسم أو الهاتف…"} className={`${inputCls} !w-64`} />
            <button className={secondaryBtn}>{isEn ? "Search" : "بحث"}</button>
          </form>
          <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
                <tr>
                  <th className="px-4 py-3 text-start">{isEn ? "Customer" : "العميل"}</th>
                  <th className="px-4 py-3 text-start">{isEn ? "Status" : "الحالة"}</th>
                  {isSurvey && <th className="px-4 py-3 text-start">{isEn ? "Feedback" : "الملاحظات"}</th>}
                  <th className="px-4 py-3 text-start">{isEn ? "Reply" : "الرد"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.length === 0 && (
                  <tr><td colSpan={4} className="p-8 text-center text-gray-400">{isEn ? "No customers match." : "لا يوجد عملاء مطابقون."}</td></tr>
                )}
                {rows.map((r) => {
                  const s = SEND_STATUS[r.sendStatus];
                  const chat = chatByPhone.get(r.phone.replace(/\D/g, ""));
                  const replied = r.repliedAt || r.status === "IN_PROGRESS" || r.status === "DONE";
                  return (
                    <tr key={r.id} className="align-top">
                      <td className="px-4 py-3">
                        <p className="font-medium text-gray-900">{r.name || "—"}</p>
                        <p dir="ltr" className="text-start text-xs text-gray-500">{r.phone}</p>
                        {(r.building || r.unitNumber) && <p className="text-xs text-gray-400">{[r.building, r.unitNumber].filter(Boolean).join(" · ")}</p>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{isEn ? s.en : s.ar}</span>
                        {r.sentAt && <p className="mt-1 text-xs text-gray-400">{fmt(r.sentAt)}</p>}
                        {r.sendError && <p className="mt-1 max-w-xs text-xs text-red-600">{sendError(r.sendError)}</p>}
                      </td>
                      {isSurvey && (
                        <td className="max-w-md px-4 py-3">
                          {r.summary ? (
                            <>
                              <p dir="auto" className="whitespace-pre-wrap text-gray-800">{r.summary}</p>
                              <p className="mt-1 text-xs text-gray-400">{[r.feedbackType, ...r.subjects].filter(Boolean).join(" · ")}</p>
                            </>
                          ) : <span className="text-gray-300">—</span>}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3">
                        {replied ? (
                          <span className="text-xs font-semibold text-green-700">
                            {isEn ? "Replied" : "ردّ"}{r.repliedAt ? ` · ${fmt(r.repliedAt)}` : ""}
                          </span>
                        ) : <span className="text-gray-300">—</span>}
                        {chat && (
                          <Link href={`/${locale}/admin/chatbot/conversations/${chat}`} className="mt-1 block text-xs font-semibold text-nassayem hover:underline">
                            {isEn ? "View chat" : "عرض المحادثة"}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3 text-sm text-gray-500">
              {page > 1 && <Link href={href({ page: page - 1 })} className={secondaryBtn}>{isEn ? "Previous" : "السابق"}</Link>}
              <span>{isEn ? `Page ${page} of ${pages}` : `صفحة ${page} من ${pages}`}</span>
              {page < pages && <Link href={href({ page: page + 1 })} className={secondaryBtn}>{isEn ? "Next" : "التالي"}</Link>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
