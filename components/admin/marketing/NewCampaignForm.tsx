"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { CampaignType } from "@prisma/client";
import { callApi, CAMPAIGN_TYPE, cardCls, inputCls, primaryBtn } from "./ui";

export default function NewCampaignForm({ locale }: { locale: string }) {
  const isEn = locale === "en";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<CampaignType>("PROMOTION");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={primaryBtn}>
        {isEn ? "+ New campaign" : "+ حملة جديدة"}
      </button>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await callApi<{ id: string }>("/api/admin/campaigns", { method: "POST", json: { name, type } }, isEn);
      router.push(`/${locale}/admin/campaigns/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={`${cardCls} w-full space-y-3`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <input autoFocus required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} aria-label={isEn ? "Campaign name" : "اسم الحملة"} placeholder={isEn ? "Campaign name" : "اسم الحملة"} className={inputCls} />
        <select aria-label={isEn ? "Campaign type" : "نوع الحملة"} value={type} onChange={(e) => setType(e.target.value as CampaignType)} className={inputCls}>
          {(Object.keys(CAMPAIGN_TYPE) as CampaignType[]).map((t) => (
            <option key={t} value={t}>{isEn ? CAMPAIGN_TYPE[t].en : CAMPAIGN_TYPE[t].ar}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-gray-500">
        {type === "PROMOTION"
          ? isEn ? "The normal chatbot answers customers who reply." : "يرد المساعد الذكي المعتاد على العملاء."
          : isEn ? "The chatbot asks customers who reply about their stay and saves their feedback." : "يسأل المساعد الذكي العملاء عن إقامتهم ويحفظ ملاحظاتهم."}
      </p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button disabled={busy} className={primaryBtn}>{isEn ? "Create campaign" : "إنشاء الحملة"}</button>
    </form>
  );
}
