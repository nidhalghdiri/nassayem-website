"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { callApi, cardCls, inputCls, secondaryBtn } from "./ui";

const SOURCES: Record<string, { en: string; ar: string }> = {
  customer: { en: "Asked on WhatsApp", ar: "طلب عبر واتساب" },
  meta: { en: "Stopped in WhatsApp settings", ar: "أوقفها من إعدادات واتساب" },
  staff: { en: "Added by staff", ar: "أضافه الموظفون" },
};

export default function OptOutList({
  optOuts,
  total,
  canRemove,
  isEn,
}: {
  optOuts: { phone: string; source: string; date: string }[];
  total: number;
  canRemove: boolean;
  isEn: boolean;
}) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (method: "POST" | "DELETE", number: string) => {
    setBusy(true);
    setError(null);
    try {
      await callApi("/api/admin/whatsapp/opt-outs", { method, json: { phone: number } }, isEn);
      if (method === "POST") setPhone("");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = (number: string) => {
    const question = isEn
      ? `Allow marketing messages to ${number} again? Only do this if the customer asked for it.`
      : `السماح بإرسال الرسائل التسويقية إلى ${number} مجدداً؟ افعل ذلك فقط إذا طلب العميل.`;
    if (confirm(question)) save("DELETE", number);
  };

  return (
    <div className={`${cardCls} space-y-4`}>
      <div>
        <h2 className="font-bold text-gray-900">
          {isEn ? `Opted-out customers (${total})` : `عملاء ألغوا الاشتراك (${total})`}
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          {isEn
            ? "Campaigns never message these numbers. Customers are added when they reply “stop” or press the stop button."
            : "لا تصل الحملات إلى هذه الأرقام. يُضاف العميل عندما يرد بكلمة «إيقاف» أو يضغط زر الإيقاف."}
        </p>
      </div>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save("POST", phone);
        }}
        className="flex gap-2"
      >
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="96890000000"
          dir="ltr"
          className={`${inputCls} max-w-xs`}
        />
        <button disabled={busy || !phone.trim()} className={secondaryBtn}>{isEn ? "Add" : "إضافة"}</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {optOuts.length > 0 && (
        <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto text-sm">
          {optOuts.map((o) => (
            <li key={o.phone} className="flex items-center gap-3 py-2">
              <span dir="ltr" className="font-medium text-gray-900">{o.phone}</span>
              <span className="flex-1 text-xs text-gray-400">
                {(isEn ? SOURCES[o.source]?.en : SOURCES[o.source]?.ar) ?? o.source} · {o.date}
              </span>
              {canRemove && (
                <button type="button" disabled={busy} onClick={() => remove(o.phone)} className="text-xs font-semibold text-red-600 hover:underline">
                  {isEn ? "Remove" : "إزالة"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
