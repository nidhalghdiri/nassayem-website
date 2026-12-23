import type { Language } from '@/lib/api/schemas';
import { Banknote, CreditCard, FileText, Landmark, Wallet, type LucideIcon } from 'lucide-react-native';

import type { PaymentKind, ReservationStatus, UnitStatus } from '@/lib/api/reception';

type Label = { en: string; ar: string; badge: string; color: string };

export const UNIT_STATUS: Record<UnitStatus, Label> = {
  VACANT: { en: 'Vacant', ar: 'فارغة', badge: 'bg-green-100 text-green-700', color: '#15803d' },
  OCCUPIED: { en: 'Occupied', ar: 'مشغولة', badge: 'bg-blue-100 text-blue-700', color: '#1d4ed8' },
  CLEANING: { en: 'Cleaning', ar: 'قيد التنظيف', badge: 'bg-amber-100 text-amber-700', color: '#b45309' },
  UNKNOWN: { en: 'Unknown', ar: 'غير معروف', badge: 'bg-gray-100 text-gray-600', color: '#66797a' },
};

export const RESERVATION_STATUS: Record<ReservationStatus, Label> = {
  PENDING: { en: 'Pending check-in', ar: 'بانتظار الدخول', badge: 'bg-amber-100 text-amber-700', color: '#b45309' },
  CHECKED_IN: { en: 'Checked in', ar: 'مقيم حالياً', badge: 'bg-blue-100 text-blue-700', color: '#1d4ed8' },
  CHECKED_OUT: { en: 'Checked out', ar: 'غادر', badge: 'bg-gray-100 text-gray-600', color: '#66797a' },
  CANCELLED: { en: 'Cancelled', ar: 'ملغي', badge: 'bg-red-100 text-red-700', color: '#c2410c' },
};

/** How the guest paid, grouped the way the cash drawer and bank are counted. */
export const PAYMENT_KIND: Record<PaymentKind, { en: string; ar: string; color: string; icon: LucideIcon }> = {
  CASH: { en: 'Cash', ar: 'نقداً', color: '#15803d', icon: Banknote },
  CARD: { en: 'Card', ar: 'بطاقة', color: '#1d4ed8', icon: CreditCard },
  TRANSFER: { en: 'Bank transfer', ar: 'تحويل بنكي', color: '#7c3aed', icon: Landmark },
  CHEQUE: { en: 'Cheque', ar: 'شيك', color: '#b45309', icon: FileText },
  OTHER: { en: 'Other', ar: 'أخرى', color: '#66797a', icon: Wallet },
};

export function unitStatusLabel(status: UnitStatus, language: Language) {
  return UNIT_STATUS[status][language];
}

export function reservationStatusLabel(status: ReservationStatus, language: Language) {
  return RESERVATION_STATUS[status][language];
}

const LOCALE: Record<Language, string> = { en: 'en-GB', ar: 'ar-OM-u-nu-latn' };

/** "2026-12-28" → "28 Dec 2026" (date only, no time zone shift). */
export function formatDay(iso: string | null, language: Language, withYear = true): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[language], {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Omani rial, 3 decimals. */
export function formatMoney(amount: number | null, language: Language): string {
  if (amount === null) return '—';
  const value = amount.toFixed(3);
  return language === 'ar' ? `${value} ر.ع.` : `OMR ${value}`;
}

/** WhatsApp link for an Omani or international number. */
export function whatsappUrl(phone: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 8) digits = `968${digits}`;
  return digits.length >= 10 ? `https://wa.me/${digits}` : null;
}

/** Whole days from one "YYYY-MM-DD" to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "Tue 23 Dec" — weekday + day for date headers. */
export function formatWeekday(iso: string, language: Language): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[language], { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** "Tuesday" for a "YYYY-MM-DD". */
export function formatWeekdayName(iso: string, language: Language): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[language], { timeZone: 'UTC', weekday: 'long' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Whole rials with thousands separators, for report figures ("8,548 OMR"). */
export function formatRials(amount: number, language: Language): string {
  const value = new Intl.NumberFormat(LOCALE[language], { maximumFractionDigits: 0 }).format(Math.round(amount));
  return language === 'ar' ? `${value} ر.ع.` : `OMR ${value}`;
}

/** "December 2026" for a "YYYY-MM". */
export function formatMonth(ym: string, language: Language): string {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE[language], { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/** "YYYY-MM-DD" moved by whole days. */
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today on the phone as "YYYY-MM-DD". */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
