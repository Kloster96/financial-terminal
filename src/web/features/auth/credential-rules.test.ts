import { describe, expect, it } from 'vitest';
import { credentialProblem } from './credential-rules';

describe('credentialProblem', () => {
  it.each([
    ['pin', '482915', '482915', undefined],
    ['pin', '48291', '48291', 'El PIN tiene que tener entre 6 y 12 dígitos.'],
    ['pin', '48291a', '48291a', 'El PIN solo puede tener números.'],
    ['pin', '482915', '482916', 'Las dos entradas no coinciden.'],
    ['password', 'correct horse', 'correct horse', undefined],
    ['password', 'nine char', 'nine char', 'La contraseña tiene que tener al menos 10 caracteres.'],
    ['password', 'x'.repeat(257), 'x'.repeat(257), 'La contraseña puede tener como máximo 256 caracteres.'],
  ] as const)('%s %j / %j → %s', (kind, secret, confirmation, expected) => {
    expect(credentialProblem(kind, secret, confirmation)).toBe(expected);
  });
});
