import { z } from 'zod';

/** Positive amount in major units as typed by the user: up to 15 integer digits and 2 decimals. */
export const amountSchema = z.string().regex(/^\d{1,15}(\.\d{1,2})?$/, 'Expected a positive amount with up to 2 decimals');
/** Calendar date; the Finance Core rejects impossible dates such as 2026-02-30. */
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const idSchema = z.uuid();
const nameSchema = z.string().trim().min(1).max(80);
const descriptionSchema = z.string().trim().max(280);

export const createAccountSchema = z
  .object({
    name: nameSchema,
    institution: z.string().trim().max(80).optional(),
    /** Pesos or dollars (ADR 0017); defaults to the base currency. */
    currency: z.enum(['ARS', 'USD']).optional(),
    openingBalance: amountSchema.optional(),
    openingDate: dateSchema.optional(),
  })
  .refine((v) => v.openingBalance === undefined || v.openingDate !== undefined, {
    message: 'openingDate is required with openingBalance',
    path: ['openingDate'],
  });

export const updateAccountSchema = z.object({
  name: nameSchema.optional(),
  institution: z.string().trim().max(80).nullable().optional(),
  archived: z.boolean().optional(),
});

export const createCategorySchema = z.object({ name: z.string().trim().min(1).max(60), direction: z.enum(['income', 'expense', 'neutral']) });

export const incomeExpenseSchema = z.object({
  accountId: idSchema,
  amount: amountSchema,
  bookedOn: dateSchema,
  description: descriptionSchema.optional(),
  categoryId: idSchema.optional(),
});

export const transferSchema = z.object({
  fromAccountId: idSchema,
  toAccountId: idSchema,
  amount: amountSchema,
  bookedOn: dateSchema,
  description: descriptionSchema.optional(),
});

export const reverseSchema = z.object({ bookedOn: dateSchema, description: descriptionSchema.optional() });

export type CreateAccountRequest = z.infer<typeof createAccountSchema>;
export type UpdateAccountRequest = z.infer<typeof updateAccountSchema>;
export type CreateCategoryRequest = z.infer<typeof createCategorySchema>;
export type IncomeExpenseRequest = z.infer<typeof incomeExpenseSchema>;
export type TransferRequest = z.infer<typeof transferSchema>;
export type ReverseRequest = z.infer<typeof reverseSchema>;

/** Movement types the user can register directly in v1. */
export const MOVEMENT_TYPES = ['opening_balance', 'income', 'expense', 'transfer', 'fx_exchange', 'loan_out', 'pending_recognition', 'pending_credit', 'reversal'] as const;

export interface AccountDto {
  id: string;
  name: string;
  institution: string | null;
  currency: string;
  /** Decimal string, e.g. "1199999.50". */
  balance: string;
  archived: boolean;
}

export interface CategoryDto {
  id: string;
  name: string;
  direction: 'income' | 'expense' | 'neutral';
}

export interface MovementDto {
  id: string;
  type: string;
  bookedOn: string;
  description: string;
  category: string | null;
  currency: string;
  /** Absolute size of the movement. */
  amount: string;
  /** Change in patrimony: + income, − expense, 0 transfer or currency exchange. */
  patrimonyEffect: string;
  /** For a currency exchange: what was received, in its own currency. */
  counterAmount: string | null;
  counterCurrency: string | null;
  from: string | null;
  to: string | null;
  reversesId: string | null;
  reversedById: string | null;
  reversible: boolean;
}

export interface MovementPage {
  movements: MovementDto[];
  hasMore: boolean;
}
