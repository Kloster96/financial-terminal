import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DashboardCurrency, DashboardDto, HomeModule } from '../../../shared/schemas/home';
import { apiFetch } from '../../api/client';

export interface DashboardFilters {
  currency: DashboardCurrency;
  from: string;
  to: string;
  accountId?: string | undefined;
}

export function useDashboard(filters: DashboardFilters | null) {
  const params = filters
    ? new URLSearchParams({ currency: filters.currency, from: filters.from, to: filters.to, ...(filters.accountId ? { accountId: filters.accountId } : {}) })
    : null;
  return useQuery({
    queryKey: ['dashboard', params?.toString()],
    queryFn: () => apiFetch<DashboardDto>(`/dashboard?${params?.toString() ?? ''}`),
    enabled: params !== null,
    // Changing a filter keeps the previous figures on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  });
}

export function useSaveHomeModules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modules: HomeModule[]) => apiFetch('/settings/home-modules', { method: 'PUT', body: { modules } }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
