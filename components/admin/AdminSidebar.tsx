"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { logoutAdmin } from "@/app/actions/auth";
import AdminLocaleSwitcher from "./AdminLocaleSwitcher";

type Props = {
  locale: string;
  userEmail?: string;
  userRole?: string;
};

type NavItem = {
  key: string;
  nameEn: string;
  nameAr: string;
  href: string;
  exact: boolean;
  icon: string;
  /** Indented sub-item (e.g. the Tasks dashboards / list under "Tasks"). */
  sub?: boolean;
  /** Key of the collapsible group (NAV_GROUPS) this item is listed under. */
  group?: string;
  /** Paths under `href` that have their own nav item, so this one stays unhighlighted. */
  excludePrefixes?: string[];
};

type NavGroup = { nameEn: string; nameAr: string; icon: string };

// Collapsible menus. A group sits where its first visible item would be, so
// keep its items next to each other in allNavItems.
const NAV_GROUPS: Record<string, NavGroup> = {
  whatsapp: {
    nameEn: "WhatsApp",
    nameAr: "واتساب",
    icon: "M8 12h.01M12 12h.01M16 12h.01M21 12a9 9 0 01-13.5 7.8L3 21l1.2-4.5A9 9 0 1121 12z",
  },
};

// ── Which nav items each role can see ──────────────────────────────────────────
// MANAGER      : everything (incl. Promotions, WhatsApp Log, and the per-role
//                Tasks dashboards: Supervisor / Receptionist / Worker / Maintenance)
// ACCOUNTANT   : same as MANAGER (for now)
// ADMIN        : same as MANAGER (for now)
// SUPERVISOR   : Purchase Requests, Tasks, Tasks List, Laundry
// RECEPTIONIST : Dashboard, Bookings (own buildings), NetSuite Payments, Tasks, Tasks List, Laundry
// HOUSEKEEPING : Dashboard, Tasks, Tasks List
// MAINTENANCE  : Dashboard, Tasks, Tasks List, Purchase Requests (own only)
// LAUNDRY      : Dashboard, Laundry
// MARKETING    : WhatsApp group only — Campaigns, WhatsApp Log, Settings
//                (pages are enforced by lib/marketing/permissions.ts)
// The equipment list is a tab on the Manager / Supervisor / Maintenance Tasks
// dashboards (the /admin/maintenance pages still work for direct links).
const MANAGER_NAV = ["dashboard", "buildings", "units", "bookings", "promotions", "pricing", "netsuitePayments", "purchaseRequests", "tasks", "tasksSupervisor", "tasksReceptionist", "tasksWorker", "tasksMaintenance", "tasksList", "laundry", "messaging", "chatbot", "whatsappLog", "campaigns", "stayRatings", "whatsappSettings", "brokers", "blog", "recommendations", "users", "settings"];

const ROLE_NAV_ACCESS: Record<string, string[]> = {
  MANAGER:      MANAGER_NAV,
  ACCOUNTANT:   MANAGER_NAV,
  ADMIN:        MANAGER_NAV,
  SUPERVISOR:   ["purchaseRequests", "tasks", "tasksList", "laundry"],
  RECEPTIONIST: ["dashboard", "bookings", "netsuitePayments", "tasks", "tasksList", "laundry"],
  HOUSEKEEPING: ["dashboard", "tasks", "tasksList"],
  MAINTENANCE:  ["dashboard", "tasks", "tasksList", "purchaseRequests"],
  LAUNDRY:      ["dashboard", "laundry"],
  MARKETING:    ["campaigns", "whatsappLog", "whatsappSettings"],
};

