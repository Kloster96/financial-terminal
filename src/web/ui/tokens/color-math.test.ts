import { describe, expect, it } from 'vitest';
import { contrastRatio, deltaE2000, hexToLab } from './color-math';

describe('deltaE2000', () => {
  // Reference pairs from Sharma, Wu & Dalal (2005), "The CIEDE2000 Color-Difference Formula".
  it.each([
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.263],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[90.9257, -0.5406, -0.9208], [88.6381, -0.8985, -0.7239], 1.5381],
  ] as const)('matches the reference value for %j vs %j', (lab1, lab2, expected) => {
    expect(deltaE2000([...lab1], [...lab2])).toBeCloseTo(expected, 4);
  });
});

describe('hexToLab', () => {
  it('converts sRGB to CIELAB (D65)', () => {
    const [l, a, b] = hexToLab('#FFFFFF');
    expect(l).toBeCloseTo(100, 2);
    expect(a).toBeCloseTo(0, 2);
    expect(b).toBeCloseTo(0, 2);
    expect(hexToLab('#000000')[0]).toBeCloseTo(0, 5);
  });

  it('rejects malformed colors', () => {
    expect(() => hexToLab('red')).toThrow(/hex/);
  });
});

describe('contrastRatio', () => {
  it('follows WCAG 2.x', () => {
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#123456', '#123456')).toBeCloseTo(1, 5);
  });
});
