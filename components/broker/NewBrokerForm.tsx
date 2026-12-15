"use client";

import { useActionState } from "react";
import { submitBrokerForm, type BrokerFormState } from "@/app/actions/broker";

const initialState: BrokerFormState = { status: "idle", message: "" };

export default function NewBrokerForm({ locale }: { locale: "ar" | "en" }) {
  const isEn = locale === "en";
  const [state, formAction, isPending] = useActionState(submitBrokerForm, initialState);

  if (state.status === "success") {
    return (
      <div className="px-6 py-14 text-center">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-green-100 text-green-600">
          <svg className="h-10 w-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="mb-2 text-2xl font-extrabold text-gray-900">
          {isEn ? "Thank you!" : "شكراً لك!"}
        </h2>
        <p className="leading-relaxed text-gray-500">
          {isEn
            ? "Your registration has been received. Our team will contact you soon."
            : "تم استلام تسجيلك. سيتواصل معك فريقنا قريباً."}
        </p>
      </div>
    );
  }

  const inputCls =
    "w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-base text-gray-900 focus:border-nassayem focus:bg-white focus:outline-none focus:ring-2 focus:ring-nassayem/20";

  return (
    <form action={formAction} className="space-y-5 px-6 py-7">
      <input type="hidden" name="locale" value={locale} />
      {/* Honeypot — hidden from people, filled by bots. */}
      <input
        type="text"
        name="company"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        className="hidden"
      />

      <div>
        <label htmlFor="broker-name" className="mb-1.5 block text-sm font-bold text-gray-800">
          {isEn ? "Full name" : "الاسم الكامل"}
        </label>
        <input
          id="broker-name"
          name="name"
          type="text"
          required
          minLength={2}
          maxLength={100}
          autoComplete="name"
          className={inputCls}
        />
      </div>

      <div>
        <label htmlFor="broker-phone" className="mb-1.5 block text-sm font-bold text-gray-800">
          {isEn ? "Phone number (WhatsApp)" : "رقم الهاتف (واتساب)"}
        </label>
        <input
          id="broker-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          required
          maxLength={40}
          autoComplete="tel"
          dir="ltr"
          placeholder="9XXX XXXX"
          className={`${inputCls} ${isEn ? "" : "text-right"}`}
        />
      </div>

      {state.status === "error" && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={isPending}
        className="w-full rounded-xl bg-nassayem px-4 py-3.5 text-base font-bold text-white transition-colors hover:bg-nassayem-dark disabled:opacity-60"
      >
        {isPending ? (isEn ? "Sending…" : "جارٍ الإرسال…") : isEn ? "Register" : "تسجيل"}
      </button>
    </form>
  );
}
