import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';

import { fetchCustomer, fetchFrontDesk, fetchUnit, fetchUnits, searchCustomers } from '@/lib/api/reception';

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
