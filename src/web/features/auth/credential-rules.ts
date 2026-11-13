// Mirrors the server's credential policy so the form can explain problems before submitting.
// The server remains the authority (it rejects anything weaker with WEAK_CREDENTIAL).

export type CredentialKind = 'pin' | 'password';

export function credentialProblem(kind: CredentialKind, secret: string, confirmation: string): string | undefined {
  if (kind === 'pin') {
    if (!/^\d*$/.test(secret)) return 'El PIN solo puede tener números.';
    if (secret.length < 6 || secret.length > 12) return 'El PIN tiene que tener entre 6 y 12 dígitos.';
  } else if (secret.length < 10) {
    return 'La contraseña tiene que tener al menos 10 caracteres.';
  } else if (secret.length > 256) {
    return 'La contraseña puede tener como máximo 256 caracteres.';
  }
  if (secret !== confirmation) return 'Las dos entradas no coinciden.';
  return undefined;
}
