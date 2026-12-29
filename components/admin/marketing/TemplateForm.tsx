"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  bodyText,
  componentOf,
  countBodyVariables,
  draftToComponents,
  OPT_OUT_BUTTON,
  type MetaTemplate,
  type TemplateComponent,
  type TemplateDraft,
} from "@/lib/marketing/template";
import MessagePreview from "./MessagePreview";
import { callApi, cardCls, inputCls, primaryBtn, secondaryBtn } from "./ui";

type Button = TemplateDraft["buttons"][number];

const LANGUAGES = [
  { value: "ar", en: "Arabic", ar: "العربية" },
  { value: "en", en: "English", ar: "الإنجليزية" },
  { value: "en_US", en: "English (US)", ar: "الإنجليزية (أمريكا)" },
] as const;

function initialDraft(copy: MetaTemplate | null): TemplateDraft {
  const language = LANGUAGES.find((l) => l.value === copy?.language)?.value ?? "ar";
  const header = copy && componentOf(copy.components, "HEADER");
  const buttons = (copy && componentOf(copy.components, "BUTTONS")?.buttons) ?? [];
  return {
    name: copy ? `${copy.name}_2` : "",
    language,
    headerType: header?.format === "TEXT" ? "TEXT" : header?.format === "IMAGE" ? "IMAGE" : "NONE",
    headerText: header?.format === "TEXT" ? (header.text ?? "") : "",
    body: copy ? bodyText(copy.components) : "",
    examples: [],
    footer: (copy && componentOf(copy.components, "FOOTER")?.text) || "",
    buttons: copy
      ? buttons.flatMap((b): Button[] =>
          b.type === "QUICK_REPLY"
            ? [{ type: "QUICK_REPLY", text: b.text }]
            : b.type === "URL"
              ? [{ type: "URL", text: b.text, url: b.url ?? "" }]
              : b.type === "PHONE_NUMBER"
                ? [{ type: "PHONE_NUMBER", text: b.text, phone_number: b.phone_number ?? "" }]
                : [],
        )
      : [{ type: "QUICK_REPLY", text: OPT_OUT_BUTTON.ar }],
  };
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold text-gray-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-400">{hint}</span>}
    </label>
  );
}

