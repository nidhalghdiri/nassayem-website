/**
 * Scheduled reminders for receptionists, built from the same NetSuite
 * front-desk data as the app's Check-in / Check-out screen:
 *
 *   reception_morning  08:00  what the day holds in each of their buildings
 *   reception_dues     10:00  guests leaving today (or who should already
 *                             have left) who still owe money
 *
 * Building messages never sends anything: the cron routes call it, then
 * deliver with notifyApp(), so a dry run shows exactly what would be sent.
 */
import prisma from "@/lib/prisma";
import type { Localized } from "@/lib/appNotifications";
import { fetchFrontDesk, groupFrontDesk, omanToday } from "@/lib/netsuiteMobile";
import { MOBILE_BUILDING_SELECT, type MobileBuilding } from "@/lib/mobileApi";

export const MORNING_TYPE = "reception_morning";
export const DUES_TYPE = "reception_dues";

export type PlannedNotification = {
  userId: string;
  userName: string | null;
  type: string;
  title: Localized;
  body: Localized;
  url: string;
};

type AlertBuilding = MobileBuilding & { netsuiteId: string };
type Recipient = { id: string; name: string | null; buildings: AlertBuilding[] };
type Groups = ReturnType<typeof groupFrontDesk>;

// ── Recipients ───────────────────────────────────────────────────────────────

/** Receptionists with at least one NetSuite-linked building. */
async function receptionists(onlyUserId?: string): Promise<Recipient[]> {
  const users = await prisma.adminUser.findMany({
    where: { role: "RECEPTIONIST", ...(onlyUserId ? { id: onlyUserId } : {}) },
    select: {
      id: true,
      name: true,
      assignedBuildings: {
        where: { building: { netsuiteId: { not: null } } },
        select: { building: { select: { ...MOBILE_BUILDING_SELECT, netsuiteId: true } } },
      },
    },
  });
  return users
    .map((u) => ({
      id: u.id,
      name: u.name,
      buildings: u.assignedBuildings
        .map((a) => ({ ...a.building, netsuiteId: a.building.netsuiteId as string }))
        .sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
    }))
    .filter((u) => u.buildings.length > 0);
}

/** Today's front-desk groups for every building the recipients cover, by NetSuite id. */
async function frontDeskFor(recipients: Recipient[], today: string): Promise<Map<string, Groups>> {
  const buildings = new Map<string, AlertBuilding>();
  for (const r of recipients) for (const b of r.buildings) buildings.set(b.netsuiteId, b);
  const out = new Map<string, Groups>();
  if (buildings.size === 0) return out;

  // Always fresh: these run once and must not reuse a minute-old screen cache.
  const result = await fetchFrontDesk([...buildings.keys()].join(","), today, true);
  if (!result.ok) throw new Error(`NetSuite front desk failed: ${result.error}`);

  const names = new Map([...buildings].map(([id, { netsuiteId: _n, ...b }]) => [id, b as MobileBuilding]));
  for (const id of buildings.keys()) {
    out.set(id, groupFrontDesk(result.data.reservations.filter((r) => r.buildingId === id), today, names));
  }
  return out;
}

// ── Wording helpers ──────────────────────────────────────────────────────────

/** "Saada 25 - السعادة 25" → { en: "Saada 25", ar: "السعادة 25" }. */
function buildingName(b: MobileBuilding): Localized {
  const parts = (b.shortName ?? "").split(" - ").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return { en: parts[0], ar: parts[parts.length - 1] };
  if (parts.length === 1) {
    // Mixed names like "Awqad 5 عوقد": the Arabic words for Arabic, the rest for English.
    const ar = parts[0].match(/[\u0600-\u06FF][\u0600-\u06FF\s]*/)?.[0].trim();
    const en = ar ? parts[0].replace(ar, "").trim() : "";
    return { en: en || parts[0], ar: ar || parts[0] };
  }
  return { en: b.nameEn.trim(), ar: b.nameAr.trim() };
}

