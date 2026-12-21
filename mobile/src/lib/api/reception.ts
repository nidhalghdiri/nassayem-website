import { z } from 'zod';

import { apiRequest } from './client';
import { BuildingSchema } from './schemas';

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
