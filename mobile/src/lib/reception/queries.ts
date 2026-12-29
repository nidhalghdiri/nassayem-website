import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  approveDailyReport,
  fetchAvailability,
  fetchCustomer,
  fetchDailyRevenue,
  fetchOccupancy,
  fetchDailyReport,
  fetchFrontDesk,
  fetchNewReservationForm,
  fetchPaymentForm,
  fetchPayment,
  fetchPayments,
  fetchReservation,
  fetchReservationActions,
  fetchReservations,
  fetchSalesTarget,
  fetchStatement,
  fetchUnit,
  fetchUnits,
  runReservationAction,
  searchCustomers,
  submitNewGuest,
  submitPayment,
  submitNewReservation,
  uploadPaymentReceipt,
  type NewGuestInput,
  type NewPaymentInput,
  type NewReservationInput,
  type PaymentRange,
  type ReservationAction,
  type ReservationView,
} from '@/lib/api/reception';

// NetSuite is slow and the server caches for a minute: keep data a minute too.
const STALE_MS = 60_000;

export function useUnits(buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['units', buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchUnits(buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    const data = await fetchUnits(buildingId, true);
    queryClient.setQueryData(queryKey, data);
  }
  return { ...query, refreshFresh };
}

export function useUnit(id: string) {
  return useQuery({ queryKey: ['unit', id], queryFn: () => fetchUnit(id), staleTime: 30_000 });
}

export function useCustomerSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['customers', 'search', term.toLowerCase()],
    queryFn: ({ signal }) => searchCustomers(term, signal),
    enabled: term.length >= 2,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
}

export function useCustomer(id: string) {
  return useQuery({ queryKey: ['customer', id], queryFn: () => fetchCustomer(id), staleTime: 30_000 });
}

export function useFrontDesk(buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['front-desk', buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchFrontDesk(buildingId),
    staleTime: STALE_MS,
    // The desk stays open on a tablet or phone: keep it current.
    refetchInterval: 3 * 60_000,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    const data = await fetchFrontDesk(buildingId, true);
    queryClient.setQueryData(queryKey, data);
  }
  return { ...query, refreshFresh };
}

export function useReservations(view: ReservationView, buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['reservations', view, buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchReservations(view, buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    const data = await fetchReservations(view, buildingId, true);
    queryClient.setQueryData(queryKey, data);
  }
  return { ...query, refreshFresh };
}

export function useReservation(id: string) {
  const queryClient = useQueryClient();
  const queryKey = ['reservation', id];
  const query = useQuery({ queryKey, queryFn: () => fetchReservation(id), staleTime: 30_000 });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchReservation(id, true));
  }
  return { ...query, refreshFresh };
}

export function usePayments(range: PaymentRange, buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['payments', range, buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchPayments(range, buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchPayments(range, buildingId, true));
  }
  return { ...query, refreshFresh };
}

export function usePayment(id: string) {
  const queryClient = useQueryClient();
  const queryKey = ['payment', id];
  const query = useQuery({ queryKey, queryFn: () => fetchPayment(id), staleTime: 30_000 });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchPayment(id, true));
  }
  const uploadReceipt = useMutation({
    mutationFn: (v: { paymentId: string; photo: { uri: string; width: number; height: number } }) =>
      uploadPaymentReceipt(v.paymentId, v.photo),
    onSuccess: async () => {
      await refreshFresh();
      await queryClient.invalidateQueries({ queryKey: ['daily-report'] });
    },
  });
  return { ...query, refreshFresh, uploadReceipt };
}

export function useSalesTarget(month: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['sales-target', month ?? 'current'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchSalesTarget(month),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchSalesTarget(month, true));
  }
  return { ...query, refreshFresh };
}

export function useDailyReport(date: string | undefined, buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['daily-report', date ?? 'today', buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchDailyReport(date, buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchDailyReport(date, buildingId, true));
  }
  // After a write, reload from NetSuite and drop other cached days/payments.
  async function afterWrite() {
    await refreshFresh();
    await queryClient.invalidateQueries({ queryKey: ['payments'] });
    await queryClient.invalidateQueries({ queryKey: ['payment'] });
  }
  const uploadReceipt = useMutation({
    mutationFn: (v: { paymentId: string; photo: { uri: string; width: number; height: number } }) =>
      uploadPaymentReceipt(v.paymentId, v.photo),
    onSuccess: afterWrite,
  });
  const approve = useMutation({
    mutationFn: approveDailyReport,
    onSettled: afterWrite,
  });
  return { ...query, refreshFresh, uploadReceipt, approve };
}

