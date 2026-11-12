import { DomainError } from '../core';
import { IdempotencyConflictError, InvalidOperationIdError } from './services/operations';

export interface ErrorBody {
  error: { code: string; message: string };
}

export type ErrorStatus = 400 | 404 | 409 | 422 | 500;

/** Maps known errors to HTTP. Anything unexpected becomes a generic 500 without internal details. */
export function toErrorResponse(error: unknown): { status: ErrorStatus; body: ErrorBody } {
  if (error instanceof DomainError) {
    return { status: 422, body: { error: { code: error.code, message: error.message } } };
  }
  if (error instanceof IdempotencyConflictError) {
    return { status: 409, body: { error: { code: 'IDEMPOTENCY_CONFLICT', message: error.message } } };
  }
  if (error instanceof InvalidOperationIdError) {
    return { status: 400, body: { error: { code: 'INVALID_OPERATION_ID', message: error.message } } };
  }
  return { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } } };
}
