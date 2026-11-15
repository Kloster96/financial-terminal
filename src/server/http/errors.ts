import type { Context } from 'hono';
import type { z } from 'zod';
import type { ServerErrorCode } from '../../shared/errors';

export type HttpErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 503;

/** An error that already knows its HTTP status and public code. */
export class HttpError extends Error {
  override readonly name = 'HttpError';
  readonly status: HttpErrorStatus;
  readonly code: ServerErrorCode;

  constructor(status: HttpErrorStatus, code: ServerErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Reads and validates a JSON body; malformed JSON and schema mismatches are both a 400. */
export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, 'VALIDATION_ERROR', 'The request body is not valid JSON');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw new HttpError(400, 'VALIDATION_ERROR', `${where}${issue?.message ?? 'Invalid request'}`);
  }
  return result.data;
}
