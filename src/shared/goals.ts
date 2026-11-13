// Keys stored in financial_goals.color_key / icon (ADR 0016). The web app maps them to colors and
// icons; the server validates against these lists. Removing a key makes old goals render neutral.

export const GOAL_COLOR_KEYS = ['ocean', 'sage', 'olive', 'bronze', 'sand', 'orange', 'magenta'] as const;
export type GoalColorKey = (typeof GOAL_COLOR_KEYS)[number];

export const GOAL_ICON_KEYS = [
  'target',
  'piggy-bank',
  'house',
  'car',
  'plane',
  'graduation-cap',
  'heart',
  'gift',
  'briefcase',
  'landmark',
  'wallet',
  'shield',
  'trending-up',
  'baby',
  'laptop',
  'umbrella',
] as const;
export type GoalIconKey = (typeof GOAL_ICON_KEYS)[number];

export const isGoalColorKey = (value: string): value is GoalColorKey => (GOAL_COLOR_KEYS as readonly string[]).includes(value);
export const isGoalIconKey = (value: string): value is GoalIconKey => (GOAL_ICON_KEYS as readonly string[]).includes(value);
