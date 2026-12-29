"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { bodyText, type MetaTemplate } from "@/lib/marketing/template";
import MessagePreview from "./MessagePreview";
import { inputCls, secondaryBtn, TEMPLATE_STATUS } from "./ui";

type Filter = "MARKETING" | "SYSTEM" | "ALL";

export default function TemplateList({ templates, locale }: { templates: MetaTemplate[]; locale: string }) {
  const isEn = locale === "en";
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [filter, setFilter] = useState<Filter>("MARKETING");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const rows = templates.filter(
    (t) =>
      (filter === "ALL" || (filter === "MARKETING") === (t.category === "MARKETING")) &&
      (!q || t.name.includes(q) || bodyText(t.components).toLowerCase().includes(q)),
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className={`${inputCls} !w-auto`}>
          <option value="MARKETING">{isEn ? "Marketing templates" : "قوالب التسويق"}</option>
          <option value="SYSTEM">{isEn ? "System templates" : "قوالب النظام"}</option>
          <option value="ALL">{isEn ? "All templates" : "كل القوالب"}</option>
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isEn ? "Search name or text…" : "بحث بالاسم أو النص…"}
          className={`${inputCls} !w-64`}
        />
        <button
          type="button"
          disabled={refreshing}
          onClick={() => startRefresh(() => router.refresh())}
          className={secondaryBtn}
        >
          {refreshing ? "…" : isEn ? "Refresh status" : "تحديث الحالة"}
        </button>
      </div>
      {filter === "SYSTEM" && (
        <p className="text-xs text-gray-500">
          {isEn
            ? "Used by automatic notifications (tasks, laundry, purchase requests). View only."
            : "تستخدمها الإشعارات التلقائية (المهام، المغسلة، طلبات الشراء). للعرض فقط."}
        </p>
      )}

      <div className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-100 bg-white">
        {rows.length === 0 && (
          <p className="p-8 text-center text-sm text-gray-400">{isEn ? "No templates found." : "لا توجد قوالب."}</p>
        )}
        {rows.map((t) => {
          const status = TEMPLATE_STATUS[t.status] ?? { en: t.status, ar: t.status, cls: "bg-gray-100 text-gray-700" };
          const open = openId === t.id;
          return (
            <div key={t.id}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : t.id)}
                className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-4 text-start hover:bg-gray-50"
              >
                <span className="font-semibold text-gray-900" dir="ltr">{t.name}</span>
                <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">{t.language}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.cls}`}>
                  {isEn ? status.en : status.ar}
                </span>
                {t.quality && t.quality !== "GREEN" && (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700">
                    {isEn ? "Low quality" : "جودة منخفضة"}
                  </span>
                )}
                <span className="line-clamp-1 w-full text-sm text-gray-500" dir="auto">{bodyText(t.components)}</span>
              </button>
              {open && (
                <div className="space-y-3 px-4 pb-4">
                  {t.rejectedReason && (
                    <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
                      {isEn ? "Meta's reason: " : "سبب الرفض من Meta: "}
                      <span dir="ltr">{t.rejectedReason.replaceAll("_", " ").toLowerCase()}</span>
                    </p>
                  )}
                  <MessagePreview components={t.components} isEn={isEn} />
                  {t.category === "MARKETING" && (
                    <Link
                      href={`/${locale}/admin/whatsapp-settings/new?copy=${t.id}`}
                      className={`inline-block ${secondaryBtn}`}
                    >
                      {isEn ? "Copy as new template" : "نسخ كقالب جديد"}
                    </Link>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
