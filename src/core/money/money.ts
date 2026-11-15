import { DomainError } from '../errors';
import { D, type Decimal } from './decimal';

export const CURRENCY_CODES = ['ARS', 'USD', 'EUR'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

const MINOR_UNITS: Record<CurrencyCode, number> = { ARS: 2, USD: 2, EUR: 2 };

export const minorUnitsOf = (currency: CurrencyCode): number => MINOR_UNITS[currency];

export const isCurrencyCode = (value: string): value is CurrencyCode =>
  (CURRENCY_CODES as readonly string[]).includes(value);

export interface Money {
  readonly amountMinor: bigint;
  readonly currency: CurrencyCode;
}

export function money(amountMinor: bigint, currency: CurrencyCode): Money {
  return Object.freeze({ amountMinor, currency });
}

export const zero = (currency: CurrencyCode): Money => money(0n, currency);

const MAJOR_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;

/** Parses a decimal string. Never rounds: extra decimals are an input error. */
export function fromMajor(value: string, currency: CurrencyCode): Money {
  const match = MAJOR_PATTERN.exec(value);
  if (!match) {
    throw new DomainError('INVALID_AMOUNT', `Malformed amount "${value}"`);
  }
  const [, sign, whole = '', fraction = ''] = match;
  const units = MINOR_UNITS[currency];
  if (fraction.length > units) {
    throw new DomainError('INVALID_AMOUNT', `${currency} allows ${units} decimals, got "${value}"`);
  }
  const minor = BigInt(whole + fraction.padEnd(units, '0'));
  return money(sign ? -minor : minor, currency);
}

export function toMajorString(value: Money): string {
  const units = MINOR_UNITS[value.currency];
  const negative = value.amountMinor < 0n;
  const digits = (negative ? -value.amountMinor : value.amountMinor).toString().padStart(units + 1, '0');
  const whole = digits.slice(0, digits.length - units);
  const fraction = digits.slice(digits.length - units);
  return `${negative ? '-' : ''}${whole}${units > 0 ? `.${fraction}` : ''}`;
}

export function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new DomainError('CURRENCY_MISMATCH', `Cannot combine ${a.currency} with ${b.currency}`);
  }
}

export function assertPositive(value: Money): void {
  if (value.amountMinor <= 0n) {
    throw new DomainError('INVALID_AMOUNT', 'Amount must be greater than zero');
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

export const negate = (value: Money): Money => money(-value.amountMinor, value.currency);

export function sum(values: readonly Money[], currency: CurrencyCode): Money {
  return values.reduce(add, zero(currency));
}

export function compare(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  if (a.amountMinor === b.amountMinor) return 0;
  return a.amountMinor < b.amountMinor ? -1 : 1;
}

export const isZero = (value: Money): boolean => value.amountMinor === 0n;
export const isPositive = (value: Money): boolean => value.amountMinor > 0n;
export const isNegative = (value: Money): boolean => value.amountMinor < 0n;

/** Minor units as a Decimal, for multiplications and ratios. */
export const toDecimalMinor = (value: Money): Decimal => new D(value.amountMinor.toString());
