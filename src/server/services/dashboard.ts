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
import type { GoalDto } from '../../shared/schemas/goals';
import type { DashboardDto, DashboardQuery, PatrimonialGoalDto } from '../../shared/schemas/home';
import type { Database } from '../db/connection';
import { getAccountRecord, listAccounts, toCurrency, type AccountRecord } from '../db/repositories/accounts';
import { accountBalances, periodFlows } from '../db/repositories/ledger';
import { getSettings, homeModules } from '../db/repositories/settings';
import { HttpError } from '../http/errors';
import { listAnnual } from './annual';
import { listGoalDtos, progressDto } from './goals';
import { displayConversion } from './rates';

/**
 * Converts the figures of the home screen to the chosen currency with the display rate (and its
 * inverse). `tryView` gives undefined when there is no rate, so the caller can leave the amount out
 * and say so instead of failing or mixing currencies.
 */
function viewConverter(base: CurrencyCode, view: CurrencyCode, usdToArs: ConversionRate | undefined) {
  const rates: ConversionRate[] = usdToArs ? [usdToArs, { from: 'ARS', to: 'USD', rate: invertRate(usdToArs.rate) }] : [];
  const tryView = (amount: Money): Money | undefined => {
    if (amount.currency === view) return amount;
    const rate = rates.find((r) => r.from === amount.currency && r.to === view);
    return rate ? convertMoney(amount, rate) : undefined;
  };
  const text = (major: string) => toMajorString(tryView(fromMajor(major, base)) as Money);
  return { rates, tryView, text };
}

export function dashboard(db: Database, now: Date, query: DashboardQuery): DashboardDto {
  const settings = getSettings(db);
  const base = toCurrency(settings.baseCurrency);
  const view = query.currency as CurrencyCode;
  const display = displayConversion(db, now);
  if (view !== base && !display) throw new HttpError(422, 'NO_RATE', `There is no dollar rate to show amounts in ${view}`);
  const { rates, tryView, text } = viewConverter(base, view, display?.conversion);
  const excluded = new Set<string>();

  // Patrimonio Global: the whole patrimony, or one account, computed directly in the view currency.
  const accounts = listAccounts(db);
  const scoped = query.accountId ? accounts.find((a) => a.id === query.accountId) : undefined;
  if (query.accountId && !scoped) throw new HttpError(404, 'NOT_FOUND', `Unknown account ${query.accountId}`);
  const balances = accountBalances(db);
  const block = computePatrimony(scoped ? [scoped] : accounts, balances, view, rates);
  // Modules measure against the whole patrimony, also computed in the view currency, so the block
  // and the goals show the same total to the cent.
  const total = scoped ? computePatrimony(accounts, balances, view, rates) : block;
  for (const code of [...block.excludedCurrencies, ...total.excludedCurrencies]) excluded.add(code);

  const goals = listGoalDtos(db, now, false);
  const patrimonialGoals: PatrimonialGoalDto[] = goals
    .filter((g) => g.kind === 'total')
    .map((g) => {
      const bar = buildPatrimonialBar(fromMajor(text(g.target), view), total);
      return {
        ...g,
        currency: view,
        target: text(g.target),
        progress: progressDto(bar.progress),
        segments: bar.segments.map((s) => ({ kind: s.kind, amount: toMajorString(s.amount), widthPercent: s.widthPercent.toFixed(2) })),
      };
    });
  const secondaryGoals: GoalDto[] = goals
    .filter((g) => g.kind !== 'total')
    .map((g) => ({
      ...g,
      currency: view,
      target: text(g.target),
      progress: { ...g.progress, current: text(g.progress.current), missing: text(g.progress.missing), surplus: text(g.progress.surplus) },
    }));

  // The year stays in pesos: converting past months at today's rate would misstate dollar growth.
  const today = toLocalDate(now, settings.timezone);
  const annual: AnnualPeriodDto | null = listAnnual(db, now).periods.find((p) => p.year === Number(today.slice(0, 4))) ?? null;

  // Resumen del período: income and expenses converted to the view currency; without a rate they are left out.
  const from = query.from ?? startOfMonth(today);
  const to = query.to ?? endOfMonth(today);
  const flows = periodFlows(db, from, to, scoped?.id);
  const flowTotal = (kind: 'income' | 'expense') => {
    const amounts: Money[] = [];
    for (const f of flows.filter((flow) => flow.kind === kind)) {
      const converted = tryView(money(kind === 'income' ? -f.totalMinor : f.totalMinor, toCurrency(f.currency)));
      if (converted) amounts.push(converted);
      else excluded.add(f.currency);
    }
    return sum(amounts, view);
  };
  const income = flowTotal('income');
  const expenses = flowTotal('expense');

  return {
    currency: view as DashboardDto['currency'],
    generatedAt: now.toISOString(),
    rate: display ? { type: display.type, buy: display.rate.buy, date: display.rate.date, stale: display.rate.stale } : null,
    excludedCurrencies: [...excluded].sort(),
    scope: scoped ? { accountId: scoped.id, accountName: (getAccountRecord(db, scoped.id) as AccountRecord).name } : null,
    patrimony: {
      total: toMajorString(block.total),
      available: toMajorString(block.available),
      investments: toMajorString(block.investments),
      pendingInterest: toMajorString(block.pendingInterest),
      pendingLoans: toMajorString(block.pendingLoans),
    },
    year: annual
      ? { year: annual.year, currency: annual.currency, initialCapital: annual.initialCapital, growthAmount: annual.growthAmount, growthPercent: annual.growthPercent }
      : null,
    period: {
      from,
      to,
      income: toMajorString(income),
      expenses: toMajorString(expenses),
      net: toMajorString(money(income.amountMinor - expenses.amountMinor, view)),
      converted: flows.some((f) => f.currency !== view && !excluded.has(f.currency)),
    },
    patrimonialGoals,
    secondaryGoals,
    annual,
    modules: homeModules(db),
  };
}
