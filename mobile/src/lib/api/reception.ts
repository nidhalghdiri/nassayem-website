import { File } from 'expo-file-system';
import { z } from 'zod';

import { apiRequest } from './client';
import { BuildingSchema } from './schemas';
import { compressPhoto } from './tasks';

/** Reception data read live from NetSuite through the website (/units, /customers). */

export const ReservationStatusSchema = z.enum(['PENDING', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED']);
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;

export const ReservationSchema = z.object({
  id: z.string(),
  ref: z.string().nullable(),
  status: ReservationStatusSchema,
  customerId: z.string().nullable(),
  guestName: z.string().nullable(),
  unitId: z.string().nullable(),
  unitCode: z.string().nullable(),
  building: BuildingSchema.nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  amount: z.number().nullable(),
  nights: z.number().nullable(),
});
export type Reservation = z.infer<typeof ReservationSchema>;

export const UnitStatusSchema = z.enum(['VACANT', 'OCCUPIED', 'CLEANING', 'UNKNOWN']);
export type UnitStatus = z.infer<typeof UnitStatusSchema>;

const UnitBaseSchema = z.object({
  id: z.string(),
  code: z.string(),
  type: z.string().nullable(),
  status: UnitStatusSchema,
  beds: z.string().nullable(),
  baths: z.string().nullable(),
  rooms: z.string().nullable(),
  size: z.string().nullable(),
});

export const UnitSchema = UnitBaseSchema.extend({ current: ReservationSchema.nullable() });
export type Unit = z.infer<typeof UnitSchema>;

export const UnitListSchema = z.object({
  date: z.string(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  units: z.array(UnitSchema),
});
export type UnitList = z.infer<typeof UnitListSchema>;

export const UnitDetailSchema = z.object({
  unit: UnitBaseSchema.extend({ building: BuildingSchema }),
  current: ReservationSchema.nullable(),
  upcoming: z.array(ReservationSchema),
  past: z.array(ReservationSchema),
});
export type UnitDetail = z.infer<typeof UnitDetailSchema>;

export const CustomerSchema = z.object({
  id: z.string(),
  number: z.string().nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  idPassport: z.string().nullable(),
  nationality: z.string().nullable(),
  blacklisted: z.boolean(),
  balance: z.number().nullable(),
});
export type Customer = z.infer<typeof CustomerSchema>;

export const CustomerDetailSchema = z.object({
  customer: CustomerSchema.extend({
    blacklistReason: z.string().nullable(),
    cashbackBalance: z.number().nullable(),
  }),
  reservations: z.array(ReservationSchema),
});
export type CustomerDetail = z.infer<typeof CustomerDetailSchema>;

export function fetchUnits(buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams();
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/units${query ? `?${query}` : ''}`, { schema: UnitListSchema });
}

export function fetchUnit(id: string) {
  return apiRequest(`/units/${encodeURIComponent(id)}`, { schema: UnitDetailSchema });
}

export async function searchCustomers(q: string, signal?: AbortSignal) {
  const result = await apiRequest(`/customers?q=${encodeURIComponent(q)}`, {
    schema: z.object({ customers: z.array(CustomerSchema) }),
    signal,
  });
  return result.customers;
}

export function fetchCustomer(id: string) {
  return apiRequest(`/customers/${encodeURIComponent(id)}`, { schema: CustomerDetailSchema });
}

// ── Front desk (check-in / check-out) ────────────────────────────────────────

export const FrontDeskGuestSchema = ReservationSchema.extend({
  phone: z.string().nullable(),
  balance: z.number().nullable(),
  blacklisted: z.boolean(),
  done: z.boolean(),
  daysLate: z.number(),
});
export type FrontDeskGuest = z.infer<typeof FrontDeskGuestSchema>;

const Guests = z.array(FrontDeskGuestSchema);

export const FrontDeskSchema = z.object({
  date: z.string(),
  tomorrow: z.string(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  lateCheckIn: Guests,
  checkInToday: Guests,
  checkInTomorrow: Guests,
  lateCheckOut: Guests,
  checkOutToday: Guests,
  checkOutTomorrow: Guests,
});
export type FrontDesk = z.infer<typeof FrontDeskSchema>;

export function fetchFrontDesk(buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams();
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/front-desk${query ? `?${query}` : ''}`, { schema: FrontDeskSchema });
}

// ── Reservations ─────────────────────────────────────────────────────────────

export type ReservationView = 'upcoming' | 'inhouse' | 'past';

export const ReservationListItemSchema = ReservationSchema.extend({ phone: z.string().nullable() });
export type ReservationListItem = z.infer<typeof ReservationListItemSchema>;

export const ReservationListSchema = z.object({
  date: z.string(),
  view: z.enum(['upcoming', 'inhouse', 'past']),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  reservations: z.array(ReservationListItemSchema),
});
export type ReservationList = z.infer<typeof ReservationListSchema>;

export const ReservationDetailSchema = z.object({
  reservation: z.object({
    id: z.string(),
    ref: z.string().nullable(),
    status: ReservationStatusSchema,
    customerId: z.string().nullable(),
    guestName: z.string().nullable(),
    building: BuildingSchema,
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
    createdAt: z.string().nullable(),
    cycle: z.string().nullable(),
    period: z.number().nullable(),
    salesPerson: z.string().nullable(),
    broker: z.string().nullable(),
    commissionAmount: z.number().nullable(),
    note: z.string().nullable(),
    total: z.number().nullable(),
    lines: z.array(z.object({ unitId: z.string().nullable(), unitCode: z.string().nullable(), amount: z.number().nullable() })),
  }),
  customer: z
    .object({
      phone: z.string().nullable(),
      balance: z.number().nullable(),
      blacklisted: z.boolean(),
      idPassport: z.string().nullable(),
      nationality: z.string().nullable(),
    })
    .nullable(),
});
export type ReservationDetail = z.infer<typeof ReservationDetailSchema>;

export function fetchReservations(view: ReservationView, buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams({ view });
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  return apiRequest(`/reservations?${params.toString()}`, { schema: ReservationListSchema });
}

export function fetchReservation(id: string, fresh = false) {
  return apiRequest(`/reservations/${encodeURIComponent(id)}${fresh ? '?fresh=1' : ''}`, { schema: ReservationDetailSchema });
}

// ── Customer payments ────────────────────────────────────────────────────────

export type PaymentRange = 'today' | 'week' | 'month';

export const PaymentKindSchema = z.enum(['CASH', 'CARD', 'TRANSFER', 'CHEQUE', 'OTHER']);
export type PaymentKind = z.infer<typeof PaymentKindSchema>;

export const PaymentSchema = z.object({
  id: z.string(),
  ref: z.string().nullable(),
  date: z.string().nullable(),
  amount: z.number(),
  kind: PaymentKindSchema,
  method: z.string().nullable(),
  account: z.string().nullable(),
  customerId: z.string().nullable(),
  customerName: z.string().nullable(),
  note: z.string().nullable(),
  txnRef: z.string().nullable(),
  collectedBy: z.string().nullable(),
});
export type Payment = z.infer<typeof PaymentSchema>;

export const PaymentListSchema = z.object({
  date: z.string(),
  range: z.enum(['today', 'week', 'month']),
  from: z.string(),
  to: z.string(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  summary: z.object({
    total: z.number(),
    count: z.number(),
    byKind: z.array(z.object({ kind: PaymentKindSchema, total: z.number(), count: z.number() })),
  }),
  payments: z.array(PaymentSchema),
});
export type PaymentList = z.infer<typeof PaymentListSchema>;

export const PaymentDetailSchema = z.object({
  payment: PaymentSchema.extend({
    memo: z.string().nullable(),
    building: BuildingSchema,
    applied: z.array(
      z.object({ ref: z.string().nullable(), date: z.string().nullable(), total: z.number().nullable(), amount: z.number() }),
    ),
    unapplied: z.number().nullable(),
    hasReceipt: z.boolean(),
    receiptMissing: z.boolean().default(false),
    canAddReceipt: z.boolean().default(false),
  }),
  customer: z.object({ phone: z.string().nullable(), balance: z.number().nullable(), blacklisted: z.boolean() }).nullable(),
});
export type PaymentDetail = z.infer<typeof PaymentDetailSchema>;

export function fetchPayments(range: PaymentRange, buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams({ range });
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  return apiRequest(`/payments?${params.toString()}`, { schema: PaymentListSchema });
}

export function fetchPayment(id: string, fresh = false) {
  return apiRequest(`/payments/${encodeURIComponent(id)}${fresh ? '?fresh=1' : ''}`, { schema: PaymentDetailSchema });
}

// ── Sales target ─────────────────────────────────────────────────────────────

const TargetFigures = {
  target: z.number(),
  achieved: z.number(),
};

export const SalesTargetSchema = z.object({
  month: z.string(),
  today: z.string(),
  daysInMonth: z.number(),
  daysPassed: z.number(),
  previous: z.string(),
  next: z.string().nullable(),
  buildings: z.array(z.object({ building: BuildingSchema, ...TargetFigures })),
  total: z.object(TargetFigures).nullable(),
});
export type SalesTarget = z.infer<typeof SalesTargetSchema>;
export type TargetRow = z.infer<typeof SalesTargetSchema>['buildings'][number];

export function fetchSalesTarget(month: string | undefined, fresh = false) {
  const params = new URLSearchParams();
  if (month) params.set('month', month);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/sales-target${query ? `?${query}` : ''}`, { schema: SalesTargetSchema });
}

// ── Daily report ─────────────────────────────────────────────────────────────

export const DailyReportSchema = z.object({
  date: z.string(),
  today: z.string(),
  previous: z.string(),
  next: z.string().nullable(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  report: z
    .object({
      hasCashAccount: z.boolean(),
      openingBalance: z.number().nullable(),
      cashIn: z.number(),
      bankIn: z.number(),
      expensesTotal: z.number(),
      closingBalance: z.number().nullable(),
      accountBalance: z.number().nullable(),
      matches: z.boolean().nullable(),
      income: z.array(
        z.object({
          id: z.string(),
          ref: z.string().nullable(),
          guest: z.string().nullable(),
          memo: z.string().nullable(),
          amount: z.number(),
          kind: z.enum(['CASH', 'BANK', 'BOOKING']),
          receiptMissing: z.boolean(),
        }),
      ),
      expenses: z.array(
        z.object({
          id: z.string(),
          ref: z.string().nullable(),
          memo: z.string().nullable(),
          vendor: z.string().nullable(),
          amount: z.number(),
          status: z.string().nullable(),
        }),
      ),
      approval: z
        .object({
          id: z.string(),
          by: z.string().nullable(),
          at: z.string().nullable(),
          note: z.string().nullable(),
          closingBalance: z.number().nullable(),
        })
        .nullable(),
    })
    .nullable(),
});
export type DailyReport = z.infer<typeof DailyReportSchema>;

export function fetchDailyReport(date: string | undefined, buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams();
  if (date) params.set('date', date);
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/daily-report${query ? `?${query}` : ''}`, { schema: DailyReportSchema });
}

const OkSchema = z.object({ ok: z.literal(true) }).passthrough();

/** Attach the card/bank slip photo to a payment (NetSuite custbody_ns_pay_bank_receipt). */
export async function uploadPaymentReceipt(paymentId: string, photo: { uri: string; width: number; height: number }) {
  const uri = await compressPhoto(photo);
  const form = new FormData();
  form.append('file', new File(uri), `receipt-${Date.now()}.jpg`);
  return apiRequest(`/payments/${paymentId}/receipt`, { method: 'POST', formData: form, schema: OkSchema });
}

/** Why NetSuite refused an approval (server sends one of these as the message). */
export const APPROVAL_REFUSALS = ['NOT_YET', 'ALREADY_APPROVED', 'RECEIPTS_MISSING', 'NO_CASH_ACCOUNT'] as const;

/** The receptionist's sign-off for a past day, saved in NetSuite. */
export function approveDailyReport(input: { building: string; date: string; note?: string }) {
  return apiRequest('/daily-report/approve', { method: 'POST', body: input, schema: OkSchema });
}

// ── Available units (تقرير الشقق المتاحة) ─────────────────────────────────────

/** Two letters per day — morning and evening: F free, A booked, B guest in. */
const HalfDaySchema = z.string().regex(/^[FAB]{2}$/);

export const AvailabilitySchema = z.object({
  from: z.string(),
  to: z.string(),
  nights: z.number(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  types: z.array(z.object({ id: z.string(), name: z.string().nullable(), count: z.number() })),
  units: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      typeId: z.string().nullable(),
      type: z.string().nullable(),
      available: z.boolean(),
      price: z
        .object({ rate: z.number(), total: z.number(), minRate: z.number(), minTotal: z.number() })
        .nullable()
        .default(null),
      days: z.array(HalfDaySchema),
      stays: z.array(
        z.object({
          id: z.string(),
          ref: z.string().nullable(),
          status: z.enum(['PENDING', 'CHECKED_IN']),
          guestName: z.string().nullable(),
          startDate: z.string(),
          endDate: z.string(),
        }),
      ),
    }),
  ),
});
export type Availability = z.infer<typeof AvailabilitySchema>;
export type AvailabilityUnit = Availability['units'][number];

