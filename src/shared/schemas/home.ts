import { z } from 'zod';
import type { AnnualPeriodDto } from './annual';
import type { GoalDto } from './goals';
import { dateSchema } from './movements';

/** 01 patrimonial goals · 02 secondary goals · 03 annual evolution (spec §3–§6). */
export const HOME_MODULE_KEYS = ['patrimonial', 'secondary', 'annual'] as const;
export type HomeModuleKey = (typeof HOME_MODULE_KEYS)[number];
export interface HomeModule {
  key: HomeModuleKey;
  visible: boolean;
}

export const homeModulesSchema = z.object({
  modules: z
    .array(z.object({ key: z.enum(HOME_MODULE_KEYS), visible: z.boolean() }))
    .length(HOME_MODULE_KEYS.length)
    .refine((modules) => new Set(modules.map((m) => m.key)).size === HOME_MODULE_KEYS.length, 'Each module must appear exactly once'),
});

/** EUR has no rate source yet (§8.18). */
export const DASHBOARD_CURRENCIES = ['ARS', 'USD'] as const;
export type DashboardCurrency = (typeof DASHBOARD_CURRENCIES)[number];

export const dashboardQuerySchema = z
  .object({
    currency: z.enum(DASHBOARD_CURRENCIES).default('ARS'),
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    accountId: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must not be after to', path: ['to'] });
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

export interface PatrimonialGoalDto extends GoalDto {
  /** Capital, pending interest and pending loans; widths add up to the bar width (spec §4). */
  segments: { kind: 'capital' | 'pendingInterest' | 'pendingLoans'; amount: string; widthPercent: string }[];
}

export interface DashboardDto {
  currency: DashboardCurrency;
  generatedAt: string;
  /** The rate used for any conversion (shown on screen), or null if none exists. */
  rate: { type: 'oficial' | 'mep'; buy: string; date: string; stale: boolean } | null;
  /** Currencies left out of the totals because there is no rate for them. */
  excludedCurrencies: string[];
  /** The account the patrimony block and the period summary are limited to, if any. */
  scope: { accountId: string; accountName: string } | null;
  patrimony: { total: string; available: string; investments: string; pendingInterest: string; pendingLoans: string };
  /** Always in the base currency: past months are not revalued at today's rate. */
  year: { year: number; currency: string; initialCapital: string; growthAmount: string; growthPercent: string } | null;
  period: { from: string; to: string; income: string; expenses: string; net: string; converted: boolean };
  patrimonialGoals: PatrimonialGoalDto[];
  secondaryGoals: GoalDto[];
  annual: AnnualPeriodDto | null;
  modules: HomeModule[];
}
