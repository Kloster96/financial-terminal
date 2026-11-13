import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountDto, CreateAccountRequest, UpdateAccountRequest } from '../../../shared/schemas/movements';
import { apiFetch } from '../../api/client';

export const accountsKey = ['accounts'] as const;

export const useAccounts = () => useQuery({ queryKey: accountsKey, queryFn: () => apiFetch<{ accounts: AccountDto[] }>('/accounts') });

export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ opId, ...body }: CreateAccountRequest & { opId: string }) =>
      apiFetch<{ id: string }>('/accounts', { method: 'POST', body, idempotencyKey: opId }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

export function useUpdateAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: UpdateAccountRequest & { id: string }) => apiFetch<AccountDto>(`/accounts/${id}`, { method: 'PATCH', body }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
