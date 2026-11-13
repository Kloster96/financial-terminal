import { DomainError, type DomainErrorCode } from '../core';
import type { ServerErrorCode } from '../shared/errors';
import { CredentialPolicyError } from './auth/password';
import { AuthError } from './auth/service';
import { HttpError, type HttpErrorStatus } from './http/errors';
import { IdempotencyConflictError, InvalidOperationIdError } from './services/operations';

export interface ErrorBody {
  error: { code: string; message: string };
}

export interface ErrorResponse {
  status: HttpErrorStatus;
  body: ErrorBody;
  headers?: Record<string, string>;
}

const AUTH_STATUS: Record<AuthError['code'], HttpErrorStatus> = {
  SETUP_REQUIRED: 409,
  ALREADY_SET_UP: 409,
  INVALID_CREDENTIALS: 401,
  LOCKED: 429,
};

const respond = (status: HttpErrorStatus, code: ServerErrorCode | DomainErrorCode, message: string): ErrorResponse => ({
  status,
  body: { error: { code, message } },
});

/** Maps known errors to HTTP. Anything unexpected becomes a generic 500 without internal details. */
export function toErrorResponse(error: unknown): ErrorResponse {
  if (error instanceof HttpError) return respond(error.status, error.code, error.message);
  if (error instanceof DomainError) return respond(422, error.code, error.message);
  if (error instanceof CredentialPolicyError) return respond(422, 'WEAK_CREDENTIAL', error.message);
  if (error instanceof AuthError) {
    const response = respond(AUTH_STATUS[error.code], error.code, error.message);
    return error.retryAfterSeconds !== undefined
      ? { ...response, headers: { 'Retry-After': String(error.retryAfterSeconds) } }
      : response;
  }
  if (error instanceof IdempotencyConflictError) return respond(409, 'IDEMPOTENCY_CONFLICT', error.message);
  if (error instanceof InvalidOperationIdError) return respond(400, 'INVALID_OPERATION_ID', error.message);
  return respond(500, 'INTERNAL_ERROR', 'Unexpected error');
}