const money = (n: number): Localized => ({ en: `OMR ${n.toFixed(3)}`, ar: `${n.toFixed(3)} ر.ع.` });

/** "A-305" → "305": the number the desk uses. */
const unitNo = (code: string | null) => (code ?? "—").replace(/^[A-Z]+-/, "");

// ── 08:00 morning summary ────────────────────────────────────────────────────

function morningLine(b: AlertBuilding, g: Groups): Localized {
  const name = buildingName(b);
  const arrivals = g.checkInToday.length;
  const departures = g.checkOutToday.length;
  const lateIn = g.lateCheckIn.length;
  const lateOut = g.lateCheckOut.length;

  const en: string[] = [];
  const ar: string[] = [];
  if (arrivals) {
    en.push(`${arrivals} arriving`);
    ar.push(`${arrivals} وصول`);
  }
  if (departures) {
    en.push(`${departures} leaving`);
    ar.push(`${departures} مغادرة`);
  }
  if (lateIn) {
    en.push(`${lateIn} late check-in`);
    ar.push(`${lateIn} متأخر عن الدخول`);
  }
  if (lateOut) {
    en.push(`${lateOut} not checked out yet`);
    ar.push(`${lateOut} لم يغادر بعد`);
  }
  if (en.length === 0) {
    return { en: `${name.en}: no arrivals or departures today.`, ar: `${name.ar}: لا يوجد وصول أو مغادرة اليوم.` };
  }
  return { en: `${name.en}: ${en.join(" · ")}`, ar: `${name.ar}: ${ar.join(" · ")}` };
}

/** One summary per receptionist, one line per building. Sent on quiet days too. */
export async function planMorningSummaries(opts: { onlyUserId?: string } = {}) {
  const today = omanToday();
  const recipients = await receptionists(opts.onlyUserId);
  const desk = await frontDeskFor(recipients, today);

  const planned: PlannedNotification[] = recipients.map((r) => {
    const lines = r.buildings.map((b) => morningLine(b, desk.get(b.netsuiteId) as Groups));
    return {
      userId: r.id,
      userName: r.name,
      type: MORNING_TYPE,
      title: { en: "Good morning ☀️ — today at a glance", ar: "صباح الخير ☀️ — ملخص اليوم" },
      body: { en: lines.map((l) => l.en).join("\n"), ar: lines.map((l) => l.ar).join("\n") },
      url: "/front-desk",
    };
  });
  return { today, planned };
}

// ── 10:00 guests who still owe money ─────────────────────────────────────────

type Due = { id: string; unit: string; guest: string; balance: number; daysLate: number };

function duesOf(g: Groups): Due[] {
  // Should have left already (still checked in) + leaving today and not out yet.
  const rows = [...g.lateCheckOut, ...g.checkOutToday.filter((r) => !r.done)];
  return rows
    .filter((r) => (r.balance ?? 0) > 0)
    .map((r) => ({
      id: r.id,
      unit: unitNo(r.unitCode),
      guest: (r.guestName ?? "—").trim(),
      balance: r.balance as number,
      daysLate: r.daysLate,
    }));
}

const MAX_LISTED = 4;

