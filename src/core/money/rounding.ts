import { D, type Decimal } from './decimal';

export type RoundingMode = 'half_up' | 'half_even' | 'truncate';

const DECIMAL_MODES: Record<RoundingMode, Decimal.Rounding> = {
  half_up: D.ROUND_HALF_UP, // .5 away from zero, same as PostgreSQL round(numeric)
  half_even: D.ROUND_HALF_EVEN,
  truncate: D.ROUND_DOWN, // toward zero
};

export function roundToBigInt(value: Decimal, mode: RoundingMode): bigint {
  return BigInt(value.toDecimalPlaces(0, DECIMAL_MODES[mode]).toFixed(0));
}
