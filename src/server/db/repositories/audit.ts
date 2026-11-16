import type { Database } from '../connection';

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: 'create' | 'update' | 'archive' | 'unarchive' | 'void' | 'operation';
  opId?: string;
  before?: unknown;
  after?: unknown;
}

/** Append-only (enforced by a trigger). bigint values are written as strings so JSON keeps every digit. */
export function insertAudit(db: Database, entry: AuditEntry): void {
  const json = (value: unknown) => (value === undefined ? null : JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)));
  db.prepare('INSERT INTO audit_log (entity, entity_id, action, op_id, before, after) VALUES (?, ?, ?, ?, ?, ?)').run(
    entry.entity,
    entry.entityId,
    entry.action,
    entry.opId ?? null,
    json(entry.before),
    json(entry.after),
  );
}
