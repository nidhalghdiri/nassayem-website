"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { CampaignAction } from "@/lib/marketing/campaigns";
import { callApi, dangerBtn, primaryBtn, secondaryBtn } from "./ui";

type Props = {
  id: string;
  locale: string;
  actions: CampaignAction[];
  canDelete: boolean;
  canTest: boolean;
  running: boolean;
  pending: number;
  failed: number;
};

const REFRESH_MS = 5000;

export default function CampaignActions({ id, locale, actions, canDelete, canTest, running, pending, failed }: Props) {
  const isEn = locale === "en";
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // Follow the progress while messages are going out.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  const call = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMessage(null);
    try {
      const text = await work();
      if (text) setMessage({ text, ok: true });
      router.refresh();
    } catch (err) {
      setMessage({ text: (err as Error).message, ok: false });
    } finally {
      setBusy(false);
    }
  };

  const act = (action: CampaignAction, note?: string) =>
    call(async () => {
      await callApi(`/api/admin/campaigns/${id}/action`, { method: "POST", json: { action, note } }, isEn);
      return null;
    });

  const BUTTONS: Record<CampaignAction, { en: string; ar: string; cls: string; click: () => void }> = {
    submit: { en: "Submit for approval", ar: "إرسال للموافقة", cls: primaryBtn, click: () => act("submit") },
    approve: {
      en: "Approve", ar: "موافقة", cls: primaryBtn,
      click: () => {
        if (confirm(isEn ? `Approve sending this message to ${pending} customers?` : `الموافقة على إرسال هذه الرسالة إلى ${pending} عميل؟`)) act("approve");
      },
    },
    reject: {
      en: "Reject", ar: "رفض", cls: dangerBtn,
      click: () => {
        const note = prompt(isEn ? "What should be changed?" : "ما الذي يجب تغييره؟");
        if (note !== null) act("reject", note);
      },
    },
    withdraw: { en: "Back to draft", ar: "إعادة إلى مسودة", cls: secondaryBtn, click: () => act("withdraw") },
    run: {
      en: `Run campaign (${pending})`, ar: `تشغيل الحملة (${pending})`, cls: primaryBtn,
      click: () => {
        if (confirm(isEn ? `Send this WhatsApp message to ${pending} customers now? Meta charges for marketing messages.` : `إرسال رسالة واتساب إلى ${pending} عميل الآن؟ تفرض Meta رسوماً على الرسائل التسويقية.`)) act("run");
      },
    },
    pause: { en: "Pause", ar: "إيقاف مؤقت", cls: secondaryBtn, click: () => act("pause") },
    retry: {
      en: `Retry failed (${failed})`, ar: `إعادة إرسال الفاشلة (${failed})`, cls: secondaryBtn,
      click: () => {
        if (confirm(isEn ? `Send again to the ${failed} customers whose message failed?` : `إعادة الإرسال إلى ${failed} عميل فشلت رسائلهم؟`)) act("retry");
      },
    },
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((a) => (
          <button key={a} type="button" disabled={busy} onClick={BUTTONS[a].click} className={BUTTONS[a].cls}>
            {isEn ? BUTTONS[a].en : BUTTONS[a].ar}
          </button>
        ))}
        {canTest && (
          <button
            type="button"
            disabled={busy}
            className={secondaryBtn}
            onClick={() =>
              call(async () => {
                const { to } = await callApi<{ to: string }>(`/api/admin/campaigns/${id}/test`, { method: "POST" }, isEn);
                return isEn ? `Test sent to your number (${to}).` : `أُرسلت رسالة تجريبية إلى رقمك (${to}).`;
              })
            }
          >
            {isEn ? "Send test to me" : "إرسال تجربة إليّ"}
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            disabled={busy}
            className={dangerBtn}
            onClick={() => {
              if (!confirm(isEn ? "Delete this draft and its customer list?" : "حذف هذه المسودة وقائمة عملائها؟")) return;
              call(async () => {
                await callApi(`/api/admin/campaigns/${id}`, { method: "DELETE" }, isEn);
                router.push(`/${locale}/admin/campaigns`);
                return null;
              });
            }}
          >
            {isEn ? "Delete draft" : "حذف المسودة"}
          </button>
        )}
      </div>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}>{message.text}</p>
      )}
    </div>
  );
}
