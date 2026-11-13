import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError } from './api/client';
import { router } from './app/router';
import { authStatusKey, SIGNED_OUT, useAuthStatus } from './features/auth/api';
import { LoginScreen, SetupScreen } from './features/auth/AuthScreens';
import { Button, ErrorMessage } from './ui/primitives';
import './styles.css';

// Any request that finds the session expired sends the user back to the login screen.
const onError = (error: Error) => {
  if (error instanceof ApiError && error.code === 'UNAUTHENTICATED') queryClient.setQueryData(authStatusKey, SIGNED_OUT);
};
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: { queries: { retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2 } },
});

function AuthGate() {
  const status = useAuthStatus();
  if (status.isPending) return <p className="p-6 text-sm text-muted">Cargando…</p>;
  if (status.isError) {
    return (
      <main className="mx-auto flex max-w-sm flex-col gap-4 p-6">
        <ErrorMessage message={status.error.message} />
        <Button onClick={() => void status.refetch()}>Reintentar</Button>
      </main>
    );
  }
  if (status.data.setupRequired) return <SetupScreen />;
  if (!status.data.authenticated) return <LoginScreen />;
  return <RouterProvider router={router} />;
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthGate />
    </QueryClientProvider>
  </StrictMode>,
);