export function fetchAvailability(from: string, to: string, buildingId: string | undefined, fresh = false) {
  const params = new URLSearchParams({ from, to });
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  return apiRequest(`/availability?${params.toString()}`, { schema: AvailabilitySchema });
}

// ── Daily revenue (التقرير اليومي للإيرادات) ──────────────────────────────────

const RevenueFigures = { revenue: z.number(), target: z.number() };

export const DailyRevenueSchema = z.object({
  month: z.string(),
  today: z.string(),
  target: z.number(),
  days: z.array(z.object({ date: z.string(), ...RevenueFigures })),
  periods: z.array(
    z.object({ index: z.number(), startDay: z.number(), endDay: z.number(), share: z.number(), ...RevenueFigures }),
  ),
  total: z.object(RevenueFigures).nullable(),
});
export type DailyRevenue = z.infer<typeof DailyRevenueSchema>;

/** `buildingId` left out = all the user's buildings. */
export function fetchDailyRevenue(month: string, buildingId: string | null, fresh = false) {
  const params = new URLSearchParams({ month });
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  return apiRequest(`/sales-target/daily?${params.toString()}`, { schema: DailyRevenueSchema });
}

// ── Occupancy and unit status (تقرير نسبة الإشغال / حالة الشقق) ───────────────

export const OccupancyStatusSchema = z.enum(['VACANT', 'OCCUPIED', 'CLEANING', 'MAINTENANCE']);
export type OccupancyStatus = z.infer<typeof OccupancyStatusSchema>;

