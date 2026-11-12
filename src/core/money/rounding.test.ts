import { describe, expect, it } from 'vitest';
import { D } from './decimal';
import { roundToBigInt } from './rounding';

describe('roundToBigInt', () => {
  it.each([
    ['0.5', 1n, 0n, 0n],
    ['1.5', 2n, 2n, 1n],
    ['2.5', 3n, 2n, 2n],
    ['2.4999', 2n, 2n, 2n],
    ['-2.5', -3n, -2n, -2n],
  ] as const)('%s → half_up %s, half_even %s, truncate %s', (value, halfUp, halfEven, truncate) => {
    expect(roundToBigInt(new D(value), 'half_up')).toBe(halfUp);
    expect(roundToBigInt(new D(value), 'half_even')).toBe(halfEven);
    expect(roundToBigInt(new D(value), 'truncate')).toBe(truncate);
  });
});
