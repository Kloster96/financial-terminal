import {
  buildPatrimonialBar,
  computePatrimony,
  convertMoney,
  endOfMonth,
  fromMajor,
  invertRate,
  money,
  startOfMonth,
  sum,
  toLocalDate,
  toMajorString,
  type ConversionRate,
  type CurrencyCode,
  type Money,
} from '../../core';
import type { AnnualPeriodDto } from '../../shared/schemas/annual';
import type { GoalDto, GoalProgressDto } from '../../shared/schemas/goals';
import type { DashboardDto, DashboardQuery, PatrimonialGoalDto } from '../../shared/schemas/home';
import type { Database } from '../db/connection';
import { getAccountRecord, listAccounts, toCurrency, type AccountRecord } from '../db/repositories/accounts';
import { accountBalances, periodFlows } from '../db/repositories/ledger';
import { getSettings, homeModules } from '../db/repositories/settings';
import { HttpError } from '../http/errors';
import { listAnnual } from './annual';
import { listGoalDtos } from './goals';
import { patrimonySummary } from './pending';
import { displayConversion } from './rates';

/**
 * Converts the figures of the home screen to the chosen currency. Everything is computed in the
 * base currency (where goals live) and only amounts are converted; percentages stay as computed.
 */
function viewConverter(base: CurrencyCode, view: CurrencyCode, usdToArs: ConversionRate | undefined) {
  const rates: ConversionRate[] = usdToArs ? [usdToArs, { from: 'ARS', to: 'USD', rate: invertRate(usdToArs.rate) }] : [];
  const toView = (amount: Money): Money => {
    if (amount.currency === view) return amount;
    const rate = rates.find((r) => r.from === amount.currency && r.to === view);
    if (!rate) throw new HttpError(422, 'NO_RATE', `No rate to show ${amount.currency} in ${view}`);
    return convertMoney(amount, rate);
  };
  const text = (major: string) => toMajorString(toView(fromMajor(major, base)));
  return { rates, toView, text };
}

export function dashboard(db: Database, now: Date, query: DashboardQuery): DashboardDto {
  const settings = getSettings(db);
  const base = toCurrency(settings.baseCurrency);
  const view = query.currency as CurrencyCode;
  const display = displayConversion(db, now);
  if (view !== base && !display) throw new HttpError(422, 'NO_RATE', `There is no dollar rate to show amounts in ${view}`);
  const { rates, toView, text } = viewConverter(base, view, display?.conversion);
  const progress = (p: GoalProgressDto): GoalProgressDto => ({ ...p, current: text(p.current), missing: text(p.missing), surplus: text(p.surplus) });
  const goal = (g: GoalDto): GoalDto => ({ ...g, currency: view, target: text(g.target), progress: progress(g.progress) });

  // Patrimonio Global: the whole patrimony, or one account, computed directly in the view currency.
  const accounts = listAccounts(db);
  const scoped = query.accountId ? accounts.find((a) => a.id === query.accountId) : undefined;
  if (query.accountId && !scoped) throw new HttpError(404, 'NOT_FOUND', `Unknown account ${query.accountId}`);
  const block = computePatrimony(scoped ? [scoped] : accounts, accountBalances(db), view, rates);

  // Modules always measure against the whole patrimony, in the base currency.
  const total = patrimonySummary(db, now).summary;
  const goals = listGoalDtos(db, now, false);
  const patrimonialGoals: PatrimonialGoalDto[] = goals
    .filter((g) => g.kind === 'total')
    .map((g) => {
      const bar = buildPatrimonialBar(fromMajor(g.target, base), total);
      return {
        ...goal(g),
        segments: bar.segments.map((s) => ({ kind: s.kind, amount: toMajorString(toView(s.amount)), widthPercent: s.widthPercent.toFixed(2) })),
      };
    });

  const today = toLocalDate(now, settings.timezone);
  const listing = listAnnual(db, now);
  const current = listing.periods.find((p) => p.year === Number(today.slice(0, 4)));
  const annual: AnnualPeriodDto | null = current
    ? {
        ...current,
        currency: view,
        initialCapital: text(current.initialCapital),
        targetPatrimony: text(current.targetPatrimony),
        current: text(current.current),
        growthAmount: text(current.growthAmount),
        differenceVsTarget: text(current.differenceVsTarget),
        progress: progress(current.progress),
        snapshots: current.snapshots.map((s) => ({ ...s, patrimony: text(s.patrimony) })),
      }
    : null;

  // Resumen del período: income and expenses converted to the view currency.
  const from = query.from ?? startOfMonth(today);
  const to = query.to ?? endOfMonth(today);
  const flows = periodFlows(db, from, to, scoped?.id);
  const flowTotal = (kind: 'income' | 'expense') =>
    sum(
      flows.filter((f) => f.kind === kind).map((f) => toView(money(kind === 'income' ? -f.totalMinor : f.totalMinor, toCurrency(f.currency)))),
      view,
    );
  const income = flowTotal('income');
  const expenses = flowTotal('expense');

  return {
    currency: view as DashboardDto['currency'],
    generatedAt: now.toISOString(),
    rate: display ? { type: display.type, buy: display.rate.buy, date: display.rate.date, stale: display.rate.stale } : null,
    excludedCurrencies: [...block.excludedCurrencies],
    scope: scoped ? { accountId: scoped.id, accountName: (getAccountRecord(db, scoped.id) as AccountRecord).name } : null,
    patrimony: {
      total: toMajorString(block.total),
      available: toMajorString(block.available),
      investments: toMajorString(block.investments),
      pendingInterest: toMajorString(block.pendingInterest),
      pendingLoans: toMajorString(block.pendingLoans),
    },
    year: annual ? { year: annual.year, initialCapital: annual.initialCapital, growthAmount: annual.growthAmount, growthPercent: annual.growthPercent } : null,
    period: {
      from,
      to,
      income: toMajorString(income),
      expenses: toMajorString(expenses),
      net: toMajorString(money(income.amountMinor - expenses.amountMinor, view)),
      converted: flows.some((f) => f.currency !== view),
    },
    patrimonialGoals,
    secondaryGoals: goals.filter((g) => g.kind !== 'total').map(goal),
    annual,
    modules: homeModules(db),
  };
}
