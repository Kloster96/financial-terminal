import { describe, expect, it } from 'vitest';
import { GOAL_COLOR_KEYS } from '../../../shared/goals';
import { contrastRatio, deltaE2000, hexToLab } from './color-math';
import { COMPOSITION_COLORS, GOAL_COLORS, NEUTRAL_GOAL_COLOR, STATUS_COLORS, SURFACES, goalColor } from './colors';

const reserved = { ...STATUS_COLORS, ...COMPOSITION_COLORS };
const goalEntries = Object.entries(GOAL_COLORS);

// ADR 0016: a goal's identity color must never be mistaken for a status or composition color.
describe('goal palette', () => {
  it('has exactly one color per shared goal color key', () => {
    expect(Object.keys(GOAL_COLORS).sort()).toEqual([...GOAL_COLOR_KEYS].sort());
  });

  it.each(goalEntries)('%s (%s) is perceptually distinct from every reserved color (ΔE2000 ≥ 20)', (_key, hex) => {
    for (const [name, reservedHex] of Object.entries(reserved)) {
      expect(deltaE2000(hexToLab(hex), hexToLab(reservedHex)), `vs ${name}`).toBeGreaterThanOrEqual(20);
    }
  });

  it.each(goalEntries)('%s (%s) has at least 3:1 contrast on panels (WCAG 1.4.11)', (_key, hex) => {
    expect(contrastRatio(hex, SURFACES.panel)).toBeGreaterThanOrEqual(3);
  });

  it('keeps goal colors distinct from each other (ΔE2000 ≥ 20)', () => {
    for (const [i, [keyA, a]] of goalEntries.entries()) {
      for (const [keyB, b] of goalEntries.slice(i + 1)) {
        expect(deltaE2000(hexToLab(a), hexToLab(b)), `${keyA} vs ${keyB}`).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it('falls back to the neutral color for missing or unknown keys', () => {
    expect(goalColor(null)).toBe(NEUTRAL_GOAL_COLOR);
    expect(goalColor('retired-color')).toBe(NEUTRAL_GOAL_COLOR);
    expect(goalColor('ocean')).toBe(GOAL_COLORS.ocean);
  });
});

describe('spec colors', () => {
  it('match the mandatory palette of the spec (§2)', () => {
    expect(SURFACES).toMatchObject({ background: '#080D0B', panel: '#0B100E' });
    expect(STATUS_COLORS).toEqual({ red: '#FF5B5B', yellow: '#FFD34E', green: '#00F58A', cyan: '#00E5FF' });
    expect(COMPOSITION_COLORS).toEqual({ pendingInterest: '#BF80FF', pendingLoans: '#D6A0FF' });
  });
});
