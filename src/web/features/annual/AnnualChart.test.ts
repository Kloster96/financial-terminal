import { describe, expect, it } from 'vitest';
import { niceTicks } from './AnnualChart';

describe('niceTicks', () => {
  it('places gridlines on round values', () => {
    expect(niceTicks(27_600_000, 47_400_000)).toEqual([30_000_000, 35_000_000, 40_000_000, 45_000_000]);
    expect(niceTicks(-3_600_000, 48_600_000)).toEqual([0, 20_000_000, 40_000_000]);
  });
});
