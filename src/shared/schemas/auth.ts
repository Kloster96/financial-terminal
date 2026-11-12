import { z } from 'zod';

// Shapes only; strength rules live in the server's credential policy (one source of truth).
const secret = z.string().min(1).max(256);
const credentialKind = z.enum(['password', 'pin']);

export const setupSchema = z.object({ kind: credentialKind, secret });
export const loginSchema = z.object({ secret });
export const changeCredentialSchema = z.object({ current: secret, kind: credentialKind, next: secret });

export type SetupRequest = z.infer<typeof setupSchema>;
export type LoginRequest = z.infer<typeof loginSchema>;
export type ChangeCredentialRequest = z.infer<typeof changeCredentialSchema>;

export interface AuthStatus {
  setupRequired: boolean;
  authenticated: boolean;
}
