import { z } from 'zod';
import type { GoalProgressDto } from './goals';
import { amountSchema } from './movements';

/** What the user types, e.g. "50" for +50 %. The core rejects -100 % or less. */
const percentSchema = z.string().regex(/^-?\d{1,6}(?:\.\d{1,4})?$/);

export const createAnnualPeriodSchema = z.object({
  year: z.number().int().min(2000).max(2200),
  initialCapital: amountSchema,
  targetGrowthPercent: percentSchema,
});

export const updateAnnualPeriodSchema = z.object({
  initialCapital: amountSchema.optional(),
  targetGrowthPercent: percentSchema.optional(),
});

export type CreateAnnualPeriodRequest = z.infer<typeof createAnnualPeriodSchema>;
export type UpdateAnnualPeriodRequest = z.infer<typeof updateAnnualPeriodSchema>;

export interface AnnualSnapshotDto {
  /** First day of the month; the value is the patrimony at the end of that month. */
  month: string;
  patrimony: string;
}

/** Nominal growth (not inflation-adjusted), always against the initial capital of the year (spec §6). */
export interface AnnualPeriodDto {
  year: number;
  status: 'open' | 'closed';
  currency: string;
  initialCapital: string;
  targetGrowthPercent: string;
  targetPatrimony: string;
  /** Patrimony today while open; the closing patrimony once closed. */
  current: string;
  growthAmount: string;
  growthPercent: string;
  differenceVsTarget: string;
  progress: GoalProgressDto;
  closedAt: string | null;
  snapshots: AnnualSnapshotDto[];
}

export interface AnnualListingDto {
  /** Newest year first. */
  periods: AnnualPeriodDto[];
  /** Prefill for the current year when it has no period yet: the previous closing, or today's patrimony. */
  suggestion: { year: number; initialCapital: string } | null;
  /** First closed month whose snapshot no longer matches the ledger (a backdated movement), or null. */
  staleFrom: string | null;
}

export const recalculateSnapshotsSchema = z.object({ fromMonth: z.iso.date() });
export type RecalculateSnapshotsRequest = z.infer<typeof recalculateSnapshotsSchema>;
