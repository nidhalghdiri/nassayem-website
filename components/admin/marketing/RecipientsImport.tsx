"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callApi, cardCls, inputCls, primaryBtn, secondaryBtn } from "./ui";

type Preview = {
  columns: string[];
  guess: { phone: string; name: string };
  sample: Record<string, string>[];
  total: number;
};
type Result = { imported: number; duplicates: number; optedOut: number; invalid: number; invalidSample: string[] };

export default function RecipientsImport({ id, count, isEn }: { id: string; count: number; isEn: boolean }) {
  const router = useRouter();
  const url = `/api/admin/campaigns/${id}/recipients`;
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [phoneColumn, setPhoneColumn] = useState("");
  const [nameColumn, setNameColumn] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const choose = (chosen: File) =>
    call(async () => {
      setResult(null);
      setPreview(null);
      const form = new FormData();
      form.append("file", chosen);
      const p = await callApi<Preview>(url, { method: "POST", form }, isEn);
      setFile(chosen);
      setPreview(p);
      setPhoneColumn(p.guess.phone);
      setNameColumn(p.guess.name);
    });

  const importFile = () =>
    call(async () => {
      const form = new FormData();
      form.append("file", file!);
      form.append("phoneColumn", phoneColumn);
      form.append("nameColumn", nameColumn);
      setResult(await callApi<Result>(url, { method: "POST", form }, isEn));
      setPreview(null);
      router.refresh();
    });

  const clear = () => {
    if (!confirm(isEn ? `Remove all ${count} customers from this campaign?` : `إزالة جميع العملاء (${count}) من هذه الحملة؟`)) return;
    call(async () => {
      await callApi(url, { method: "DELETE" }, isEn);
      setResult(null);
      router.refresh();
    });
  };

  const column = (label: string, value: string, set: (v: string) => void, optional: boolean) => (
    <label className="block space-y-1 text-sm font-semibold text-gray-700">
      {label}
      <select value={value} onChange={(e) => set(e.target.value)} className={`${inputCls} font-normal`}>
        <option value="">{optional ? (isEn ? "None" : "بدون") : isEn ? "Choose…" : "اختر…"}</option>
        {preview!.columns.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>
  );

  return (
    <div className={`${cardCls} space-y-4`}>
      <div>
        <h2 className="font-bold text-gray-900">{isEn ? "1. Customers" : "1. العملاء"}</h2>
        <p className="mt-1 text-sm text-gray-500">
          {isEn
            ? "Excel or CSV with a phone number column. Other columns can be used in the message."
            : "ملف Excel أو CSV فيه عمود لرقم الهاتف. يمكن استخدام بقية الأعمدة في الرسالة."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`cursor-pointer ${secondaryBtn}`}>
          {busy ? "…" : isEn ? "Choose file" : "اختيار ملف"}
          <input
            type="file"
            accept=".xlsx,.csv"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = "";
              if (chosen) choose(chosen);
            }}
          />
        </label>
        <span className="text-sm font-semibold text-gray-700">{isEn ? `${count} customers in this campaign` : `${count} عميل في هذه الحملة`}</span>
        {count > 0 && (
          <button type="button" disabled={busy} onClick={clear} className="text-xs font-semibold text-red-600 hover:underline">
            {isEn ? "Remove all" : "إزالة الكل"}
          </button>
        )}
      </div>

      {preview && (
        <div className="space-y-3 rounded-xl bg-gray-50 p-4">
          <p className="text-sm text-gray-600">{file?.name} · {isEn ? `${preview.total} rows` : `${preview.total} صف`}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {column(isEn ? "Phone number column" : "عمود رقم الهاتف", phoneColumn, setPhoneColumn, false)}
            {column(isEn ? "Customer name column" : "عمود اسم العميل", nameColumn, setNameColumn, true)}
          </div>
          <p className="text-xs text-gray-500" dir="auto">
            {isEn ? "Example: " : "مثال: "}
            {preview.sample.map((r) => [r[nameColumn], r[phoneColumn]].filter(Boolean).join(" – ")).join(isEn ? ", " : "، ")}
          </p>
          <button type="button" disabled={busy || !phoneColumn} onClick={importFile} className={primaryBtn}>
            {isEn ? "Import customers" : "استيراد العملاء"}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {result && (
        <div role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">
          <p className="font-semibold">{isEn ? `${result.imported} customers added.` : `أُضيف ${result.imported} عميل.`}</p>
          {result.duplicates > 0 && <p>{isEn ? `${result.duplicates} duplicates ignored.` : `تم تجاهل ${result.duplicates} مكرر.`}</p>}
          {result.optedOut > 0 && <p>{isEn ? `${result.optedOut} left out: they opted out of marketing.` : `استُبعد ${result.optedOut}: ألغوا الاشتراك في الرسائل التسويقية.`}</p>}
          {result.invalid > 0 && (
            <p className="text-amber-700">
              {isEn ? `${result.invalid} numbers could not be used (country code missing?): ` : `${result.invalid} رقم غير صالح (رمز الدولة ناقص؟): `}
              <span dir="ltr">{result.invalidSample.map((s) => s || "—").join(", ")}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
