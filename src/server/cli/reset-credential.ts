import type { Database } from '../db/connection';
import { deleteAllSessions } from '../db/repositories/sessions';
import { deleteUser } from '../db/repositories/user';
import { inTransaction } from '../db/transaction';

/**
 * Forgotten password recovery (§8.11 #32). Requires running a command on the PC itself, which is
 * the real barrier; the next setup is only accepted from that PC (loopback). Financial data is kept.
 */
export function resetCredential(db: Database): boolean {
  return inTransaction(db, () => {
    deleteAllSessions(db);
    return deleteUser(db);
  });
}
