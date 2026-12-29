"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  bodyText,
  countBodyVariables,
  hasImageHeader,
  resolveVariables,
  type CampaignVariable,
  type MetaTemplate,
} from "@/lib/marketing/template";
import MessagePreview from "./MessagePreview";
import { callApi, cardCls, inputCls, primaryBtn, secondaryBtn } from "./ui";

type Props = {
  id: string;
  isEn: boolean;
  /** Approved marketing templates a campaign can use. */
  templates: MetaTemplate[];
  saved: { templateId: string; variables: CampaignVariable[]; headerImageUrl: string | null };
  /** Columns of the imported file. */
  columns: string[];
  sample: { name: string; data: unknown } | null;
};

export default function CampaignMessage({ id, isEn, templates, saved, columns, sample }: Props) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState(saved.templateId);
  const [variables, setVariables] = useState(saved.variables);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const template = templates.find((t) => t.id === templateId);
  const isSavedTemplate = templateId === saved.templateId;

  const choose = (nextId: string) => {
    setTemplateId(nextId);
    setDone(false);
    const next = templates.find((t) => t.id === nextId);
    const count = next ? countBodyVariables(bodyText(next.components)) : 0;
    setVariables(
      nextId === saved.templateId
        ? saved.variables
        : Array.from({ length: count }, (_, i): CampaignVariable =>
            i === 0 ? { source: "name", fallback: "" } : { source: "text", text: "" },
          ),
    );
  };

  const setVariable = (index: number, v: CampaignVariable) => {
    setDone(false);
    setVariables(variables.map((old, i) => (i === index ? v : old)));
  };

  const call = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setDone(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    call(() =>
      callApi(
        `/api/admin/campaigns/${id}`,
        { method: "PATCH", json: { templateName: template!.name, templateLanguage: template!.language, variables } },
        isEn,
      ),
    );

  const uploadImage = (image: File) =>
    call(() => {
      const form = new FormData();
      form.append("image", image);
      return callApi(`/api/admin/campaigns/${id}/image`, { method: "POST", form }, isEn);
    });

  return (
    <div className={`${cardCls} space-y-4`}>
      <h2 className="font-bold text-gray-900">{isEn ? "2. Message" : "2. الرسالة"}</h2>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-4">
          <select aria-label={isEn ? "Template" : "القالب"} value={templateId} onChange={(e) => choose(e.target.value)} className={inputCls}>
            <option value="" disabled>{isEn ? "Choose an approved template…" : "اختر قالباً معتمداً…"}</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{`${t.name} (${t.language})`}</option>)}
          </select>

          {template && variables.map((v, i) => (
            <div key={i} className="space-y-2 rounded-xl bg-gray-50 p-3">
              <div className="flex items-center gap-2">
                <span dir="ltr" className="w-12 shrink-0 text-sm text-gray-500">{`{{${i + 1}}}`}</span>
                <select
                  aria-label={`{{${i + 1}}}`}
                  value={v.source === "column" ? `column:${v.column}` : v.source}
                  onChange={(e) => {
                    const value = e.target.value;
                    const fallback = v.source === "text" ? "" : v.fallback;
                    setVariable(
                      i,
                      value === "name"
                        ? { source: "name", fallback }
                        : value === "text"
                          ? { source: "text", text: "" }
                          : { source: "column", column: value.slice("column:".length), fallback },
                    );
                  }}
                  className={inputCls}
                >
                  <option value="name">{isEn ? "Customer name" : "اسم العميل"}</option>
                  <option value="text">{isEn ? "Same text for everyone" : "نص ثابت للجميع"}</option>
                  {[...new Set([...columns, ...(v.source === "column" ? [v.column] : [])])].map((c) => (
                    <option key={c} value={`column:${c}`}>{isEn ? `Column: ${c}` : `عمود: ${c}`}</option>
                  ))}
                </select>
              </div>
              <input
                dir="auto"
                maxLength={200}
                value={v.source === "text" ? v.text : v.fallback}
                onChange={(e) =>
                  setVariable(i, v.source === "text" ? { ...v, text: e.target.value } : { ...v, fallback: e.target.value })
                }
                placeholder={
                  v.source === "text"
                    ? isEn ? "Text" : "النص"
                    : isEn ? "If empty, use (e.g. dear customer)" : "إذا كانت القيمة فارغة (مثل: عميلنا العزيز)"
                }
                className={inputCls}
              />
            </div>
          ))}

          <div className="flex items-center gap-3">
            <button type="button" disabled={busy || !template} onClick={save} className={primaryBtn}>
              {busy ? "…" : isEn ? "Save message" : "حفظ الرسالة"}
            </button>
            {done && !busy && <span role="status" className="text-sm text-green-700">{isEn ? "Saved" : "تم الحفظ"}</span>}
          </div>

          {template && hasImageHeader(template.components) && (
            isSavedTemplate ? (
              <label className={`inline-block cursor-pointer ${secondaryBtn}`}>
                {saved.headerImageUrl ? (isEn ? "Change image" : "تغيير الصورة") : isEn ? "Add the image" : "إضافة الصورة"}
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  disabled={busy}
                  className="sr-only"
                  onChange={(e) => {
                    const image = e.target.files?.[0];
                    e.target.value = "";
                    if (image) uploadImage(image);
                  }}
                />
              </label>
            ) : (
              <p className="text-xs text-gray-500">{isEn ? "Save the message, then add its image." : "احفظ الرسالة ثم أضف صورتها."}</p>
            )
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        </div>
        {template && (
          <MessagePreview
            components={template.components}
            values={resolveVariables(variables, sample ?? { name: "", data: null })}
            imageUrl={isSavedTemplate ? saved.headerImageUrl : null}
            isEn={isEn}
          />
        )}
      </div>
    </div>
  );
}
