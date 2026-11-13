import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthStatus, ChangeCredentialRequest, LoginRequest, SetupRequest } from '../../../shared/schemas/auth';
import { apiFetch } from '../../api/client';

export const authStatusKey = ['auth', 'status'] as const;

export const SIGNED_OUT: AuthStatus = { setupRequired: false, authenticated: false };

export const useAuthStatus = () =>
  useQuery({ queryKey: authStatusKey, queryFn: () => apiFetch<AuthStatus>('/auth/status'), staleTime: 0, retry: false });

function useAuthMutation<T>(path: string, after: 'refresh' | 'signOut') {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => apiFetch(path, { method: 'POST', body }),
    onSuccess: async () => {
      if (after === 'signOut') {
        queryClient.clear();
        queryClient.setQueryData(authStatusKey, SIGNED_OUT);
      } else {
        await queryClient.invalidateQueries({ queryKey: authStatusKey });
      }
    },
  });
}

export const useSetup = () => useAuthMutation<SetupRequest>('/auth/setup', 'refresh');
export const useLogin = () => useAuthMutation<LoginRequest>('/auth/login', 'refresh');
export const useLogout = () => useAuthMutation<Record<string, never>>('/auth/logout', 'signOut');
export const useChangeCredential = () => useAuthMutation<ChangeCredentialRequest>('/auth/change-credential', 'refresh');
