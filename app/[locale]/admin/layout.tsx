import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AdminSidebar from "@/components/admin/AdminSidebar";
import AdminLocaleSwitcher from "@/components/admin/AdminLocaleSwitcher";
import { logoutAdmin } from "@/app/actions/auth";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { marketingRedirect } from "@/lib/marketing/permissions";

type AdminLayoutProps = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export default async function AdminLayout({
  children,
  params,
}: AdminLayoutProps) {
  const { locale } = await params;
  const isEn = locale === "en";

  // Fetch the current authenticated AdminUser record from database
  const adminUser = await getCurrentAdminUser();

  // No admin user session means on /admin/login.
  // Render children bare (no sidebar) so the login page gets a clean full-screen layout.
  if (!adminUser) {
    return <>{children}</>;
  }

  const userRole = adminUser.role ?? "MANAGER";

  // The middleware checks the role stored in the session token, which is stale
  // after a role change; this repeats the check with the role in the database.
  const pathname = (await headers()).get("x-pathname");
  const marketingHome = pathname && marketingRedirect(userRole, pathname, locale);
  if (marketingHome) redirect(marketingHome);

  const avatarLetter =
    (adminUser.name || adminUser.email)?.charAt(0).toUpperCase() ?? "A";

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-gray-50 font-english">
      {/* Sidebar */}
      <AdminSidebar
        locale={locale}
        userEmail={adminUser.email}
        userRole={userRole}
      />

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top header bar */}
        <header className="hidden lg:flex h-16 bg-white border-b border-gray-200 items-center justify-end px-8 shadow-sm gap-3">
          {/* Language switcher */}
          <AdminLocaleSwitcher locale={locale} />

          {/* Divider */}
          <div className="h-5 w-px bg-gray-200" />

          {/* User email */}
          <span className="text-sm font-medium text-gray-600">
            {adminUser.email}
          </span>

          {/* Avatar */}
          <div className="w-9 h-9 bg-nassayem text-white rounded-full flex items-center justify-center font-bold text-sm select-none">
            {avatarLetter}
          </div>

          {/* Sign-out form — works from a Server Component via form action */}
          <form action={logoutAdmin}>
            <input type="hidden" name="locale" value={locale} />
            <button
              type="submit"
              className="text-sm text-gray-500 hover:text-red-600 font-medium transition-colors duration-200"
            >
              {isEn ? "Sign out" : "تسجيل الخروج"}
            </button>
          </form>
        </header>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-8">{children}</div>
      </main>
    </div>
  );
}
