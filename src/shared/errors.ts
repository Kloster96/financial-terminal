import type { DomainErrorCode } from '../core';

/** Every error code the server can put in `{ error: { code } }`, besides the Finance Core's. */
export const SERVER_ERROR_CODES = [
  'HOST_NOT_ALLOWED',
  'ORIGIN_NOT_ALLOWED',
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL_ERROR',
  'IDEMPOTENCY_CONFLICT',
  'INVALID_OPERATION_ID',
  'WEAK_CREDENTIAL',
  'SETUP_LOCAL_ONLY',
  'SETUP_REQUIRED',
  'ALREADY_SET_UP',
  'INVALID_CREDENTIALS',
  'LOCKED',
  'ACCOUNT_NOT_EMPTY',
  'ACCOUNT_ARCHIVED',
  'UNKNOWN_CATEGORY',
  'RATES_UNAVAILABLE',
  'ANNUAL_PERIOD_EXISTS',
  'NO_RATE',
  'FUTURE_DATE',
  'LOCAL_ONLY',
] as const;
export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];

/** Produced by the web client itself when the server cannot be reached. */
export type ClientErrorCode = 'NETWORK_ERROR';

export type ApiErrorCode = DomainErrorCode | ServerErrorCode | ClientErrorCode;

export interface ApiErrorBody {
  error: { code: string; message: string };
}
