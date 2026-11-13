import { describe, expect, it, vi } from 'vitest';
import { SERVER_ERROR_CODES } from '../../shared/errors';
import { ERROR_MESSAGES, errorMessage, formatWait } from './errors';

describe('error messages', () => {
  it('translates every server error code', () => {
    for (const code of SERVER_ERROR_CODES) {
      expect(ERROR_MESSAGES[code]({}), code).toMatch(/\S/);
    }
  });

  it('never shows the English technical message to the user', () => {
    for (const [code, message] of Object.entries(ERROR_MESSAGES)) {
      expect(message({ retryAfterSeconds: 60 }), code).not.toMatch(/\b(the|must|invalid|failed|please|allowed|wrong)\b/i);
    }
  });

  it('includes the wait time when the account is locked', () => {
    expect(errorMessage('LOCKED', { retryAfterSeconds: 120 })).toBe(
      'Demasiados intentos fallidos. Se podrá volver a intentar en 2 minutos.',
    );
  });

  it('falls back to a generic Spanish message for unknown codes and reports them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(errorMessage('SOMETHING_NEW')).toBe('Ocurrió un error inesperado. Si se repite, conviene reiniciar Financial Terminal.');
    expect(warn).toHaveBeenCalledWith('Untranslated error code: SOMETHING_NEW');
    warn.mockRestore();
  });
});

describe('formatWait', () => {
  it.each([
    [undefined, 'unos instantes'],
    [1, '1 segundo'],
    [45, '45 segundos'],
    [60, '1 minuto'],
    [61, '2 minutos'],
    [3600, '60 minutos'],
  ])('formats %s seconds as %j', (seconds, expected) => {
    expect(formatWait(seconds)).toBe(expected);
  });
});