export default function AdminSidebar({ locale, userEmail, userRole = "MANAGER" }: Props) {
  const pathname = usePathname();
  const isEn = locale === "en";
  const [isOpen, setIsOpen] = useState(false);

  const allowedKeys = ROLE_NAV_ACCESS[userRole] ?? ROLE_NAV_ACCESS["MANAGER"];

  const allNavItems: NavItem[] = [
    {
      key: "dashboard",
      nameEn: "Dashboard",
      nameAr: "لوحة القيادة",
      href: `/${locale}/admin`,
      exact: true,
      icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
    },
    {
      key: "buildings",
      nameEn: "Buildings",
      nameAr: "المباني",
      href: `/${locale}/admin/buildings`,
      exact: false,
      icon: "M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4",
    },
    {
      key: "units",
      nameEn: "Units",
      nameAr: "الوحدات",
      href: `/${locale}/admin/units`,
      exact: false,
      icon: "M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z",
    },
    {
      key: "bookings",
      nameEn: "Bookings",
      nameAr: "الحجوزات",
      href: `/${locale}/admin/bookings`,
      exact: false,
      icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
    },
    {
      key: "promotions",
      nameEn: "Promotions",
      nameAr: "العروض",
      href: `/${locale}/admin/promotions`,
      exact: false,
      icon: "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z",
    },
    {
      key: "pricing",
      nameEn: "Pricing",
      nameAr: "التسعير",
      href: `/${locale}/admin/pricing`,
      exact: false,
      icon: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    },
    {
      key: "netsuitePayments",
      nameEn: "NetSuite Payments",
      nameAr: "مدفوعات NetSuite",
      href: `/${locale}/admin/netsuite-payments`,
      exact: false,
      icon: "M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z",
    },
    {
      key: "purchaseRequests",
      nameEn: "Purchase Requests",
      nameAr: "طلبات الشراء",
      href: `/${locale}/admin/purchase-requests`,
      exact: false,
      icon: "M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z",
    },
    {
      key: "tasks",
      nameEn: "Tasks",
      nameAr: "المهام",
      href: `/${locale}/admin/tasks`,
      exact: false,
      // These pages have their own nav items — don't highlight "Tasks" there too.
      excludePrefixes: [
        `/${locale}/admin/tasks/list`,
        `/${locale}/admin/tasks/supervisor`,
        `/${locale}/admin/tasks/receptionist`,
        `/${locale}/admin/tasks/worker`,
        `/${locale}/admin/tasks/maintenance`,
      ],
      icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
    },
    {
      key: "tasksSupervisor",
      nameEn: "Supervisor Dashboard",
      nameAr: "لوحة تحكم المشرف",
      href: `/${locale}/admin/tasks/supervisor`,
      exact: false,
      sub: true,
      icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
    },
    {
      key: "tasksReceptionist",
      nameEn: "Receptionist Dashboard",
      nameAr: "لوحة تحكم الاستقبال",
      href: `/${locale}/admin/tasks/receptionist`,
      exact: false,
      sub: true,
      icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
    },
    {
      key: "tasksWorker",
      nameEn: "Worker Dashboard",
      nameAr: "لوحة تحكم العامل",
      href: `/${locale}/admin/tasks/worker`,
      exact: false,
      sub: true,
      icon: "M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085",
    },
    {
      key: "tasksMaintenance",
      nameEn: "Maintenance Dashboard",
      nameAr: "لوحة تحكم الصيانة",
      href: `/${locale}/admin/tasks/maintenance`,
      exact: false,
      sub: true,
      icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
    },
    {
      key: "tasksList",
      nameEn: "Tasks List",
      nameAr: "قائمة المهام",
      href: `/${locale}/admin/tasks/list`,
      exact: false,
      sub: true,
      icon: "M4 6h16M4 10h16M4 14h16M4 18h16",
    },
    {
      key: "laundry",
      nameEn: "Laundry",
      nameAr: "المغسلة",
      href: `/${locale}/admin/laundry`,
      exact: false,
      icon: "M12 6a6 6 0 016 6c0 3.314-2.686 6-6 6s-6-2.686-6-6a6 6 0 016-6zm0 0V4m-4.5.5l1.5 1.5M5 9H3m18 0h-2M9.5 12a2.5 2.5 0 015 0",
    },
    {
      key: "messaging",
      group: "whatsapp",
      sub: true,
      nameEn: "Messaging",
      nameAr: "المراسلات",
      href: `/${locale}/admin/chatbot/conversations`,
      exact: false,
      icon: "M7 8h10M7 12h6m-6 8l-4 1 1.3-3.9A8.96 8.96 0 013 12c0-4.97 4.03-9 9-9s9 4.03 9 9-4.03 9-9 9a8.96 8.96 0 01-4.1-.99z",
    },
    {
      key: "chatbot",
      group: "whatsapp",
      sub: true,
      nameEn: "Chatbot",
      nameAr: "المساعد الذكي",
      href: `/${locale}/admin/chatbot`,
      exact: false,
      // The inbox has its own "Messaging" item.
      excludePrefixes: [`/${locale}/admin/chatbot/conversations`],
      icon: "M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z",
    },
    {
      key: "whatsappLog",
      group: "whatsapp",
      sub: true,
      nameEn: "WhatsApp Log",
      nameAr: "سجل واتساب",
      href: `/${locale}/admin/whatsapp-log`,
      exact: false,
      icon: "M12 19l9 2-9-18-9 18 9-2zm0 0v-8",
    },
    {
      key: "campaigns",
      group: "whatsapp",
      sub: true,
      nameEn: "Customer Campaigns",
      nameAr: "حملات العملاء",
      href: `/${locale}/admin/campaigns`,
      exact: false,
      icon: "M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z",
    },
    {
      key: "stayRatings",
      group: "whatsapp",
      sub: true,
      nameEn: "Stay Ratings",
      nameAr: "تقييمات الإقامة",
      href: `/${locale}/admin/stay-ratings`,
      exact: false,
      icon: "M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z",
    },
    {
      key: "whatsappSettings",
      group: "whatsapp",
      sub: true,
      nameEn: "WhatsApp Settings",
      nameAr: "إعدادات واتساب",
      href: `/${locale}/admin/whatsapp-settings`,
      exact: false,
      icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
    },
    {
      key: "brokers",
      nameEn: "Brokers",
      nameAr: "الوسطاء",
      href: `/${locale}/admin/brokers`,
      exact: false,
      icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z",
    },
    {
      key: "blog",
      nameEn: "Blog",
      nameAr: "المدونة",
      href: `/${locale}/admin/blog`,
      exact: false,
      icon: "M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10l4 4v10a2 2 0 01-2 2z M14 2v4a2 2 0 002 2h4 M10 9H8m2 4H8m5 4h-5",
    },
    {
      key: "recommendations",
      nameEn: "Recommendations",
      nameAr: "التوصيات",
      href: `/${locale}/admin/recommendations`,
      exact: false,
      icon: "M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z M15 11a3 3 0 11-6 0 3 3 0 016 0z",
    },
    {
      key: "users",
      nameEn: "Users",
      nameAr: "المستخدمون",
      href: `/${locale}/admin/users`,
      exact: false,
      icon: "M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z",
    },
    {
      key: "settings",
      nameEn: "Settings",
      nameAr: "الإعدادات",
      href: `/${locale}/admin/settings`,
      exact: false,
      icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
    },
  ];

  const navItems = allNavItems.filter((item) => allowedKeys.includes(item.key));

  const isItemActive = (item: NavItem) => {
    const excluded = (item.excludePrefixes ?? []).some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (excluded) return false;
    if (pathname === item.href) return true;
    return !item.exact && pathname.startsWith(`${item.href}/`);
  };

  // A group follows the current page (open while one of its pages is open)
  // until the user opens or closes it.
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>({});

  // Labels are always visible in the mobile drawer; on desktop they fade in
  // only while the icon rail is expanded (hover / keyboard focus).
  const labelCls =
    "whitespace-nowrap transition-opacity duration-150 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100";

  const renderItem = (item: NavItem): ReactNode => {
    const isActive = isItemActive(item);
    const name = isEn ? item.nameEn : item.nameAr;

    return (
      <Link
        key={item.href}
        href={item.href}
        title={name}
        aria-current={isActive ? "page" : undefined}
        onClick={() => setIsOpen(false)}
        className={`
          flex items-center gap-3 py-2.5 rounded-xl font-medium transition-all duration-200
          ${item.sub
            ? "ps-8 pe-4 lg:ps-4 lg:group-hover:ps-8 lg:group-focus-within:ps-8 text-[13px]"
            : "px-[14px] text-sm"}
          ${isActive
            ? "bg-nassayem text-white shadow-md"
            : "hover:bg-gray-800 hover:text-white text-gray-400"
          }
        `}
      >
        <svg className={`${item.sub ? "w-4 h-4" : "w-5 h-5"} shrink-0`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={item.icon} />
        </svg>
        <span className={labelCls}>{name}</span>
      </Link>
    );
  };

  const renderGroup = (key: string): ReactNode => {
    const group = NAV_GROUPS[key];
    const items = navItems.filter((item) => item.group === key);
    const hasActive = items.some(isItemActive);
    const expanded = toggledGroups[key] ?? hasActive;
    const name = isEn ? group.nameEn : group.nameAr;

    return (
      <div key={`group-${key}`} className="space-y-1">
        <button
          type="button"
          title={name}
          aria-expanded={expanded}
          onClick={() => setToggledGroups((prev) => ({ ...prev, [key]: !expanded }))}
          className={`w-full flex items-center gap-3 px-[14px] py-2.5 rounded-xl font-medium text-sm transition-all duration-200 hover:bg-gray-800 hover:text-white ${
            hasActive ? "text-white" : "text-gray-400"
          }`}
        >
          <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={group.icon} />
          </svg>
          <span className={`flex-1 text-start ${labelCls}`}>{name}</span>
          <svg
            className={`w-4 h-4 shrink-0 ${expanded ? "rotate-180" : ""} ${labelCls}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        {expanded && items.map(renderItem)}
      </div>
    );
  };

  return (
    <>
      {/* Mobile top bar */}
      <div className="lg:hidden bg-gray-900 text-white px-4 py-3 flex justify-between items-center sticky top-0 z-50">
        <span className="font-bold text-base">
          Nassayem <span className="text-nassayem">Admin</span>
        </span>
        <div className="flex items-center gap-2">
          <AdminLocaleSwitcher locale={locale} />
          <button onClick={() => setIsOpen(!isOpen)} className="focus:outline-none p-1">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d={isOpen ? "M6 18L18 6M6 6l12 12" : "M4 6h16M4 12h16M4 18h16"}
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Sidebar — desktop: an icon rail (72px) that expands over the page on
          hover / keyboard focus, so content keeps the full width. The <aside>
          only reserves the rail's width; the panel itself is fixed.
          Mobile: the usual slide-in drawer, always expanded. */}
      <aside className="lg:w-[72px] lg:shrink-0">
        <div
          className={`
            group fixed inset-y-0 start-0 z-40 lg:z-50 w-64 lg:w-[72px] lg:hover:w-64 lg:focus-within:w-64
            bg-gray-900 text-gray-300 overflow-hidden
            transition-[width,transform,box-shadow] duration-200 ease-out
            lg:translate-x-0 lg:hover:shadow-2xl lg:focus-within:shadow-2xl
            ${isOpen ? "translate-x-0" : "-translate-x-full"}
            ${!isEn && !isOpen ? "translate-x-full" : ""}
          `}
        >
          <div className="h-full w-64 flex flex-col">
            {/* Brand */}
            <div className="h-16 flex items-center gap-3 px-[18px] bg-gray-950 border-b border-gray-800 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-nassayem text-white flex items-center justify-center font-bold shrink-0 select-none">
                {isEn ? "N" : "ن"}
              </div>
              <span className={`text-lg font-bold text-white tracking-wide ${labelCls}`}>
                {isEn ? "Nassayem " : "نسائم "}
                <span className="text-nassayem-light">{isEn ? "Admin" : "للإدارة"}</span>
              </span>
            </div>

            {/* Navigation */}
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {navItems.map((item, index) => {
                if (!item.group) return renderItem(item);
                if (navItems.findIndex((i) => i.group === item.group) !== index) return null;
                return renderGroup(item.group);
              })}
            </nav>

            {/* Bottom: user info + actions */}
            <div className="p-3 border-t border-gray-800 space-y-1 shrink-0">
              {/* User email (shown when we know it) */}
              {userEmail && (
                <div className="flex items-center gap-3 px-2 py-2 rounded-xl" title={userEmail}>
                  <div className="w-8 h-8 bg-nassayem text-white rounded-full flex items-center justify-center font-bold text-sm shrink-0">
                    {userEmail.charAt(0).toUpperCase()}
                  </div>
                  <span className={`text-xs text-gray-400 truncate ${labelCls}`}>{userEmail}</span>
                </div>
              )}

              {/* Back to website */}
              <Link
                href={`/${locale}`}
                title={isEn ? "View Website" : "عرض الموقع"}
                onClick={() => setIsOpen(false)}
                className="flex items-center gap-3 px-[14px] py-2.5 rounded-xl font-medium text-gray-400 hover:bg-gray-800 hover:text-white transition-all text-sm"
              >
                <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
                <span className={labelCls}>{isEn ? "View Website" : "عرض الموقع"}</span>
              </Link>

              {/* Sign out — available on mobile where the header bar is hidden */}
              <form action={logoutAdmin} className="lg:hidden">
                <input type="hidden" name="locale" value={locale} />
                <button
                  type="submit"
                  className="w-full flex items-center gap-3 px-[14px] py-2.5 rounded-xl font-medium text-gray-400 hover:bg-red-900/40 hover:text-red-400 transition-all text-sm"
                >
                  <svg className="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                  </svg>
                  {isEn ? "Sign Out" : "تسجيل الخروج"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
