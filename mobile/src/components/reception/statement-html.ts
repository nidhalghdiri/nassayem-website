import type { Statement, StatementKind } from '@/lib/api/reception';

import { LOGO_DATA_URI } from './statement-logo';

// The printed statement is always bilingual (Arabic first), whatever the app
// language, so one PDF suits every guest.
const KIND: Record<StatementKind, [string, string]> = {
  RESERVATION: ['حجز', 'Reservation'],
  INVOICE: ['فاتورة', 'Invoice'],
  PAYMENT: ['سند قبض', 'Payment'],
  CREDIT_MEMO: ['إشعار دائن', 'Credit memo'],
  REFUND: ['سند صرف', 'Refund'],
  JOURNAL: ['قيد يومية', 'Journal'],
  OTHER: ['أخرى', 'Other'],
};

const esc = (v: string | null | undefined) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** 2026-12-21 → 21/12/2026 */
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const cell = (n: number) => (n ? money(n) : '');

export type StatementPrintInfo = {
  /** Building tab name, or null for every building. */
  scope: string | null;
};

export function statementHtml(s: Statement, info: StatementPrintInfo): string {
  const period = s.from || s.to ? `${day(s.from) || '…'} — ${day(s.to ?? s.today)}` : `حتى ${day(s.today)} · Up to ${day(s.today)}`;
  const close = s.closingBalance;
  const closeLabel =
    close > 0.0005
      ? 'مستحق على العميل · Amount due'
      : close < -0.0005
        ? 'رصيد لصالح العميل · In your favour'
        : 'الحساب مسدد · Settled';

  const rows = s.rows
    .map((r) => {
      const [ar, en] = KIND[r.kind];
      const building = r.building ? r.building.nameAr : r.buildingName;
      const details = [
        r.unit ? `${esc(r.unit)}${r.startDate && r.endDate ? ` · ${day(r.startDate)} → ${day(r.endDate)}` : ''}` : '',
        r.memo ? `<span class="memo">${esc(r.memo)}</span>` : '',
      ]
        .filter(Boolean)
        .join('<br>');
      return `<tr>
        <td class="nowrap">${day(r.date)}</td>
        <td><b>${ar}</b><span class="en">${en}</span><span class="ref">${esc(r.number)}</span></td>
        <td>${details}${building && !info.scope ? `<span class="bld">${esc(building)}</span>` : ''}</td>
        <td class="num">${cell(r.debit)}</td>
        <td class="num">${cell(r.credit)}</td>
        <td class="num b">${money(r.balance)}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>كشف حساب - ${esc(s.customer.name)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif;
         color: #1f2937; font-size: 11px; margin: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; border-bottom: 3px solid #2a7475; padding-bottom: 10px; }
  .head img { width: 74px; height: 74px; }
  .title { text-align: left; }
  .title h1 { margin: 0; font-size: 22px; color: #2a7475; }
  .title h2 { margin: 2px 0 0; font-size: 13px; color: #6b7280; font-weight: 600; letter-spacing: .5px; }
  .meta { display: flex; gap: 10px; margin: 12px 0; }
  .box { flex: 1; border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px 10px; }
  .box div { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; }
  .box span { color: #6b7280; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { background: #2a7475; color: #fff; font-weight: 600; padding: 6px 5px; text-align: right; font-size: 10.5px; }
  th small { display: block; font-weight: 400; opacity: .85; }
  td { padding: 6px 5px; border-bottom: 1px solid #eef0f2; vertical-align: top; }
  tr { page-break-inside: avoid; }
  tbody tr:nth-child(even) td { background: #f8fafb; }
  .num { text-align: left; direction: ltr; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .b { font-weight: 700; }
  .nowrap { white-space: nowrap; direction: ltr; text-align: right; }
  .en { display: block; color: #6b7280; font-size: 9.5px; }
  .ref { display: block; color: #2a7475; font-size: 9.5px; direction: ltr; text-align: right; }
  .memo { color: #6b7280; }
  .bld { display: block; color: #9ca3af; font-size: 9.5px; }
  .opening td { background: #eef6f6 !important; font-weight: 700; }
  .totals td { border-top: 2px solid #2a7475; font-weight: 700; background: #eef6f6; }
  .close { margin-top: 12px; display: flex; justify-content: space-between; align-items: center;
           border-radius: 8px; padding: 10px 14px; color: #fff; background: ${close > 0.0005 ? '#b91c1c' : '#2a7475'}; }
  .close b { font-size: 18px; direction: ltr; }
  .note { margin-top: 8px; color: #6b7280; font-size: 10px; }
  .foot { margin-top: 18px; display: flex; justify-content: space-between; color: #9ca3af; font-size: 9.5px;
          border-top: 1px solid #e5e7eb; padding-top: 6px; }
</style>
</head>
<body>
  <div class="head">
    <img src="${LOGO_DATA_URI}" alt="">
    <div class="title">
      <h1>كشف حساب</h1>
      <h2>STATEMENT OF ACCOUNT</h2>
    </div>
  </div>

  <div class="meta">
    <div class="box">
      <div><span>العميل · Customer</span><b>${esc(s.customer.name)}</b></div>
      ${s.customer.number ? `<div><span>رقم العميل · No.</span><b>${esc(s.customer.number)}</b></div>` : ''}
      ${s.customer.phone ? `<div><span>الهاتف · Phone</span><b dir="ltr">${esc(s.customer.phone)}</b></div>` : ''}
      ${s.customer.idPassport ? `<div><span>الهوية/الجواز · ID</span><b>${esc(s.customer.idPassport)}</b></div>` : ''}
    </div>
    <div class="box">
      <div><span>الفترة · Period</span><b${s.from || s.to ? ' dir="ltr"' : ''}>${esc(period)}</b></div>
      <div><span>المبنى · Building</span><b>${esc(info.scope ?? 'كل المباني · All buildings')}</b></div>
      <div><span>العملة · Currency</span><b>ر.ع. · OMR</b></div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:12%">التاريخ<small>Date</small></th>
        <th style="width:16%">المستند<small>Document</small></th>
        <th>البيان<small>Details</small></th>
        <th style="width:12%">مدين<small>Debit</small></th>
        <th style="width:12%">دائن<small>Credit</small></th>
        <th style="width:13%">الرصيد<small>Balance</small></th>
      </tr>
    </thead>
    <tbody>
      <tr class="opening">
        <td class="nowrap">${day(s.from)}</td>
        <td colspan="4">الرصيد الافتتاحي · Opening balance</td>
        <td class="num">${money(s.openingBalance)}</td>
      </tr>
      ${rows || '<tr><td colspan="6" style="text-align:center;color:#9ca3af;padding:16px">لا توجد حركات في هذه الفترة · No transactions in this period</td></tr>'}
      <tr class="totals">
        <td colspan="3">الإجمالي · Totals</td>
        <td class="num">${money(s.totalDebit)}</td>
        <td class="num">${money(s.totalCredit)}</td>
        <td class="num">${money(close)}</td>
      </tr>
    </tbody>
  </table>

  <div class="close">
    <span>${closeLabel}</span>
    <b>${money(Math.abs(close))} OMR</b>
  </div>
  ${s.partial ? '<div class="note">يشمل هذا الكشف حركات المبنى المحدد فقط · This statement covers the selected building only.</div>' : ''}

  <div class="foot">
    <span>نسائم صلالة · Nassayem Salalah</span>
    <span>طُبع ${day(s.today)} · ${esc(s.printedBy)}</span>
  </div>
</body>
</html>`;
}
