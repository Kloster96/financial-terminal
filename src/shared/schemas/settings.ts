import type { HomeModule } from './home';
import { z } from 'zod';

export const lanSettingSchema = z.object({ enabled: z.boolean() });
export type LanSettingRequest = z.infer<typeof lanSettingSchema>;

/** Idle timeout options offered in Settings → Security (§8.14). */
export const SESSION_IDLE_OPTIONS = [15, 30, 120, 480] as const;
export type SessionIdleMinutes = (typeof SESSION_IDLE_OPTIONS)[number];

export const sessionIdleSchema = z.object({
  minutes: z.union([z.literal(15), z.literal(30), z.literal(120), z.literal(480)]),
});

export interface AppSettings {
  sessionIdleMinutes: number;
  lanEnabled: boolean;
  goalBarColorMode: 'status' | 'goal';
  homeModules: HomeModule[];
}

export interface NetworkStatus {
  lanEnabled: boolean;
  /** Where the running process is bound; changing LAN access takes effect after a restart. */
  listening: 'localhost' | 'lan';
  urls: string[];
}
