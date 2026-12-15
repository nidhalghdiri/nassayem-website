"use server";

import { z } from "zod";
import prisma from "@/lib/prisma";

export type BrokerFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

const brokerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(1).max(40),
});

/**
 * Normalise a phone number to digits with the country code.
 * Local Omani numbers (8 digits) get 968 in front; "00" prefixes are dropped.
 * Returns null when it doesn't look like a phone number.
 */
function normalisePhone(raw: string): string | null {
  // Arabic-Indic digits (٠-٩) → ASCII, so numbers typed on an Arabic keyboard work.
  let digits = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `968${digits}`;
  if (digits.length < 10 || digits.length > 15) return null;
  return digits;
}

export async function submitBrokerForm(
  _prev: BrokerFormState,
  formData: FormData,
): Promise<BrokerFormState> {
  const locale = (formData.get("locale") as string) === "en" ? "en" : "ar";
  const isEn = locale === "en";

  // Honeypot: real users never fill a hidden field, bots usually do.
  if ((formData.get("company") as string)?.trim()) {
    return { status: "success", message: "" };
  }

  const parsed = brokerSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
  });
  const phone = parsed.success ? normalisePhone(parsed.data.phone) : null;

  if (!parsed.success || !phone) {
    return {
      status: "error",
      message: isEn
        ? "Please enter your full name and a valid phone number."
        : "يرجى إدخال الاسم الكامل ورقم هاتف صحيح.",
    };
  }

  try {
    await prisma.broker.upsert({
      where: { phone },
      create: { name: parsed.data.name, phone, language: locale },
      update: { name: parsed.data.name, language: locale },
    });
  } catch (err) {
    console.error("[broker] save failed:", err);
    return {
      status: "error",
      message: isEn
        ? "Sorry, something went wrong. Please try again."
        : "عذراً، حدث خطأ ما. يرجى المحاولة مرة أخرى.",
    };
  }

  return { status: "success", message: "" };
}
