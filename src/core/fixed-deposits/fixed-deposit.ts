import { DomainError } from '../errors';
import { createTransaction, netLines } from '../ledger/ledger';
import { postBetween, requireCurrency, requireKind } from '../ledger/postings';
import type { Account, Transaction, TransactionLine } from '../ledger/types';
import { add, assertSameCurrency, isNegative, isZero, negate, subtract, zero, type Money } from '../money/money';
import type { RoundingMode } from '../money/rounding';
import { newPending, type PendingReceivable } from '../pending/pending';
import { compareDates, type LocalDate } from '../time/local-date';
import { calculateSimpleInterest, maturityDate, type DayCountBasis } from './interest';

export type FixedDepositStatus = 'active' | 'matured' | 'renewed' | 'cancelled';
export type RenewalMode = 'principal' | 'principal_plus_interest';

export interface FixedDeposit {
  readonly id: string;
  /** Ledger account (kind investment) that holds the principal. */
  readonly accountId: string;
  readonly institution: string;
  readonly principal: Money;
  readonly tna: string;
  readonly termDays: number;
  readonly dayCountBasis: DayCountBasis;
  readonly rounding: RoundingMode;
  readonly constitutedOn: LocalDate;
  readonly maturesOn: LocalDate;
  /** Shown on the deposit card only: it is NOT part of the patrimony until maturity. */
  readonly estimatedInterest: Money;
  readonly status: FixedDepositStatus;
  readonly constitutionTxId: string;
  readonly renewedFromId?: string;
  readonly closingTxId?: string;
}

export interface FixedDepositTerms {
  readonly institution: string;
  readonly principal: Money;
  readonly tna: string;
  readonly termDays: number;
  readonly dayCountBasis?: DayCountBasis;
  readonly rounding?: RoundingMode;
}

function buildDeposit(
  input: FixedDepositTerms & {
    readonly depositId: string;
    readonly investmentAccount: Account;
    readonly constitutedOn: LocalDate;
    readonly constitutionTxId: string;
    readonly renewedFromId?: string;
  },
): FixedDeposit {
  const dayCountBasis = input.dayCountBasis ?? 365;
  const rounding = input.rounding ?? 'half_up';
  return Object.freeze({
    id: input.depositId,
    accountId: input.investmentAccount.id,
    institution: input.institution,
    principal: input.principal,
    tna: input.tna,
    termDays: input.termDays,
    dayCountBasis,
    rounding,
    constitutedOn: input.constitutedOn,
    maturesOn: maturityDate(input.constitutedOn, input.termDays),
    estimatedInterest: calculateSimpleInterest({
      principal: input.principal,
      tna: input.tna,
      termDays: input.termDays,
      dayCountBasis,
      rounding,
    }),
    status: 'active' as const,
    constitutionTxId: input.constitutionTxId,
    ...(input.renewedFromId !== undefined ? { renewedFromId: input.renewedFromId } : {}),
  });
}

function assertMaturable(deposit: FixedDeposit, bookedOn: LocalDate): void {
  if (deposit.status !== 'active') {
    throw new DomainError('FD_NOT_ACTIVE', `Fixed deposit ${deposit.id} is ${deposit.status}`);
  }
  if (compareDates(bookedOn, deposit.maturesOn) < 0) {
    throw new DomainError('FD_NOT_MATURED', `Fixed deposit ${deposit.id} matures on ${deposit.maturesOn}`);
  }
}

function requireDepositAccount(deposit: FixedDeposit, account: Account): void {
  requireKind(account, 'investment');
  if (account.id !== deposit.accountId) {
    throw new DomainError('INVALID_ACCOUNT_KIND', `Account ${account.id} does not hold fixed deposit ${deposit.id}`);
  }
}

/** Lines built by hand skip postBetween, so every touched account is checked explicitly. */
function requireDepositCurrency(deposit: FixedDeposit, accounts: readonly Account[]): void {
  for (const account of accounts) requireCurrency(account, deposit.principal);
}

function resolveInterest(deposit: FixedDeposit, actualInterest: Money | undefined): Money {
  const interest = actualInterest ?? deposit.estimatedInterest;
  assertSameCurrency(deposit.principal, interest);
  if (isNegative(interest)) {
    throw new DomainError('INVALID_AMOUNT', 'Interest cannot be negative');
  }
  return interest;
}

export function constituteFixedDeposit(
  input: FixedDepositTerms & {
    readonly depositId: string;
    readonly txId: string;
    readonly constitutedOn: LocalDate;
    readonly from: Account;
    readonly investmentAccount: Account;
    readonly description?: string;
  },
): { deposit: FixedDeposit; transaction: Transaction } {
  requireKind(input.from, 'cash');
  requireKind(input.investmentAccount, 'investment');
  const deposit = buildDeposit({ ...input, constitutionTxId: input.txId });
  const transaction = postBetween(
    {
      id: input.txId,
      bookedOn: input.constitutedOn,
      ...(input.description !== undefined ? { description: input.description } : {}),
    },
    'fd_constitution',
    { debit: input.investmentAccount, credit: input.from, amount: input.principal },
  );
  return { deposit, transaction };
}

export type MaturitySettlement =
  | { readonly kind: 'credited'; readonly actualInterest?: Money }
  | {
      readonly kind: 'pending';
      readonly pendingId: string;
      readonly concept: string;
      readonly receivable: Account;
      readonly actualInterest?: Money;
      readonly expectedOn?: LocalDate;
    };

