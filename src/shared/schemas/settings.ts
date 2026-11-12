import { z } from 'zod';

export const lanSettingSchema = z.object({ enabled: z.boolean() });
export type LanSettingRequest = z.infer<typeof lanSettingSchema>;

export interface NetworkStatus {
  lanEnabled: boolean;
  /** Where the running process is bound; changing LAN access takes effect after a restart. */
  listening: 'localhost' | 'lan';
  urls: string[];
}
