"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { uploadUnitImage } from "@/app/actions/image";
import imageCompression from "browser-image-compression";

// Server actions accept bodies up to 1 MB by default, so every photo is
// resized and re-encoded in the browser to stay safely below that.
const MAX_UPLOAD_BYTES = 1024 * 1024 - 50 * 1024;
const COMPRESSION_OPTIONS = {
  maxSizeMB: 0.7,
  maxWidthOrHeight: 1920,
  initialQuality: 0.82,
  useWebWorker: true,
};
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type ItemStatus = "compressing" | "ready" | "uploading" | "done" | "error";

type QueueItem = {
  id: string;
  name: string;
  originalSize: number;
  file: File | null;
  preview: string;
  status: ItemStatus;
  error?: string;
};

const formatMB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

export default function ImageUploadForm({
  unitId,
  locale,
}: {
  unitId: string;
  locale: string;
}) {
  const isEn = locale === "en";
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Release preview object URLs when the component unmounts.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(
    () => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview)),
    [],
  );

  const updateItem = (id: string, patch: Partial<QueueItem>) =>
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const addFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) =>
      ACCEPTED_TYPES.includes(f.type),
    );
    if (files.length === 0) return;

    const newItems: QueueItem[] = files.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name: file.name,
      originalSize: file.size,
      file: null,
      preview: URL.createObjectURL(file),
      status: "compressing",
    }));
    setItems((prev) => [...prev, ...newItems]);

    // Compress one at a time so large batches don't freeze the browser.
    (async () => {
      for (let idx = 0; idx < files.length; idx++) {
        const original = files[idx];
        const item = newItems[idx];
        try {
          const compressed = await imageCompression(original, COMPRESSION_OPTIONS);
          const best = compressed.size < original.size ? compressed : original;
          const file = new File([best], original.name, { type: best.type || original.type });
          if (file.size > MAX_UPLOAD_BYTES) {
            updateItem(item.id, {
              status: "error",
              error: isEn ? "Still too large after compression" : "الصورة كبيرة جداً حتى بعد الضغط",
            });
          } else {
            updateItem(item.id, { file, status: "ready" });
          }
        } catch (err) {
          console.error("Compression failed:", err);
          if (original.size <= MAX_UPLOAD_BYTES) {
            updateItem(item.id, { file: original, status: "ready" });
          } else {
            updateItem(item.id, {
              status: "error",
              error: isEn ? "Could not optimize this image" : "تعذر تحسين هذه الصورة",
            });
          }
        }
      }
    })();
  };

  const removeItem = (id: string) =>
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((i) => i.id !== id);
    });

  const clearFinished = () =>
    setItems((prev) => {
      prev
        .filter((i) => i.status === "done")
        .forEach((i) => URL.revokeObjectURL(i.preview));
      return prev.filter((i) => i.status !== "done");
    });

  const handleUpload = async () => {
    const toUpload = items.filter((i) => i.status === "ready" && i.file);
    if (toUpload.length === 0) return;

    setIsUploading(true);
    let uploaded = 0;
    // Sequential uploads keep the cover/displayOrder logic on the server correct.
    for (const item of toUpload) {
      updateItem(item.id, { status: "uploading", error: undefined });
      const formData = new FormData();
      formData.append("image", item.file!);
      try {
        await uploadUnitImage(formData, unitId, locale);
        updateItem(item.id, { status: "done" });
        uploaded++;
      } catch (err) {
        console.error("Upload error:", err);
        updateItem(item.id, {
          status: "ready",
          error: isEn ? "Upload failed — try again" : "فشل الرفع — حاول مرة أخرى",
        });
      }
    }
    setIsUploading(false);
    if (inputRef.current) inputRef.current.value = "";
    if (uploaded > 0) router.refresh();
  };

  const readyCount = items.filter((i) => i.status === "ready").length;
  const compressingCount = items.filter((i) => i.status === "compressing").length;
  const doneCount = items.filter((i) => i.status === "done").length;
  const savedBytes = items
    .filter((i) => i.file)
    .reduce((sum, i) => sum + (i.originalSize - i.file!.size), 0);

  const statusLabel = (item: QueueItem) => {
    switch (item.status) {
      case "compressing":
        return isEn ? "Optimizing…" : "جاري التحسين…";
      case "uploading":
        return isEn ? "Uploading…" : "جاري الرفع…";
      case "done":
        return isEn ? "Uploaded" : "تم الرفع";
      case "error":
        return item.error;
      default:
        return item.error ?? (item.file ? formatMB(item.file.size) : "");
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 mb-8">
      <h3 className="text-lg font-bold text-gray-900 mb-4">
        {isEn ? "Upload New Images" : "رفع صور جديدة"}
      </h3>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!isUploading) addFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center gap-2 w-full py-8 px-4 border-2 border-dashed rounded-xl cursor-pointer transition-colors text-center ${
          isDragging
            ? "border-nassayem bg-nassayem/10"
            : "border-gray-200 hover:border-nassayem/50 hover:bg-gray-50"
        } ${isUploading ? "opacity-50 pointer-events-none" : ""}`}
      >
        <svg className="w-10 h-10 text-nassayem" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
        <span className="font-bold text-gray-700">
          {isEn ? "Click to select photos or drag them here" : "اضغط لاختيار الصور أو اسحبها هنا"}
        </span>
        <span className="text-xs text-gray-500">
          {isEn
            ? "You can select several photos at once. JPG, PNG or WebP — they are resized automatically before upload."
            : "يمكنك اختيار عدة صور مرة واحدة. JPG أو PNG أو WebP — يتم تصغيرها تلقائياً قبل الرفع."}
        </span>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_TYPES.join(",")}
          disabled={isUploading}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
          className="hidden"
        />
      </label>

      {items.length > 0 && (
        <>
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50"
              >
                <div className="relative aspect-square">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.preview} alt={item.name} className="w-full h-full object-cover" />
                  {(item.status === "compressing" || item.status === "uploading") && (
                    <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                      <svg className="animate-spin h-6 w-6 text-nassayem" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                    </div>
                  )}
                  {item.status === "done" && (
                    <div className="absolute inset-0 bg-green-600/40 flex items-center justify-center">
                      <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                  )}
                  {!isUploading && item.status !== "uploading" && item.status !== "done" && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="absolute top-1.5 right-1.5 bg-black/60 hover:bg-red-600 text-white rounded-full p-1 transition-colors"
                      aria-label={isEn ? "Remove" : "إزالة"}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>
                <div
                  className={`px-2 py-1.5 text-[11px] truncate ${
                    item.status === "error" || item.error ? "text-red-600 font-bold" : "text-gray-500"
                  }`}
                  title={item.name}
                >
                  {statusLabel(item)}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-gray-500">
              {isEn
                ? `${items.length} selected · ${readyCount} ready${compressingCount ? ` · ${compressingCount} optimizing` : ""}${doneCount ? ` · ${doneCount} uploaded` : ""}`
                : `${items.length} محددة · ${readyCount} جاهزة${compressingCount ? ` · ${compressingCount} قيد التحسين` : ""}${doneCount ? ` · ${doneCount} تم رفعها` : ""}`}
              {savedBytes > 0 && (
                <span className="text-nassayem font-bold">
                  {" "}
                  · {isEn ? "saved" : "تم توفير"} {formatMB(savedBytes)}
                </span>
              )}
            </p>
            <div className="flex gap-2">
              {doneCount > 0 && !isUploading && (
                <button
                  type="button"
                  onClick={clearFinished}
                  className="px-4 py-3 rounded-xl font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors text-sm"
                >
                  {isEn ? "Clear uploaded" : "مسح المرفوعة"}
                </button>
              )}
              <button
                type="button"
                onClick={handleUpload}
                disabled={isUploading || readyCount === 0 || compressingCount > 0}
                className="px-8 py-3 rounded-xl font-bold text-white bg-nassayem hover:bg-nassayem-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed min-w-[160px]"
              >
                {isUploading
                  ? isEn
                    ? "Uploading…"
                    : "جاري الرفع…"
                  : isEn
                    ? `Upload ${readyCount || ""} ${readyCount === 1 ? "photo" : "photos"}`
                    : `رفع ${readyCount || ""} صور`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
