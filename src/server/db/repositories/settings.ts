import type { HomeModule } from '../../../shared/schemas/home';
import type { Database } from '../connection';

export interface Settings {
  readonly timezone: string;
  readonly baseCurrency: string;
  /** Which dollar rate converts the totals (ADR 0017). */
  readonly displayRateType: 'oficial' | 'mep';
  /** Progress bars use status colors unless the user opts into goal colors (ADR 0016). */
  readonly goalBarColorMode: 'status' | 'goal';
  readonly lanEnabled: boolean;
  readonly sessionIdleMinutes: number;
}

export function getSettings(db: Database): Settings {
  const row = db
    .prepare(
      'SELECT timezone, base_currency, display_rate_type, goal_bar_color_mode, lan_enabled, session_idle_minutes FROM app_settings WHERE id = 1',
    )
    .get() as {
    timezone: string;
    base_currency: string;
    display_rate_type: 'oficial' | 'mep';
    goal_bar_color_mode: 'status' | 'goal';
    lan_enabled: bigint;
    session_idle_minutes: bigint;
  };
  return {
    timezone: row.timezone,
    baseCurrency: row.base_currency,
    displayRateType: row.display_rate_type,
    goalBarColorMode: row.goal_bar_color_mode,
    lanEnabled: row.lan_enabled === 1n,
    sessionIdleMinutes: Number(row.session_idle_minutes),
  };
}

export function setSessionIdleMinutes(db: Database, minutes: number, now: Date): void {
  db.prepare('UPDATE app_settings SET session_idle_minutes = ?, updated_at = ? WHERE id = 1').run(minutes, now.toISOString());
}

export function setLanEnabled(db: Database, enabled: boolean, now: Date): void {
  db.prepare('UPDATE app_settings SET lan_enabled = ?, updated_at = ? WHERE id = 1').run(enabled ? 1 : 0, now.toISOString());
}

export function setDisplayRateType(db: Database, rateType: 'oficial' | 'mep', now: Date): void {
  db.prepare('UPDATE app_settings SET display_rate_type = ?, updated_at = ? WHERE id = 1').run(rateType, now.toISOString());
}

export function setGoalBarColorMode(db: Database, mode: 'status' | 'goal', now: Date): void {
  db.prepare('UPDATE app_settings SET goal_bar_color_mode = ?, updated_at = ? WHERE id = 1').run(mode, now.toISOString());
}

/** Order and visibility of the home modules; the migration's CHECK keeps it a JSON array. */
export function homeModules(db: Database): HomeModule[] {
  return JSON.parse((db.prepare('SELECT home_modules FROM app_settings WHERE id = 1').get() as { home_modules: string }).home_modules) as HomeModule[];
}

export function setHomeModules(db: Database, modules: readonly HomeModule[], now: Date): void {
  db.prepare('UPDATE app_settings SET home_modules = ?, updated_at = ? WHERE id = 1').run(JSON.stringify(modules), now.toISOString());
}
