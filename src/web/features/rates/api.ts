import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ManualRateRequest, RatesDto, RateTypeName } from '../../../shared/schemas/rates';
import { apiFetch } from '../../api/client';

export const useRates = () => useQuery({ queryKey: ['exchange-rates'], queryFn: () => apiFetch<RatesDto>('/exchange-rates') });

function useRatesWrite<T>(request: (input: T) => Promise<RatesDto>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: request, onSuccess: () => queryClient.invalidateQueries() });
}

export const useRefreshRates = () => useRatesWrite<void>(() => apiFetch<RatesDto>('/exchange-rates/refresh', { method: 'POST', body: {} }));
export const useManualRate = () => useRatesWrite<ManualRateRequest>((body) => apiFetch<RatesDto>('/exchange-rates/manual', { method: 'PUT', body }));
export const useDisplayRateType = () =>
  useRatesWrite<RateTypeName>((rateType) => apiFetch<RatesDto>('/settings/rate-type', { method: 'PUT', body: { rateType } }));