export default function TemplateForm({ copy, locale }: { copy: MetaTemplate | null; locale: string }) {
  const isEn = locale === "en";
  const router = useRouter();
  const [draft, setDraft] = useState(() => initialDraft(copy));
  const [image, setImage] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!image) return setImageUrl(null);
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const set = (patch: Partial<TemplateDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const variableCount = Math.min(countBodyVariables(draft.body), 20);

  const setLanguage = (language: TemplateDraft["language"]) => {
    // Keep the stop button in the message's language.
    const labels: string[] = Object.values(OPT_OUT_BUTTON);
    const label = language === "ar" ? OPT_OUT_BUTTON.ar : OPT_OUT_BUTTON.en;
    set({
      language,
      buttons: draft.buttons.map((b) => (labels.includes(b.text) ? { ...b, text: label } : b)),
    });
  };

  const insertVariable = () => {
    const el = bodyRef.current;
    const at = el?.selectionStart ?? draft.body.length;
    const variable = `{{${variableCount + 1}}}`;
    set({ body: draft.body.slice(0, at) + variable + draft.body.slice(el?.selectionEnd ?? at) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + variable.length, at + variable.length);
    });
  };

  const setButton = (index: number, button: Button) =>
    set({ buttons: draft.buttons.map((b, i) => (i === index ? button : b)) });

  const addButton = (type: Button["type"]) =>
    set({
      buttons: [
        ...draft.buttons,
        type === "QUICK_REPLY"
          ? { type, text: "" }
          : type === "URL"
            ? { type, text: "", url: "https://" }
            : { type, text: "", phone_number: "+968" },
      ],
    });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      const examples = Array.from({ length: variableCount }, (_, i) => draft.examples[i] ?? "");
      form.append("draft", JSON.stringify({ ...draft, examples }));
      if (draft.headerType === "IMAGE" && image) form.append("image", image);
      await callApi("/api/admin/whatsapp/templates", { method: "POST", form }, isEn);
      router.push(`/${locale}/admin/whatsapp-settings`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className={`${cardCls} space-y-5`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={isEn ? "Template name" : "اسم القالب"} hint={isEn ? "Small English letters, numbers and _ only" : "أحرف إنجليزية صغيرة وأرقام و _ فقط"}>
            <input
              required
              dir="ltr"
              value={draft.name}
              onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[\s-]+/g, "_") })}
              placeholder="summer_offer_2027"
              className={inputCls}
            />
          </Field>
          <Field label={isEn ? "Language" : "اللغة"}>
            <select value={draft.language} onChange={(e) => setLanguage(e.target.value as TemplateDraft["language"])} className={inputCls}>
              {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{isEn ? l.en : l.ar}</option>)}
            </select>
          </Field>
        </div>

        <Field label={isEn ? "Header (optional)" : "الترويسة (اختياري)"}>
          <select value={draft.headerType} onChange={(e) => set({ headerType: e.target.value as TemplateDraft["headerType"] })} className={inputCls}>
            <option value="NONE">{isEn ? "None" : "بدون"}</option>
            <option value="TEXT">{isEn ? "Text" : "نص"}</option>
            <option value="IMAGE">{isEn ? "Image" : "صورة"}</option>
          </select>
        </Field>
        {draft.headerType === "TEXT" && (
          <input aria-label={isEn ? "Header text" : "نص الترويسة"} maxLength={60} dir="auto" value={draft.headerText} onChange={(e) => set({ headerText: e.target.value })} className={inputCls} />
        )}
        {draft.headerType === "IMAGE" && (
          <Field
            label={isEn ? "Sample image for Meta's review" : "صورة نموذجية لمراجعة Meta"}
            hint={isEn ? "JPG or PNG under 4 MB. You choose the real image in each campaign." : "JPG أو PNG أقل من 4 ميجابايت. تختار الصورة الفعلية في كل حملة."}
          >
            <input type="file" accept="image/jpeg,image/png" onChange={(e) => setImage(e.target.files?.[0] ?? null)} className="block text-sm" />
          </Field>
        )}

        <div className="space-y-2">
          <Field label={isEn ? "Message" : "الرسالة"} hint={`${draft.body.length}/1024`}>
            <textarea ref={bodyRef} required rows={8} maxLength={1024} dir="auto" value={draft.body} onChange={(e) => set({ body: e.target.value })} className={inputCls} />
          </Field>
          <button type="button" onClick={insertVariable} className={secondaryBtn}>
            {isEn ? "+ Insert variable (e.g. customer name)" : "+ إدراج متغير (مثل اسم العميل)"}
          </button>
        </div>
        {variableCount > 0 && (
          <div className="space-y-2 rounded-xl bg-gray-50 p-4">
            <p className="text-sm font-semibold text-gray-700">{isEn ? "Example values for Meta's review" : "أمثلة للقيم لمراجعة Meta"}</p>
            {Array.from({ length: variableCount }, (_, i) => (
              <div key={i} className="flex items-center gap-2">
                <span dir="ltr" className="w-12 text-sm text-gray-500">{`{{${i + 1}}}`}</span>
                <input
                  required
                  aria-label={`{{${i + 1}}}`}
                  dir="auto"
                  value={draft.examples[i] ?? ""}
                  onChange={(e) => {
                    const examples = Array.from({ length: variableCount }, (_, n) => draft.examples[n] ?? "");
                    examples[i] = e.target.value;
                    set({ examples });
                  }}
                  className={inputCls}
                />
              </div>
            ))}
          </div>
        )}

        <Field label={isEn ? "Footer (optional)" : "التذييل (اختياري)"}>
          <input maxLength={60} dir="auto" value={draft.footer} onChange={(e) => set({ footer: e.target.value })} className={inputCls} />
        </Field>

        <div className="space-y-2">
          <p className="text-sm font-semibold text-gray-700">{isEn ? "Buttons (optional)" : "الأزرار (اختياري)"}</p>
          <p className="text-xs text-gray-400">
            {isEn
              ? `Keep the “${OPT_OUT_BUTTON.en}” button: customers who can stop messages easily are less likely to block or report your number.`
              : `ننصح بإبقاء زر «${OPT_OUT_BUTTON.ar}»: العميل الذي يستطيع إيقاف الرسائل بسهولة أقل احتمالاً لحظر رقمك أو الإبلاغ عنه.`}
          </p>
          {draft.buttons.map((b, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input required aria-label={isEn ? "Button text" : "نص الزر"} placeholder={isEn ? "Button text" : "نص الزر"} maxLength={25} dir="auto" value={b.text} onChange={(e) => setButton(i, { ...b, text: e.target.value })} className={`${inputCls} !w-44`} />
              {b.type === "URL" && (
                <input required type="url" aria-label={isEn ? "Link" : "الرابط"} dir="ltr" value={b.url} onChange={(e) => setButton(i, { ...b, url: e.target.value })} className={`${inputCls} !w-64`} />
              )}
              {b.type === "PHONE_NUMBER" && (
                <input required aria-label={isEn ? "Phone number" : "رقم الهاتف"} dir="ltr" value={b.phone_number} onChange={(e) => setButton(i, { ...b, phone_number: e.target.value })} className={`${inputCls} !w-44`} />
              )}
              <button type="button" onClick={() => set({ buttons: draft.buttons.filter((_, n) => n !== i) })} className="text-xs font-semibold text-red-600 hover:underline">
                {isEn ? "Remove" : "إزالة"}
              </button>
            </div>
          ))}
          {draft.buttons.length < 5 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => addButton("QUICK_REPLY")} className={secondaryBtn}>{isEn ? "+ Reply" : "+ رد سريع"}</button>
              <button type="button" onClick={() => addButton("URL")} className={secondaryBtn}>{isEn ? "+ Link" : "+ رابط"}</button>
              <button type="button" onClick={() => addButton("PHONE_NUMBER")} className={secondaryBtn}>{isEn ? "+ Call" : "+ اتصال"}</button>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <MessagePreview components={draftToComponents(draft) as TemplateComponent[]} values={draft.examples} imageUrl={imageUrl} isEn={isEn} />
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <button disabled={busy} className={`w-full ${primaryBtn}`}>
          {busy ? (isEn ? "Submitting…" : "جارٍ الإرسال…") : isEn ? "Submit to Meta for approval" : "إرسال إلى Meta للموافقة"}
        </button>
        <p className="text-xs text-gray-400">
          {isEn ? "Meta decides on approval. Check the status in WhatsApp Settings." : "الموافقة من Meta. تابع الحالة في إعدادات واتساب."}
        </p>
      </div>
    </form>
  );
}
