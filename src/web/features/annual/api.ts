import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnnualListingDto, CreateAnnualPeriodRequest, RecalculateSnapshotsRequest, UpdateAnnualPeriodRequest } from '../../../shared/schemas/annual';
import { apiFetch } from '../../api/client';
import { newOperationId } from '../../lib/input';

export const useAnnualPeriods = () => useQuery({ queryKey: ['annual-periods'], queryFn: () => apiFetch<AnnualListingDto>('/annual-periods') });

function useAnnualWrite<T, R = unknown>(request: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: request, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['annual-periods'] }) });
}

export const useCreateAnnualPeriod = () =>
  useAnnualWrite(({ opId, ...body }: CreateAnnualPeriodRequest & { opId: string }) => apiFetch('/annual-periods', { method: 'POST', body, idempotencyKey: opId }));
export const useUpdateAnnualPeriod = () =>
  useAnnualWrite(({ year, ...body }: UpdateAnnualPeriodRequest & { year: number }) => apiFetch(`/annual-periods/${year}`, { method: 'PATCH', body }));
export const useRecalculateSnapshots = () =>
  useAnnualWrite(({ opId, ...body }: RecalculateSnapshotsRequest & { opId: string }) =>
    apiFetch<{ months: number; changed: number }>('/annual-periods/snapshots/recalculate', { method: 'POST', body, idempotencyKey: opId }),
  );
export const useCloseAnnualPeriod = () => useAnnualWrite((year: number) => apiFetch(`/annual-periods/${year}/close`, { method: 'POST', body: {}, idempotencyKey: newOperationId() }));
