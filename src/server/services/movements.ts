import {
  DomainError,
  fromMajor,
  isReversibleType,
  isZero,
  localDate,
  money,
  postExpense,
  postIncome,
  postCurrencyExchange,
  postOpeningBalance,
  postTransfer,
  reverseTransaction,
  toMajorString,
  type Account,
  type CurrencyCode,
} from '../../core';
import type {
  AccountDto,
  CreateAccountRequest,
  CreateCategoryRequest,
  IncomeExpenseRequest,
  MovementDto,
  MovementPage,
  ReverseRequest,
  TransferRequest,
  UpdateAccountRequest,
} from '../../shared/schemas/movements';
import type { ExchangeRequest } from '../../shared/schemas/rates';
import type { Database } from '../db/connection';
import {
  getAccountRecord,
  getSystemAccount,
  insertAccount,
  listCashAccountRecords,
  toCurrency,
  updateAccount as updateAccountRow,
} from '../db/repositories/accounts';
import { categoryExists, insertCategory } from '../db/repositories/categories';
import {
  accountBalances,
  findReversal,
  getTransaction,
  insertTransaction,
  listMovementRows,
  type MovementFilters,
} from '../db/repositories/ledger';
import { getSettings } from '../db/repositories/settings';
import { HttpError } from '../http/errors';
import { runOperation } from './operations';

const baseCurrency = (db: Database): CurrencyCode => toCurrency(getSettings(db).baseCurrency);

/** A cash account the user can move money with: it must exist and not be archived. */
export function activeCashAccount(db: Database, id: string): Account {
  const record = getAccountRecord(db, id);
  if (!record || record.account.kind !== 'cash') throw new DomainError('UNKNOWN_ACCOUNT', `Unknown account ${id}`);
  if (record.archivedAt) throw new HttpError(422, 'ACCOUNT_ARCHIVED', `Account ${id} is archived`);
  return record.account;
}

function requireCategory(db: Database, id: string | undefined): void {
  if (id !== undefined && !categoryExists(db, id)) throw new HttpError(422, 'UNKNOWN_CATEGORY', `Unknown category ${id}`);
}

const described = (description: string | undefined) => (description ? { description } : {});

export function listAccounts(db: Database): AccountDto[] {
  const balances = accountBalances(db);
  return listCashAccountRecords(db).map(({ account, name, institution, archivedAt }) => ({
    id: account.id,
    name,
    institution,
    currency: account.currency,
    balance: toMajorString(balances.get(account.id) ?? money(0n, account.currency)),
    archived: archivedAt !== null,
  }));
}

/** The account and its opening balance are created atomically; the account id is the operation id. */
export function createAccount(db: Database, opId: string, input: CreateAccountRequest) {
  return runOperation(db, { opId, kind: 'create_account', payload: input }, () => {
    const currency = input.currency ?? baseCurrency(db);
    const account = insertAccount(db, {
      id: opId,
      kind: 'cash',
      name: input.name,
      currency,
      ...(input.institution ? { institution: input.institution } : {}),
    });
    const opening = input.openingBalance !== undefined ? fromMajor(input.openingBalance, currency) : undefined;
    if (opening && !isZero(opening) && input.openingDate) {
      insertTransaction(
        db,
        postOpeningBalance({
          id: opId,
          bookedOn: localDate(input.openingDate),
          account,
          openingAccount: getSystemAccount(db, 'opening_balance', currency),
          amount: opening,
        }),
      );
    }
    return { id: opId };
  });
}

export function updateAccount(db: Database, id: string, input: UpdateAccountRequest, now: Date): AccountDto {
  const record = getAccountRecord(db, id);
  if (!record || record.account.kind !== 'cash') throw new HttpError(404, 'NOT_FOUND', `Unknown account ${id}`);
  let archivedAt: string | null | undefined;
  if (input.archived === true && !record.archivedAt) {
    const balance = accountBalances(db).get(id);
    if (balance && !isZero(balance)) throw new HttpError(422, 'ACCOUNT_NOT_EMPTY', `Account ${id} still has a balance`);
    archivedAt = now.toISOString();
  } else if (input.archived === false) {
    archivedAt = null;
  }
  updateAccountRow(db, id, {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.institution !== undefined ? { institution: input.institution } : {}),
    ...(archivedAt !== undefined ? { archivedAt } : {}),
  });
  return listAccounts(db).find((account) => account.id === id) as AccountDto;
}

export function createCategory(db: Database, opId: string, input: CreateCategoryRequest) {
  return runOperation(db, { opId, kind: 'create_category', payload: input }, () => {
    insertCategory(db, { id: opId, name: input.name, direction: input.direction });
    return { id: opId };
  });
}

