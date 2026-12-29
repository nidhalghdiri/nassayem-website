import type { ReactNode } from "react";
import { bodyText, componentOf, renderBody, type TemplateComponent } from "@/lib/marketing/template";

/** WhatsApp's *bold*, _italic_ and ~strike~. */
function formatted(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g).map((part, i) => {
    const inner = part.slice(1, -1);
    if (/^\*[^*\n]+\*$/.test(part)) return <strong key={i}>{inner}</strong>;
    if (/^_[^_\n]+_$/.test(part)) return <em key={i}>{inner}</em>;
    if (/^~[^~\n]+~$/.test(part)) return <s key={i}>{inner}</s>;
    return part;
  });
}

/** The message as the customer sees it in WhatsApp. */
export default function MessagePreview({
  components,
  values = [],
  imageUrl,
  isEn,
}: {
  components: TemplateComponent[];
  values?: string[];
  imageUrl?: string | null;
  isEn: boolean;
}) {
  const header = componentOf(components, "HEADER");
  const footer = componentOf(components, "FOOTER");
  const buttons = componentOf(components, "BUTTONS")?.buttons ?? [];

  return (
    <div className="rounded-2xl bg-[#e5ddd5] p-4">
      <div className="max-w-sm rounded-xl bg-white p-2 text-sm text-gray-900 shadow-sm" dir="auto">
        {header && header.format !== "TEXT" && (
          imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- may be a local blob: preview
            <img src={imageUrl} alt="" className="mb-2 max-h-52 w-full rounded-lg object-cover" />
          ) : (
            <div className="mb-2 flex h-28 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">
              {isEn ? "Image" : "صورة"}
            </div>
          )
        )}
        <div className="px-1">
          {header?.format === "TEXT" && <p className="mb-1 font-bold">{header.text}</p>}
          <p className="whitespace-pre-wrap break-words">
            {formatted(renderBody(bodyText(components), values))}
          </p>
          {footer?.text && <p className="mt-2 text-xs text-gray-400">{footer.text}</p>}
        </div>
        {buttons.length > 0 && (
          <div className="mt-2 border-t border-gray-100">
            {buttons.map((b, i) => (
              <p key={i} className="border-b border-gray-50 py-2 text-center font-medium text-sky-600 last:border-0">
                {b.text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
