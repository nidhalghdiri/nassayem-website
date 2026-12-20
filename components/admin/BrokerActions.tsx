"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Props = {
  id: string;
  name: string;
  isEn: boolean;
  active: boolean;
  /** Show the Sync button (broker is active and not yet in NetSuite). */
  canSync: boolean;
};

export default function BrokerActions({ id, name, isEn, active, canSync }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<"sync" | "active" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function sync() {
    setBusy("sync");
    setError(null);
    try {
      const res = await fetch(`/api/admin/brokers/${id}/sync`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string | null };
      if (body.error === "not-configured") {
        setError(
          isEn
            ? "NetSuite isn't connected yet (NETSUITE_BROKER_SUITELET_URL is not set)."
            : "لم يتم ربط NetSuite بعد (لم يتم ضبط NETSUITE_BROKER_SUITELET_URL).",
        );
      } else if (!res.ok || !body.ok) {
        setError(body.error || (isEn ? "Sync failed" : "فشلت المزامنة"));
      }
      router.refresh();
    } catch {
      setError(isEn ? "No connection" : "لا يوجد اتصال");
    } finally {
      setBusy(null);
    }
  }

  async function setActive(next: boolean) {
    if (
      !next &&
      !window.confirm(
        isEn ? `Mark ${name} as inactive?` : `هل تريد تعيين ${name} كغير نشط؟`,
      )
    ) {
      return;
    }
    setBusy("active");
    setError(null);
    try {
      const res = await fetch(`/api/admin/brokers/${id}/active`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: next }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !body.ok) setError(body.error ?? (isEn ? "Couldn't save" : "تعذر الحفظ"));
      router.refresh();
    } catch {
      setError(isEn ? "No connection" : "لا يوجد اتصال");
    } finally {
      setBusy(null);
    }
  }

  const btn =
    "rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap disabled:opacity-50";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {active && canSync && (
          <button
            type="button"
            onClick={sync}
            disabled={busy !== null}
            className={`${btn} border-nassayem text-nassayem hover:bg-nassayem hover:text-white`}
          >
            {busy === "sync" ? (isEn ? "Syncing…" : "جارٍ المزامنة…") : isEn ? "Sync" : "مزامنة"}
          </button>
        )}
        {active ? (
          <button
            type="button"
            onClick={() => setActive(false)}
            disabled={busy !== null}
            className={`${btn} border-gray-300 text-gray-600 hover:bg-gray-100`}
          >
            {busy === "active" ? "…" : isEn ? "Inactive" : "غير نشط"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setActive(true)}
            disabled={busy !== null}
            className={`${btn} border-gray-300 text-gray-600 hover:bg-gray-100`}
          >
            {busy === "active" ? "…" : isEn ? "Reactivate" : "إعادة التفعيل"}
          </button>
        )}
      </div>
      {error && <p className="mt-1 max-w-[16rem] text-xs text-red-600">{error}</p>}
    </div>
  );
}