/** The interest enters the patrimony here, either as cash or as pending interest. */
export function matureFixedDeposit(
  deposit: FixedDeposit,
  input: {
    readonly txId: string;
    readonly bookedOn: LocalDate;
    readonly to: Account;
    readonly investmentAccount: Account;
    readonly interestIncome: Account;
    readonly settlement: MaturitySettlement;
  },
): { deposit: FixedDeposit; transaction: Transaction; pending?: PendingReceivable } {
  assertMaturable(deposit, input.bookedOn);
  requireDepositAccount(deposit, input.investmentAccount);
  requireKind(input.to, 'cash');
  requireKind(input.interestIncome, 'income', 'interest_income');
  requireDepositCurrency(deposit, [input.investmentAccount, input.to, input.interestIncome]);
  const { settlement } = input;
  const interest = resolveInterest(deposit, settlement.actualInterest);

  const lines: TransactionLine[] = [{ accountId: input.investmentAccount.id, amount: negate(deposit.principal) }];
  let pending: PendingReceivable | undefined;
  if (settlement.kind === 'credited') {
    lines.push({ accountId: input.to.id, amount: add(deposit.principal, interest) });
  } else {
    requireKind(settlement.receivable, 'receivable', 'pending_interest');
    requireDepositCurrency(deposit, [settlement.receivable]);
    if (isZero(interest)) {
      throw new DomainError('INVALID_AMOUNT', 'A zero interest cannot be left as pending');
    }
    lines.push({ accountId: input.to.id, amount: deposit.principal });
    lines.push({ accountId: settlement.receivable.id, amount: interest });
    pending = newPending('interest', {
      pendingId: settlement.pendingId,
      txId: input.txId,
      bookedOn: input.bookedOn,
      concept: settlement.concept,
      amount: interest,
      ...(settlement.expectedOn !== undefined ? { expectedOn: settlement.expectedOn } : {}),
    });
  }
  lines.push({ accountId: input.interestIncome.id, amount: negate(interest) });

  const transaction = createTransaction({
    id: input.txId,
    type: 'fd_maturity',
    bookedOn: input.bookedOn,
    lines: netLines(lines),
  });
  const matured = Object.freeze({ ...deposit, status: 'matured' as const, closingTxId: input.txId });
  return pending ? { deposit: matured, transaction, pending } : { deposit: matured, transaction };
}

/** Closes the matured deposit and opens a new one linked to it, in a single transaction. */
export function renewFixedDeposit(
  deposit: FixedDeposit,
  input: {
    readonly txId: string;
    readonly newDepositId: string;
    readonly bookedOn: LocalDate;
    readonly mode: RenewalMode;
    readonly oldInvestmentAccount: Account;
    readonly newInvestmentAccount: Account;
    readonly interestIncome: Account;
    readonly cash?: Account;
    readonly extraContribution?: Money;
    readonly actualInterest?: Money;
    readonly tna?: string;
    readonly termDays?: number;
  },
): { closed: FixedDeposit; renewed: FixedDeposit; transaction: Transaction } {
  assertMaturable(deposit, input.bookedOn);
  requireDepositAccount(deposit, input.oldInvestmentAccount);
  requireKind(input.newInvestmentAccount, 'investment');
  if (input.newInvestmentAccount.id === input.oldInvestmentAccount.id) {
    throw new DomainError('SAME_ACCOUNT', 'The renewed deposit needs its own investment account');
  }
  requireKind(input.interestIncome, 'income', 'interest_income');
  requireDepositCurrency(deposit, [input.oldInvestmentAccount, input.newInvestmentAccount, input.interestIncome]);

  const currency = deposit.principal.currency;
  const interest = resolveInterest(deposit, input.actualInterest);
  const extra = input.extraContribution ?? zero(currency);
  if (isNegative(extra)) {
    throw new DomainError('INVALID_AMOUNT', 'Extra contribution cannot be negative');
  }
  const reinvestedInterest = input.mode === 'principal_plus_interest' ? interest : zero(currency);
  const newPrincipal = add(add(deposit.principal, reinvestedInterest), extra);
  const cashDelta = subtract(subtract(interest, reinvestedInterest), extra);

  const lines: TransactionLine[] = [
    { accountId: input.oldInvestmentAccount.id, amount: negate(deposit.principal) },
    { accountId: input.newInvestmentAccount.id, amount: newPrincipal },
    { accountId: input.interestIncome.id, amount: negate(interest) },
  ];
  if (!isZero(cashDelta)) {
    if (!input.cash) {
      throw new DomainError('MISSING_ACCOUNT', 'A cash account is required to withdraw interest or add funds');
    }
    requireKind(input.cash, 'cash');
    requireDepositCurrency(deposit, [input.cash]);
    lines.push({ accountId: input.cash.id, amount: cashDelta });
  }

  const transaction = createTransaction({
    id: input.txId,
    type: 'fd_renewal',
    bookedOn: input.bookedOn,
    lines: netLines(lines),
  });
  const renewed = buildDeposit({
    depositId: input.newDepositId,
    investmentAccount: input.newInvestmentAccount,
    constitutedOn: input.bookedOn,
    constitutionTxId: input.txId,
    renewedFromId: deposit.id,
    institution: deposit.institution,
    principal: newPrincipal,
    tna: input.tna ?? deposit.tna,
    termDays: input.termDays ?? deposit.termDays,
    dayCountBasis: deposit.dayCountBasis,
    rounding: deposit.rounding,
  });
  const closed = Object.freeze({ ...deposit, status: 'renewed' as const, closingTxId: input.txId });
  return { closed, renewed, transaction };
}
