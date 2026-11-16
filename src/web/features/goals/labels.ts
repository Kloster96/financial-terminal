import type { GoalColorKey, GoalIconKey } from '../../../shared/goals';
import type { GoalKind, GoalProgressDto } from '../../../shared/schemas/goals';

export const KIND_LABELS: Record<GoalKind, string> = { total: 'Monto total', monthly: 'Ahorro mensual', purchase: 'Compra puntual' };

export const COLOR_LABELS: Record<GoalColorKey, string> = {
  ocean: 'Océano',
  sage: 'Salvia',
  olive: 'Oliva',
  bronze: 'Bronce',
  sand: 'Arena',
  orange: 'Naranja',
  magenta: 'Magenta',
};

export const ICON_LABELS: Record<GoalIconKey, string> = {
  target: 'Objetivo',
  'piggy-bank': 'Alcancía',
  house: 'Casa',
  car: 'Auto',
  plane: 'Avión',
  'graduation-cap': 'Estudio',
  heart: 'Corazón',
  gift: 'Regalo',
  briefcase: 'Trabajo',
  landmark: 'Banco',
  wallet: 'Billetera',
  shield: 'Escudo',
  'trending-up': 'Crecimiento',
  baby: 'Bebé',
  laptop: 'Computadora',
  umbrella: 'Paraguas',
};

/** Status in words: the bar's color is never the only signal (spec §4, ADR 0016). */
export function statusLabel(progress: GoalProgressDto): string {
  if (progress.band === 'cyan') return 'Superada';
  if (progress.band === 'green') return Number(progress.percent) >= 100 ? 'Cumplida' : 'Casi cumplida';
  if (progress.band === 'yellow') return 'En camino';
  return 'Menos de la mitad';
}
