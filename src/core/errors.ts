export type DomainErrorCode =
  | 'INVALID_AMOUNT'
  | 'CURRENCY_MISMATCH'
  | 'MULTI_CURRENCY_NOT_SUPPORTED'
  | 'INVALID_TRANSACTION'
  | 'UNBALANCED_TRANSACTION'
  | 'UNKNOWN_ACCOUNT'
  | 'DUPLICATE_ACCOUNT'
  | 'NOT_REVERSIBLE'
  | 'INVALID_ACCOUNT_KIND'
  | 'MISSING_ACCOUNT'
  | 'SAME_ACCOUNT'
  | 'ALREADY_REVERSED'
  | 'CANNOT_REVERSE_REVERSAL'
  | 'PENDING_NOT_OPEN'
  | 'PERIOD_CLOSED'
  | 'DATE_OUT_OF_PERIOD'
  | 'INVALID_DATE'
  | 'INVALID_TIMEZONE'
  | 'INVALID_RATE'
  | 'INVALID_TERM'
  | 'FD_NOT_ACTIVE'
  | 'FD_NOT_MATURED';

export class DomainError extends Error {
  readonly code: DomainErrorCode;

  constructor(code: DomainErrorCode, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
