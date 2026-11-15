import { z } from 'zod';
import { GOAL_COLOR_KEYS, GOAL_ICON_KEYS } from '../goals';
import { amountSchema, dateSchema } from './movements';

/** total = patrimony target (module 01) · monthly = recurring saving · purchase = one-off (module 02). */
export const GOAL_KINDS = ['total', 'monthly', 'purchase'] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];

const nameSchema = z.string().trim().min(1).max(80);
const colorKeySchema = z.enum(GOAL_COLOR_KEYS);
const iconSchema = z.enum(GOAL_ICON_KEYS);
const datesInOrder = (v: { startsOn?: string | null | undefined; endsOn?: string | null | undefined }) =>
  !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn;

export const createGoalSchema = z
  .object({
    kind: z.enum(GOAL_KINDS),
    name: nameSchema,
    target: amountSchema,
    startsOn: dateSchema.optional(),
    endsOn: dateSchema.optional(),
    colorKey: colorKeySchema.optional(),
    icon: iconSchema.optional(),
  })
  .refine(datesInOrder, { message: 'endsOn must not be before startsOn', path: ['endsOn'] });

export const updateGoalSchema = z
  .object({
    name: nameSchema.optional(),
    target: amountSchema.optional(),
    startsOn: dateSchema.nullable().optional(),
    endsOn: dateSchema.nullable().optional(),
    colorKey: colorKeySchema.nullable().optional(),
    icon: iconSchema.nullable().optional(),
  })
  .refine(datesInOrder, { message: 'endsOn must not be before startsOn', path: ['endsOn'] });

export const reorderGoalsSchema = z.object({ ids: z.array(z.uuid()).min(1).max(200) });
export const contributionSchema = z.object({ amount: amountSchema, contributedOn: dateSchema, note: z.string().trim().max(200).optional() });
export const goalBarColorSchema = z.object({ mode: z.enum(['status', 'goal']) });

export type CreateGoalRequest = z.infer<typeof createGoalSchema>;
export type UpdateGoalRequest = z.infer<typeof updateGoalSchema>;
export type ContributionRequest = z.infer<typeof contributionSchema>;

export interface GoalProgressDto {
  current: string;
  /** Real percentage, may exceed 100 (spec §4). */
  percent: string;
  /** Visual width, capped at 100. */
  barPercent: string;
  band: 'red' | 'yellow' | 'green' | 'cyan';
  missing: string;
  surplus: string;
}

export interface GoalPeriodDto {
  id: string;
  start: string;
  /** null = open-ended. */
  end: string | null;
  status: 'open' | 'closed';
}

export interface GoalDto {
  id: string;
  kind: GoalKind;
  name: string;
  target: string;
  currency: string;
  startsOn: string | null;
  endsOn: string | null;
  colorKey: string | null;
  icon: string | null;
  archived: boolean;
  sortOrder: number;
  /** Current period for monthly and purchase goals; null for total goals. */
  period: GoalPeriodDto | null;
  progress: GoalProgressDto;
}

export interface GoalHistoryDto {
  periods: (GoalPeriodDto & { target: string; progress: GoalProgressDto })[];
}

export interface ContributionDto {
  id: string;
  amount: string;
  contributedOn: string;
  note: string | null;
  source: 'manual' | 'transaction' | 'reversal';
  reversible: boolean;
}
