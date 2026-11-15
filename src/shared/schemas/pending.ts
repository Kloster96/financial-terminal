import { z } from 'zod';
import { amountSchema, dateSchema } from './movements';
import type { RateDto, RateTypeName } from './rates';

const conceptSchema = z.string().trim().min(1).max(120);
const originSchema = z.string().trim().max(120).optional();

export const loanSchema = z.object({
  fromAccountId: z.uuid(),
  amount: amountSchema,
  concept: conceptSchema,
  bookedOn: dateSchema,
  expectedOn: dateSchema.optional(),
  origin: originSchema,
});

export const pendingInterestSchema = z.object({
  amount: amountSchema,
  concept: conceptSchema,
  bookedOn: dateSchema,
  expectedOn: dateSchema.optional(),
  origin: originSchema,
});

export const creditPendingSchema = z.object({ toAccountId: z.uuid(), creditedOn: dateSchema });
export const voidPendingSchema = z.object({ bookedOn: dateSchema });

export const PENDING_STATUS_FILTERS = ['pending', 'credited', 'cancelled', 'all'] as const;
export type PendingStatusFilter = (typeof PENDING_STATUS_FILTERS)[number];

export type LoanRequest = z.infer<typeof loanSchema>;
export type PendingInterestRequest = z.infer<typeof pendingInterestSchema>;
export type CreditPendingRequest = z.infer<typeof creditPendingSchema>;
export type VoidPendingRequest = z.infer<typeof voidPendingSchema>;

export interface PendingDto {
  id: string;
  kind: 'interest' | 'loan_return';
  concept: string;
  /** Decimal string. */
  amount: string;
  currency: string;
  status: 'pending' | 'credited' | 'cancelled';
  expectedOn: string | null;
  origin: string | null;
  creditedOn: string | null;
}

/** Patrimony breakdown (spec §3); each asset is counted exactly once. Decimal strings. */
export interface PatrimonyDto {
  currency: string;
  available: string;
  investments: string;
  pendingInterest: string;
  pendingLoans: string;
  total: string;
  /** Held but not in the totals because no rate exists (ADR 0017). */
  excludedCurrencies: string[];
  /** The dollar rate used for the totals, always shown with its date. */
  rate: (RateDto & { type: RateTypeName }) | null;
}
