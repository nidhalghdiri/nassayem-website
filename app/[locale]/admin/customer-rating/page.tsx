import { redirect } from "next/navigation";

/** Moved to Customer Campaigns; kept for old bookmarks. */
export default async function CustomerRatingRedirect({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/admin/campaigns/KHAREEF_2026`);
}