/** One message per receptionist who has guests to collect from; nothing for the others. */
export async function planDuesReminders(opts: { onlyUserId?: string } = {}) {
  const today = omanToday();
  const recipients = await receptionists(opts.onlyUserId);
  const desk = await frontDeskFor(recipients, today);

  const planned: PlannedNotification[] = [];
  for (const r of recipients) {
    const dues = r.buildings
      .flatMap((b) => duesOf(desk.get(b.netsuiteId) as Groups))
      // Longest overdue first, then the biggest amount.
      .sort((a, b) => b.daysLate - a.daysLate || b.balance - a.balance);
    if (dues.length === 0) continue;

    if (dues.length === 1) {
      const d = dues[0];
      const m = money(d.balance);
      planned.push({
        userId: r.id,
        userName: r.name,
        type: DUES_TYPE,
        title: { en: "💰 Collect before check-out", ar: "💰 تحصيل قبل المغادرة" },
        body:
          d.daysLate > 0
            ? {
                en: `Unit ${d.unit} — ${d.guest} should have left ${d.daysLate} day(s) ago and still owes ${m.en}`,
                ar: `شقة ${d.unit} — ${d.guest} كان موعد مغادرته قبل ${d.daysLate} يوم وعليه ${m.ar}`,
              }
            : {
                en: `Unit ${d.unit} — ${d.guest} leaves today and still owes ${m.en}`,
                ar: `شقة ${d.unit} — ${d.guest} يغادر اليوم وعليه ${m.ar}`,
              },
        url: `/reservations/${d.id}`,
      });
      continue;
    }

    const listed = dues.slice(0, MAX_LISTED);
    const more = dues.length - listed.length;
    const line = (d: Due, lang: "en" | "ar") => `${d.unit} ${d.guest} ${money(d.balance)[lang]}`;
    planned.push({
      userId: r.id,
      userName: r.name,
      type: DUES_TYPE,
      title: {
        en: `💰 ${dues.length} guests leaving still owe money`,
        ar: `💰 ${dues.length} ضيوف يغادرون وعليهم مبالغ`,
      },
      body: {
        en: listed.map((d) => line(d, "en")).join("\n") + (more > 0 ? `\n+ ${more} more` : ""),
        ar: listed.map((d) => line(d, "ar")).join("\n") + (more > 0 ? `\nو ${more} آخرين` : ""),
      },
      url: "/front-desk",
    });
  }
  return { today, planned };
}

// ── Sending once a day ───────────────────────────────────────────────────────

/** Start of today in Oman (UTC+4), as a UTC instant. */
function omanMidnight(today: string): Date {
  return new Date(Date.parse(`${today}T00:00:00Z`) - 4 * 60 * 60 * 1000);
}

/** Drops people who already got this kind of reminder today (a cron retry never double-sends). */
export async function withoutAlreadySent(planned: PlannedNotification[], type: string, today: string) {
  if (planned.length === 0) return planned;
  const sent = await prisma.appNotification.findMany({
    where: { type, adminUserId: { in: planned.map((p) => p.userId) }, createdAt: { gte: omanMidnight(today) } },
    select: { adminUserId: true },
  });
  const done = new Set(sent.map((s) => s.adminUserId));
  return planned.filter((p) => !done.has(p.userId));
}

// ── Cron runner ──────────────────────────────────────────────────────────────

/**
 * Shared by the two cron routes. `?dryRun=1` returns the messages without
 * sending; `?onlyUser=<adminUserId>` limits everything to one person (tests).
 */
export async function runReceptionAlert(
  req: Request,
  type: string,
  plan: (opts: { onlyUserId?: string }) => Promise<{ today: string; planned: PlannedNotification[] }>,
) {
  // Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set.
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = new URL(req.url).searchParams;
  const dryRun = params.get("dryRun") === "1";
  const onlyUserId = params.get("onlyUser") ?? undefined;

  try {
    const { today, planned } = await plan({ onlyUserId });
    const toSend = await withoutAlreadySent(planned, type, today);
    if (!dryRun) {
      const { notifyApp } = await import("@/lib/appNotifications");
      for (const n of toSend) {
        await notifyApp([n.userId], { type: n.type, title: n.title, body: n.body, url: n.url });
      }
    }
    return Response.json({
      type,
      today,
      dryRun,
      planned: planned.length,
      sent: dryRun ? 0 : toSend.length,
      skippedAlreadySent: planned.length - toSend.length,
      messages: toSend.map((n) => ({ user: n.userName, title: n.title.ar, body: n.body.ar, url: n.url })),
    });
  } catch (err) {
    console.error(`[cron] ${type} failed:`, err);
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