export function useAvailability(from: string, to: string, buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['availability', from, to, buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchAvailability(from, to, buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  /** Pull-to-refresh: skips the server cache too. */
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchAvailability(from, to, buildingId, true));
  }
  return { ...query, refreshFresh };
}

/** Waits for the month (from the sales target) before loading. */
export function useDailyRevenue(month: string | undefined, buildingId: string | null) {
  const queryClient = useQueryClient();
  const queryKey = ['daily-revenue', month ?? '', buildingId ?? 'all'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchDailyRevenue(month as string, buildingId),
    enabled: !!month,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  async function refreshFresh() {
    if (month) queryClient.setQueryData(queryKey, await fetchDailyRevenue(month, buildingId, true));
  }
  return { ...query, refreshFresh };
}

/** `buildingId`: undefined = the server's default, null = all buildings. */
export function useOccupancy(buildingId: string | null | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['occupancy', buildingId === undefined ? 'default' : (buildingId ?? 'all')];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchOccupancy(buildingId),
    staleTime: STALE_MS,
    placeholderData: keepPreviousData,
  });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchOccupancy(buildingId, true));
  }
  return { ...query, refreshFresh };
}

/** كشف حساب of one customer for a period and building tab. */
export function useStatement(customerId: string, period: { from: string | null; to: string | null }, buildingId: string | null) {
  const queryClient = useQueryClient();
  const queryKey = ['statement', customerId, period.from ?? '', period.to ?? '', buildingId ?? 'all'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchStatement(customerId, period, buildingId),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchStatement(customerId, period, buildingId, true));
  }
  return { ...query, refreshFresh };
}

/** What can be done to the reservation now (asked fresh every time the screen opens). */
export function useReservationActions(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['reservation-actions', id],
    queryFn: () => fetchReservationActions(id),
    enabled,
    staleTime: 0,
  });
}

/**
 * Runs check-in / contracts / check-out / cancel. Afterwards everything is
 * refetched: the reservation, lists, units, occupancy and availability all
 * change (the website already dropped its NetSuite cache).
 */
export function useRunReservationAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: ReservationAction) => runReservationAction(id, action),
    onSettled: () => queryClient.invalidateQueries(),
  });
}

/** The new reservation form's lists and the building's free units for the stay. */
export function useNewReservationForm(from: string, to: string, buildingId: string | undefined) {
  const queryClient = useQueryClient();
  const queryKey = ['new-reservation', from, to, buildingId ?? 'default'];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchNewReservationForm(from, to, buildingId),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchNewReservationForm(from, to, buildingId, true));
  }
  return { ...query, refreshFresh };
}

export function useCheckNewGuest() {
  return useMutation({ mutationFn: (input: NewGuestInput) => submitNewGuest(input, true) });
}

export function useCheckNewReservation() {
  return useMutation({ mutationFn: (input: NewReservationInput) => submitNewReservation(input, true) });
}

/** Saves the guest (when new), then the reservation; refreshes every list after. */
export function useCreateReservation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      guest,
      reservation,
      onGuestCreated,
    }: {
      guest: NewGuestInput | null;
      reservation: NewReservationInput;
      /** The guest is kept even if the reservation then fails: the form switches to them. */
      onGuestCreated: (id: string, name: string) => void;
    }) => {
      let customerId = reservation.customerId;
      if (!customerId && guest) {
        const created = await submitNewGuest(guest, false);
        customerId = created.id ?? undefined;
        if (customerId) onGuestCreated(customerId, created.name);
      }
      return { customerId, result: await submitNewReservation({ ...reservation, customerId }, false) };
    },
    onSettled: () => queryClient.invalidateQueries(),
  });
}

/** The payment form: buildings, accounts per method and (with a guest) their unpaid contracts. */
export function usePaymentForm(q: { building?: string; customer?: string; reservation?: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['payment-form', q.building ?? 'default', q.customer ?? '', q.reservation ?? ''];
  const query = useQuery({
    queryKey,
    queryFn: () => fetchPaymentForm(q),
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });
  async function refreshFresh() {
    queryClient.setQueryData(queryKey, await fetchPaymentForm(q, true));
  }
  return { ...query, refreshFresh };
}

export function useCheckPayment() {
  return useMutation({ mutationFn: (input: NewPaymentInput) => submitPayment(input, true) });
}

/** Saves the payment; refreshes every list after (payments, daily report, balances). */
export function useCreatePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { input: NewPaymentInput; slip: { uri: string; width: number; height: number } | null }) =>
      submitPayment(v.input, false, v.slip),
    onSettled: () => queryClient.invalidateQueries(),
  });
}
