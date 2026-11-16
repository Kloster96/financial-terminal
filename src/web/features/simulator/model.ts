import {
  fromMajor,
  percentToGrowth,
  simulateProjection,
  viewProjection,
  type EstimatedRate,
  type ProjectionView,
  type ViewedProjection,
} from '../../../core';
import { formatMoney } from '../../lib/format';
import { parseAmountInput } from '../../lib/input';

export const TERM_OPTIONS = [30, 60, 90, 180, 365] as const;
export type ViewKind = 'nominal' | 'real' | 'usd';

export interface ScenarioInput {
  name: string;
  /** Percent as typed: "36,5". */
  tna: string;
  termDays: number;
  reinvest: boolean;
  monthly: string;
  extras: { month: string; amount: string }[];
}

export interface EstimateInput {
  /** Percent as typed. */
  rate: string;
  per: 'month' | 'year';
}

export interface SimulatorState {
  initialCapital: string;
  horizonMonths: string;
  targets: string[];
  view: ViewKind;
  inflation: EstimateInput;
  devaluation: EstimateInput;
  scenarios: ScenarioInput[];
}

/** Spec §10 goals, used when the user has no patrimonial goals of their own. */
export const SPEC_TARGETS = ['50000000', '60000000', '80000000', '100000000'];

const scenario = (name: string): ScenarioInput => ({ name, tna: '', termDays: 30, reinvest: true, monthly: '', extras: [] });

export const initialState = (initialCapital: string, targets: string[]): SimulatorState => ({
  initialCapital,
  horizonMonths: '60',
  targets,
  view: 'nominal',
  inflation: { rate: '', per: 'month' },
  devaluation: { rate: '', per: 'month' },
  scenarios: [scenario('Conservador'), scenario('Optimista'), scenario('Personalizado')],
});

/** "36,5" → "0.365"; null when it is not a non-negative percentage. */
export function percentToFraction(percent: string): string | null {
  const text = percent.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  try {
    return percentToGrowth(text);
  } catch {
    return null;
  }
}

const estimate = (input: EstimateInput): EstimatedRate | null => {
  const rate = percentToFraction(input.rate);
  return rate === null ? null : { rate, per: input.per };
};

export type ScenarioOutcome = { ok: true; view: ViewedProjection } | { ok: false; problem: string };

/** Runs one scenario through the core and the chosen view; problems are explained in Spanish. */
export function runScenario(state: SimulatorState, input: ScenarioInput, usdRate: string | null): ScenarioOutcome {
  const capital = parseAmountInput(state.initialCapital || '0');
  const monthly = parseAmountInput(input.monthly || '0');
  const horizon = Number(state.horizonMonths);
  const tna = percentToFraction(input.tna);
  if (capital === null) return { ok: false, problem: 'El capital inicial no es un monto válido.' };
  if (!Number.isInteger(horizon) || horizon < 1 || horizon > 600) return { ok: false, problem: 'El horizonte va de 1 a 600 meses.' };
  if (tna === null) return { ok: false, problem: 'Cargá la TNA de este escenario (por ejemplo, 35).' };
  if (monthly === null) return { ok: false, problem: 'El aporte mensual no es un monto válido.' };
  const extras = [];
  for (const extra of input.extras) {
    const amount = parseAmountInput(extra.amount);
    const month = Number(extra.month);
    if (amount === null || !Number.isInteger(month) || month < 1 || month > horizon) {
      return { ok: false, problem: `Cada aporte extraordinario necesita un monto y un mes entre 1 y ${horizon}.` };
    }
    extras.push({ month, amount: fromMajor(amount, 'ARS') });
  }
  const targets = state.targets.map((t) => parseAmountInput(t)).filter((t): t is string => t !== null && /[1-9]/.test(t));

  let view: ProjectionView = { kind: 'nominal' };
  if (state.view === 'real') {
    const inflation = estimate(state.inflation);
    if (!inflation) return { ok: false, problem: 'Para ver en pesos de hoy, cargá la inflación estimada.' };
    view = { kind: 'real', inflation };
  } else if (state.view === 'usd') {
    if (!usdRate) return { ok: false, problem: 'Para ver en dólares hace falta una cotización cargada.' };
    const devaluation = state.devaluation.rate.trim() ? estimate(state.devaluation) : undefined;
    if (devaluation === null) return { ok: false, problem: 'La devaluación estimada no es un porcentaje válido.' };
    view = { kind: 'usd', rate: usdRate, ...(devaluation ? { devaluation } : {}) };
  }

  try {
    const result = simulateProjection({
      initialCapital: fromMajor(capital, 'ARS'),
      tna,
      termDays: input.termDays,
      reinvest: input.reinvest,
      monthlyContribution: fromMajor(monthly, 'ARS'),
      extraContributions: extras,
      horizonMonths: horizon,
      targets: targets.map((t) => fromMajor(t, 'ARS')),
    });
    return { ok: true, view: viewProjection(result, view) };
  } catch {
    return { ok: false, problem: 'Hace falta un capital inicial o algún aporte para proyectar.' };
  }
}

const percentText = (percent: string) => `${percent.trim().replace('.', ',')} %`;
const perText = (per: 'month' | 'year') => (per === 'month' ? 'mensual' : 'anual');

/** Every parameter a scenario's figures depend on, always in sight (spec §10). */
export function describeScenario(state: SimulatorState, input: ScenarioInput): string {
  const parts = [
    input.tna.trim() ? `TNA ${percentText(input.tna)}` : 'TNA sin cargar',
    `plazos de ${input.termDays} días`,
    input.reinvest ? 'con reinversión' : 'sin reinversión',
  ];
  const monthly = parseAmountInput(input.monthly || '0');
  parts.push(monthly && /[1-9]/.test(monthly) ? `aporte de ${formatMoney(monthly, 'ARS')} por mes` : 'sin aporte mensual');
  if (input.extras.length > 0) parts.push(`${input.extras.length} ${input.extras.length === 1 ? 'aporte extraordinario' : 'aportes extraordinarios'}`);
  if (state.view === 'real' && state.inflation.rate.trim()) parts.push(`inflación ${percentText(state.inflation.rate)} ${perText(state.inflation.per)}`);
  if (state.view === 'usd' && state.devaluation.rate.trim()) parts.push(`devaluación ${percentText(state.devaluation.rate)} ${perText(state.devaluation.per)}`);
  return parts.join(' · ');
}

/** Which figures are on screen, said in words (the view is never left implicit). */
export function describeView(state: SimulatorState, usdRate: string | null): string {
  if (state.view === 'real') {
    return state.inflation.rate.trim()
      ? `Importes en pesos de hoy, con una inflación estimada de ${percentText(state.inflation.rate)} ${perText(state.inflation.per)}.`
      : 'Importes en pesos de hoy: falta cargar la inflación estimada.';
  }
  if (state.view === 'usd') {
    const deval = state.devaluation.rate.trim() ? `, con una devaluación estimada de ${percentText(state.devaluation.rate)} ${perText(state.devaluation.per)}` : ', sin devaluación estimada';
    return usdRate ? `Importes en dólares a ${formatMoney(usdRate, 'ARS')} por dólar hoy${deval}.` : 'Importes en dólares: falta una cotización cargada.';
  }
  return 'Importes nominales: pesos de cada mes, sin descontar inflación.';
}
