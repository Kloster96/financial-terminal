import type { Account } from '../ledger/types';
import { fromMajor, type Money } from '../money/money';
import { localDate, type LocalDate } from '../time/local-date';

export const ars = (major: string): Money => fromMajor(major, 'ARS');
export const d = (value: string): LocalDate => localDate(value);

export const accounts = {
  galicia: { id: 'acc-galicia', kind: 'cash', currency: 'ARS' },
  mercadoPago: { id: 'acc-mp', kind: 'cash', currency: 'ARS' },
  usdCash: { id: 'acc-usd', kind: 'cash', currency: 'USD' },
  opening: { id: 'acc-opening', kind: 'equity', currency: 'ARS', systemRole: 'opening_balance' },
  income: { id: 'acc-income', kind: 'income', currency: 'ARS', systemRole: 'general_income' },
  interestIncome: { id: 'acc-interest-income', kind: 'income', currency: 'ARS', systemRole: 'interest_income' },
  expense: { id: 'acc-expense', kind: 'expense', currency: 'ARS', systemRole: 'general_expense' },
  pendingInterest: { id: 'acc-pending-interest', kind: 'receivable', currency: 'ARS', systemRole: 'pending_interest' },
  pendingLoans: { id: 'acc-pending-loans', kind: 'receivable', currency: 'ARS', systemRole: 'pending_loan_return' },
  fdNacion: { id: 'acc-fd-nacion', kind: 'investment', currency: 'ARS' },
  fdNacionRenewed: { id: 'acc-fd-nacion-2', kind: 'investment', currency: 'ARS' },
} as const satisfies Record<string, Account>;

export const allAccounts: readonly Account[] = Object.values(accounts);
