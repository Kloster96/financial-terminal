import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CategoryDto,
  IncomeExpenseRequest,
  MovementPage,
  ReverseRequest,
  TransferRequest,
} from '../../../shared/schemas/movements';
import type { ExchangeRequest } from '../../../shared/schemas/rates';
import { apiFetch } from '../../api/client';

export interface MovementFilters {
  accountId?: string;
  type?: string;
  q?: string;
  from?: string;
  to?: string;
  sort?: 'date' | 'description' | 'category' | 'account' | 'amount';
  dir?: 'asc' | 'desc';
}

const PAGE_SIZE = 50;

function queryString(filters: MovementFilters, offset: number): string {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params.toString();
}

export const useMovements = (filters: MovementFilters) =>
  useInfiniteQuery({
    queryKey: ['movements', filters],
    queryFn: ({ pageParam }) => apiFetch<MovementPage>(`/transactions?${queryString(filters, pageParam)}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE_SIZE : undefined),
  });

export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => apiFetch<{ categories: CategoryDto[] }>('/categories') });

export type MovementSubmission =
  | { kind: 'income' | 'expense'; opId: string; body: IncomeExpenseRequest }
  | { kind: 'transfer'; opId: string; body: TransferRequest }
  | { kind: 'exchange'; opId: string; body: ExchangeRequest };

export function useRecordMovement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, opId, body }: MovementSubmission) =>
      apiFetch<{ transactionId: string }>(`/transactions/${kind}`, { method: 'POST', body, idempotencyKey: opId }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useCreateCategory() {
  return useMutation({
    mutationFn: ({ opId, name, direction }: { opId: string; name: string; direction: CategoryDto['direction'] }) =>
      apiFetch<{ id: string }>('/categories', { method: 'POST', body: { name, direction }, idempotencyKey: opId }),
  });
}

export function useReverseMovement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, opId, body }: { id: string; opId: string; body: ReverseRequest }) =>
      apiFetch<{ transactionId: string }>(`/transactions/${id}/reverse`, { method: 'POST', body, idempotencyKey: opId }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