export function recordIncomeOrExpense(db: Database, opId: string, type: 'income' | 'expense', input: IncomeExpenseRequest) {
  return runOperation(db, { opId, kind: type, payload: input }, () => {
    const account = activeCashAccount(db, input.accountId);
    requireCategory(db, input.categoryId);
    const amount = fromMajor(input.amount, account.currency);
    const context = { id: opId, bookedOn: localDate(input.bookedOn), ...described(input.description) };
    const tx =
      type === 'income'
        ? postIncome({ ...context, account, incomeAccount: getSystemAccount(db, 'general_income', account.currency), amount })
        : postExpense({ ...context, account, expenseAccount: getSystemAccount(db, 'general_expense', account.currency), amount });
    insertTransaction(db, tx, input.categoryId ? { categoryId: input.categoryId } : {});
    return { transactionId: opId };
  });
}

export function recordTransfer(db: Database, opId: string, input: TransferRequest) {
  return runOperation(db, { opId, kind: 'transfer', payload: input }, () => {
    const from = activeCashAccount(db, input.fromAccountId);
    const to = activeCashAccount(db, input.toAccountId);
    insertTransaction(
      db,
      postTransfer({ id: opId, bookedOn: localDate(input.bookedOn), ...described(input.description), from, to, amount: fromMajor(input.amount, from.currency) }),
    );
    return { transactionId: opId };
  });
}

/** Buying or selling dollars between own accounts: both real amounts are recorded (ADR 0017). */
export function recordExchange(db: Database, opId: string, input: ExchangeRequest) {
  return runOperation(db, { opId, kind: 'fx_exchange', payload: input }, () => {
    const from = activeCashAccount(db, input.fromAccountId);
    const to = activeCashAccount(db, input.toAccountId);
    insertTransaction(
      db,
      postCurrencyExchange({
        id: opId,
        bookedOn: localDate(input.bookedOn),
        ...described(input.description),
        from,
        to,
        fromAmount: fromMajor(input.fromAmount, from.currency),
        toAmount: fromMajor(input.toAmount, to.currency),
        fromConversion: getSystemAccount(db, 'fx_conversion', from.currency),
        toConversion: getSystemAccount(db, 'fx_conversion', to.currency),
      }),
    );
    return { transactionId: opId };
  });
}

/** Corrections never edit history (spec §9): they add the exact opposite movement. */
export function reverseMovement(db: Database, opId: string, transactionId: string, input: ReverseRequest) {
  return runOperation(db, { opId, kind: 'reverse', payload: { transactionId, ...input } }, () => {
    const original = getTransaction(db, transactionId);
    if (!original) throw new HttpError(404, 'NOT_FOUND', `Unknown transaction ${transactionId}`);
    const existing = findReversal(db, transactionId);
    const reversal = reverseTransaction(
      original,
      { id: opId, bookedOn: localDate(input.bookedOn), ...described(input.description) },
      existing ? [existing] : [],
    );
    insertTransaction(db, reversal);
    return { transactionId: opId };
  });
}

const ASSET_KINDS = new Set(['cash', 'investment', 'receivable']);
const abs = (value: bigint): bigint => (value < 0n ? -value : value);

export function listMovements(db: Database, filters: MovementFilters): MovementPage {
  const { rows, lines } = listMovementRows(db, filters);
  const movements = rows.slice(0, filters.limit).map((row): MovementDto => {
    const own = lines.filter((line) => line.transaction_id === row.id);
    const assets = own.filter((line) => ASSET_KINDS.has(line.account_kind));
    const outgoing = assets.find((line) => line.amount_minor < 0n);
    const incoming = assets.find((line) => line.amount_minor > 0n);
    // A currency exchange touches two currencies: its lines must never be added together.
    const exchange = new Set(assets.map((line) => line.currency)).size > 1 && outgoing && incoming;
    const currency = toCurrency((exchange ? outgoing.currency : own[0]?.currency) ?? 'ARS');
    const largest = exchange
      ? abs(outgoing.amount_minor)
      : own.reduce((max, line) => (abs(line.amount_minor) > max ? abs(line.amount_minor) : max), 0n);
    const effect = exchange ? 0n : assets.reduce((sum, line) => sum + line.amount_minor, 0n);
    return {
      id: row.id,
      type: row.type,
      bookedOn: row.booked_on,
      description: row.description,
      category: row.category,
      currency,
      amount: toMajorString(money(largest, currency)),
      patrimonyEffect: toMajorString(money(effect, currency)),
      counterAmount: exchange ? toMajorString(money(incoming.amount_minor, toCurrency(incoming.currency))) : null,
      counterCurrency: exchange ? incoming.currency : null,
      from: assets.find((line) => line.amount_minor < 0n)?.account_name ?? null,
      to: assets.find((line) => line.amount_minor > 0n)?.account_name ?? null,
      reversesId: row.reverses_id,
      reversedById: row.reversed_by,
      reversible: isReversibleType(row.type) && row.reversed_by === null,
    };
  });
  return { movements, hasMore: rows.length > filters.limit };
}
