import { z } from 'zod';
import { amountSchema, dateSchema } from './movements';

export const rateTypeSchema = z.enum(['oficial', 'mep']);
export type RateTypeName = z.infer<typeof rateTypeSchema>;

const rateValue = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,6})?$/, 'Expected a positive rate')
  .refine((rate) => /[1-9]/.test(rate), 'A rate of zero would break every conversion');

export const manualRateSchema = z.object({
  rateType: rateTypeSchema,
  buy: rateValue,
  sell: rateValue.optional(),
  rateDate: dateSchema,
});
export const displayRateTypeSchema = z.object({ rateType: rateTypeSchema });

export const exchangeSchema = z.object({
  fromAccountId: z.uuid(),
  toAccountId: z.uuid(),
  fromAmount: amountSchema,
  toAmount: amountSchema,
  bookedOn: dateSchema,
  description: z.string().trim().max(280).optional(),
});

export type ManualRateRequest = z.infer<typeof manualRateSchema>;
export type ExchangeRequest = z.infer<typeof exchangeSchema>;

export interface RateDto {
  buy: string;
  sell: string | null;
  date: string;
  source: 'api' | 'manual';
  /** Older than 3 days: shown with a warning (ADR 0017). */
  stale: boolean;
}

export interface RatesDto {
  displayRateType: RateTypeName;
  oficial: RateDto | null;
  mep: RateDto | null;
}
