// ─────────────────────────────────────────────────────────────────────────────
// Role-based permission logic for WhatsApp campaigns and the marketing team.
// Safe to import in Server Components, Client Components and the middleware.
// ─────────────────────────────────────────────────────────────────────────────

import { hasManagerAccess } from "@/lib/tasks/constants";

/** Can this role prepare campaigns, run approved ones and create templates? */
export function canPrepareCampaigns(role: string | null | undefined): boolean {
  return hasManagerAccess(role) || role === "MARKETING";
}

/** Can this role approve a campaign? Nothing is sent without it. */
export function canApproveCampaigns(role: string | null | undefined): boolean {
  return hasManagerAccess(role);
}

/** Can this role read the WhatsApp message log? */
export function canViewWhatsAppLog(role: string | null | undefined): boolean {
  return hasManagerAccess(role) || role === "MARKETING";
}

// Many admin pages have no role check of their own, so MARKETING is confined to
// this list centrally (middleware + admin layout) instead of page by page.
const MARKETING_HOME = "/admin/campaigns";
const MARKETING_PATHS = [
  MARKETING_HOME,
  "/admin/whatsapp-settings",
  "/admin/whatsapp-log",
  "/admin/login",
];

/**
 * Where to send this role instead of `pathname` (which includes the locale),
 * or null when it may open the page.
 */
export function marketingRedirect(
  role: string | null | undefined,
  pathname: string,
  locale: string,
): string | null {
  if (role !== "MARKETING") return null;
  const allowed = MARKETING_PATHS.some((path) => {
    const full = `/${locale}${path}`;
    return pathname === full || pathname.startsWith(`${full}/`);
  });
  return allowed ? null : `/${locale}${MARKETING_HOME}`;
}
