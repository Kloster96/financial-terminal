import { createHash } from 'node:crypto';
import { DomainError, type DomainErrorCode } from '../../core';
import type { Database } from '../db/connection';
import { inTransaction } from '../db/transaction';

export class IdempotencyConflictError extends Error {
  override readonly name = 'IdempotencyConflictError';
}

export class InvalidOperationIdError extends Error {
  override readonly name = 'InvalidOperationIdError';
}

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface OperationRequest {
  readonly opId: string;
  readonly kind: string;
  readonly payload: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JSON with sorted keys and bigint as strings, so equal payloads always hash the same. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'bigint') return v.toString();
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  });
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

interface StoredOperation {
  request_hash: string;
  status: 'applied' | 'rejected';
  response: string;
}

/**
 * Runs a write operation exactly once per client operation id (ADR 0011):
 * - first time: applies it in one transaction and stores the response;
 * - retry with the same payload: returns the stored outcome without applying anything;
 * - same id with a different payload: IdempotencyConflictError.
 * Domain rejections are deterministic, so they are stored and replayed too. Unexpected errors
 * roll everything back and are not stored, so the client can retry later.
 */
export function runOperation<T extends JsonValue>(
  db: Database,
  request: OperationRequest,
  apply: () => T,
): { replayed: boolean; result: T } {
  if (!UUID.test(request.opId)) {
    throw new InvalidOperationIdError('Idempotency-Key must be a UUID');
  }
  const requestHash = sha256(canonicalJson({ kind: request.kind, payload: request.payload }));

  const outcome = inTransaction(db, () => {
    const stored = db
      .prepare('SELECT request_hash, status, response FROM operations WHERE op_id = ?')
      .get(request.opId) as StoredOperation | undefined;
    if (stored) {
      if (stored.request_hash !== requestHash) {
        throw new IdempotencyConflictError(`Operation ${request.opId} was already used with a different request`);
      }
      return { replayed: true, status: stored.status, response: JSON.parse(stored.response) as unknown };
    }

    db.exec('SAVEPOINT operation');
    let status: StoredOperation['status'];
    let response: unknown;
    try {
      response = apply();
      status = 'applied';
      db.exec('RELEASE operation');
    } catch (error) {
      db.exec('ROLLBACK TO operation');
      db.exec('RELEASE operation');
      if (!(error instanceof DomainError)) throw error;
      status = 'rejected';
      response = { code: error.code, message: error.message };
    }
    db.prepare('INSERT INTO operations (op_id, kind, request_hash, status, response) VALUES (?, ?, ?, ?, ?)').run(
      request.opId,
      request.kind,
      requestHash,
      status,
      canonicalJson(response),
    );
    return { replayed: false, status, response };
  });

  if (outcome.status === 'rejected') {
    const { code, message } = outcome.response as { code: DomainErrorCode; message: string };
    throw new DomainError(code, message);
  }
  return { replayed: outcome.replayed, result: outcome.response as T };
}
