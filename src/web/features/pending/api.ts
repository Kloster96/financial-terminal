import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PatrimonyDto, PendingDto, PendingStatusFilter } from '../../../shared/schemas/pending';
import { apiFetch } from '../../api/client';

export const usePatrimony = () => useQuery({ queryKey: ['patrimony'], queryFn: () => apiFetch<PatrimonyDto>('/patrimony') });

export const usePending = (status: PendingStatusFilter) =>
  useQuery({ queryKey: ['pending', status], queryFn: () => apiFetch<{ pending: PendingDto[] }>(`/pending?status=${status}`) });

/** Loans, pending interest, crediting and voiding: idempotent POSTs that refresh every view. */
export function usePendingAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body, opId }: { path: string; body: unknown; opId: string }) =>
      apiFetch(`/pending${path}`, { method: 'POST', body, idempotencyKey: opId }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