const StatusCountsSchema = z.object({
  total: z.number(),
  VACANT: z.number(),
  OCCUPIED: z.number(),
  CLEANING: z.number(),
  MAINTENANCE: z.number(),
});
export type StatusCounts = z.infer<typeof StatusCountsSchema>;

export const OccupancySchema = z.object({
  date: z.string(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  counts: StatusCountsSchema.nullable(),
  byBuilding: z.array(z.object({ building: BuildingSchema, counts: StatusCountsSchema })),
  floors: z.array(
    z.object({
      floor: z.string(),
      units: z.array(z.object({ id: z.string(), code: z.string(), status: OccupancyStatusSchema, typeId: z.string().nullable() })),
    }),
  ),
});
export type Occupancy = z.infer<typeof OccupancySchema>;

/** `buildingId` null = all the user's buildings. */
export function fetchOccupancy(buildingId: string | null | undefined, fresh = false) {
  const params = new URLSearchParams();
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/occupancy${query ? `?${query}` : ''}`, { schema: OccupancySchema });
}

// ── Customer statement (كشف حساب) ─────────────────────────────────────────────

export const StatementKindSchema = z
  .enum(['RESERVATION', 'INVOICE', 'PAYMENT', 'CREDIT_MEMO', 'REFUND', 'JOURNAL', 'OTHER'])
  .catch('OTHER');
export type StatementKind = z.infer<typeof StatementKindSchema>;

export const StatementSchema = z.object({
  today: z.string(),
  printedBy: z.string(),
  customer: z.object({
    id: z.string(),
    number: z.string().nullable(),
    name: z.string(),
    phone: z.string().nullable(),
    idPassport: z.string().nullable(),
  }),
  from: z.string().nullable(),
  to: z.string().nullable(),
  buildings: z.array(BuildingSchema),
  buildingId: z.string().nullable(),
  partial: z.boolean(),
  openingBalance: z.number(),
  totalDebit: z.number(),
  totalCredit: z.number(),
  closingBalance: z.number(),
  rows: z.array(
    z.object({
      id: z.string(),
      kind: StatementKindSchema,
      number: z.string().nullable(),
      date: z.string().nullable(),
      memo: z.string().nullable(),
      building: BuildingSchema.nullable(),
      buildingName: z.string().nullable(),
      unit: z.string().nullable(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      debit: z.number(),
      credit: z.number(),
      balance: z.number(),
    }),
  ),
});
export type Statement = z.infer<typeof StatementSchema>;
export type StatementRow = Statement['rows'][number];

/** `from`/`to` null = from the start / up to today; `buildingId` null = every building the user may see. */
export function fetchStatement(
  customerId: string,
  period: { from: string | null; to: string | null },
  buildingId: string | null,
  fresh = false,
) {
  const params = new URLSearchParams();
  if (period.from) params.set('from', period.from);
  if (period.to) params.set('to', period.to);
  if (buildingId) params.set('building', buildingId);
  if (fresh) params.set('fresh', '1');
  const query = params.toString();
  return apiRequest(`/customers/${customerId}/statement${query ? `?${query}` : ''}`, { schema: StatementSchema });
}

// ── Reservation actions (check-in, contracts, check-out, cancel) ─────────────

export const ReservationActionSchema = z.enum(['CHECK_IN', 'CANCEL', 'CREATE_CONTRACTS', 'CHECK_OUT']);
export type ReservationAction = z.infer<typeof ReservationActionSchema>;

export const ReservationActionsSchema = z.object({
  today: z.string(),
  status: ReservationStatusSchema,
  units: z.array(z.string()),
  // Unknown future actions are dropped instead of failing older app builds.
  actions: z.array(z.string()).transform((list) => list.filter((a): a is ReservationAction => ReservationActionSchema.safeParse(a).success)),
  checkIn: z.object({ notReady: z.array(z.string()), waterMissing: z.array(z.string()) }).nullable(),
  contractIds: z.array(z.string()),
  contractPeriods: z.array(z.object({ start: z.string(), end: z.string(), days: z.number() })),
  checkOut: z.object({ waterMissing: z.array(z.string()) }).nullable(),
});
export type ReservationActions = z.infer<typeof ReservationActionsSchema>;

export function fetchReservationActions(id: string) {
  return apiRequest(`/reservations/${id}/actions`, { schema: ReservationActionsSchema });
}

const ReservationActionResultSchema = z.object({
  ok: z.literal(true),
  status: ReservationStatusSchema.nullable(),
  contracts: z.number().nullable(),
  brokerWarning: z.string().nullable(),
  journalQueued: z.boolean().nullable(),
});
export type ReservationActionResult = z.infer<typeof ReservationActionResultSchema>;

/** Refusals NetSuite explains; the error message is "CODE" or "CODE|unit,unit". */
export const ACTION_REFUSALS = [
  'WRONG_STATUS',
  'UNIT_NOT_READY',
  'WATER_READING_REQUIRED',
  'ALREADY_EXISTS',
  'NO_PERIODS',
  'CONTRACT_FAILED',
  'NETSUITE_REFUSED',
] as const;

export function runReservationAction(id: string, action: ReservationAction) {
  return apiRequest(`/reservations/${id}/actions`, {
    method: 'POST',
    body: { action },
    schema: ReservationActionResultSchema,
  });
}
