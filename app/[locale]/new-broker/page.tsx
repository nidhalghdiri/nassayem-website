import Image from "next/image";
import type { Metadata } from "next";
import NewBrokerForm from "@/components/broker/NewBrokerForm";

// Reached from a printed QR code: keep it out of search results.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: locale === "en" ? "Broker Registration | Nassayem Salalah" : "تسجيل وسيط | نسائم صلالة",
    robots: { index: false, follow: false },
  };
}

export default async function NewBrokerPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const isEn = locale === "en";

  return (
    <div className="min-h-screen bg-gray-50 sm:py-8">
      <div className="mx-auto w-full max-w-md overflow-hidden bg-white sm:rounded-3xl sm:shadow-xl">
        <header className="bg-gradient-to-b from-nassayem-dark to-nassayem px-6 pt-8 pb-7 text-center text-white">
          <Image
            src="/images/ns-logo.jpeg"
            alt={isEn ? "Nassayem Salalah" : "نسائم صلالة"}
            width={72}
            height={72}
            className="mx-auto mb-5 h-[72px] w-[72px] rounded-2xl bg-white object-contain p-1"
            priority
          />
          <h1 className="text-xl font-extrabold">
            {isEn ? "Broker Registration" : "تسجيل وسيط جديد"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/85">
            {isEn
              ? "Leave your name and number and our team will contact you."
              : "اترك اسمك ورقمك وسيتواصل معك فريقنا."}
          </p>
        </header>

        <NewBrokerForm locale={isEn ? "en" : "ar"} />
      </div>
    </div>
  );
}
