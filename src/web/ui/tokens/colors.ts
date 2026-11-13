import { isGoalColorKey, type GoalColorKey } from '../../../shared/goals';

/** Mandatory palette (spec §2). Do not change without authorization. */
export const SURFACES = {
  background: '#080D0B',
  panel: '#0B100E',
} as const;

/** Progress status (spec §4): reserved for progress bars. */
export const STATUS_COLORS = {
  red: '#FF5B5B',
  yellow: '#FFD34E',
  green: '#00F58A',
  cyan: '#00E5FF',
} as const;

/** Patrimony composition (spec §4, §8): reserved for pending-money segments. */
export const COMPOSITION_COLORS = {
  pendingInterest: '#BF80FF',
  pendingLoans: '#D6A0FF',
} as const;

/**
 * Goal identity colors (ADR 0016). Chosen by search: each is ΔE2000 ≥ 22 from every reserved color,
 * ≥ 23 from the others, and ≥ 3.5:1 on panels. colors.test.ts enforces the rules for any change.
 */
export const GOAL_COLORS: Record<GoalColorKey, string> = {
  ocean: '#207AB6',
  sage: '#508670',
  olive: '#87A630',
  bronze: '#867450',
  sand: '#CDB7AC',
  orange: '#EC8713',
  magenta: '#C61089',
};

export const NEUTRAL_GOAL_COLOR = '#8E9A94';

export const goalColor = (key: string | null): string => (key && isGoalColorKey(key) ? GOAL_COLORS[key] : NEUTRAL_GOAL_COLOR);
