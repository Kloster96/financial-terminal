import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnnualListingDto, CreateAnnualPeriodRequest, UpdateAnnualPeriodRequest } from '../../../shared/schemas/annual';
import { apiFetch } from '../../api/client';

export const useAnnualPeriods = () => useQuery({ queryKey: ['annual-periods'], queryFn: () => apiFetch<AnnualListingDto>('/annual-periods') });

function useAnnualWrite<T>(request: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: request, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['annual-periods'] }) });
}

export const useCreateAnnualPeriod = () =>
  useAnnualWrite(({ opId, ...body }: CreateAnnualPeriodRequest & { opId: string }) => apiFetch('/annual-periods', { method: 'POST', body, idempotencyKey: opId }));
export const useUpdateAnnualPeriod = () =>
  useAnnualWrite(({ year, ...body }: UpdateAnnualPeriodRequest & { year: number }) => apiFetch(`/annual-periods/${year}`, { method: 'PATCH', body }));
export const useCloseAnnualPeriod = () => useAnnualWrite((year: number) => apiFetch(`/annual-periods/${year}/close`, { method: 'POST', body: {} }));
