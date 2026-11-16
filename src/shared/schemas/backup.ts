import { z } from 'zod';

export const backupSettingsSchema = z.object({
  /** null = the backups folder next to the data. Checked as an absolute path on the server. */
  dir: z.string().trim().min(1).max(500).nullable(),
  keep: z.number().int().min(1).max(365),
});
export type BackupSettingsRequest = z.infer<typeof backupSettingsSchema>;

export interface BackupStatusDto {
  dir: string;
  custom: boolean;
  keep: number;
  lastSuccessAt: string | null;
  lastSuccessFile: string | null;
  lastError: string | null;
  stale: boolean;
  /** Cloud-synced folders found on this PC (OneDrive, Google Drive), to pick with one click. */
  suggestions: string[];
}
