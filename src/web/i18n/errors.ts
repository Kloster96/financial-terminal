import type { ApiErrorCode } from '../../shared/errors';

export interface ErrorContext {
  readonly retryAfterSeconds?: number;
}

type Message = (context: ErrorContext) => string;
const text =
  (message: string): Message =>
  () =>
    message;

export function formatWait(seconds: number | undefined): string {
  if (seconds === undefined) return 'unos instantes';
  if (seconds < 60) return seconds === 1 ? '1 segundo' : `${seconds} segundos`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
}

const GENERIC = 'Ocurrió un error inesperado. Si se repite, conviene reiniciar Financial Terminal.';

/**
 * User-facing Spanish text for every error code (§8.14). Typed as a full Record: adding a code on
 * the server or in the Finance Core without translating it here is a compile error.
 */
export const ERROR_MESSAGES: Record<ApiErrorCode, Message> = {
  // Finance Core
  INVALID_AMOUNT: text('El importe no es válido.'),
  CURRENCY_MISMATCH: text('Las monedas no coinciden.'),
  MULTI_CURRENCY_NOT_SUPPORTED: text('Por ahora solo se admiten importes en pesos (ARS).'),
  INVALID_TRANSACTION: text('El movimiento no es válido.'),
  UNBALANCED_TRANSACTION: text('El movimiento no está balanceado.'),
  UNKNOWN_ACCOUNT: text('La cuenta no existe.'),
  DUPLICATE_ACCOUNT: text('La misma cuenta aparece más de una vez.'),
  NOT_REVERSIBLE: text('Este movimiento no se puede revertir directamente: hay que anular la operación que lo generó.'),
  INVALID_ACCOUNT_KIND: text('La cuenta elegida no sirve para esta operación.'),
  MISSING_ACCOUNT: text('Falta elegir una cuenta.'),
  SAME_ACCOUNT: text('La cuenta de origen y la de destino tienen que ser distintas.'),
  ALREADY_REVERSED: text('Este movimiento ya fue revertido.'),
  CANNOT_REVERSE_REVERSAL: text('Una reversión no se puede revertir.'),
  PENDING_NOT_OPEN: text('Este pendiente ya fue acreditado o anulado.'),
  PERIOD_CLOSED: text('El período de esta meta ya está cerrado.'),
  DATE_OUT_OF_PERIOD: text('La fecha queda fuera del período de la meta.'),
  INVALID_DATE: text('La fecha no es válida.'),
  INVALID_TIMEZONE: text('La zona horaria configurada no es válida.'),
  INVALID_RATE: text('La tasa no es válida.'),
  INVALID_TERM: text('El plazo tiene que ser de 1 a 3650 días.'),
  FD_NOT_ACTIVE: text('Este plazo fijo ya no está activo.'),
  FD_NOT_MATURED: text('Este plazo fijo todavía no venció.'),
  // Server
  HOST_NOT_ALLOWED: text('La dirección usada para abrir la app no está permitida.'),
  ORIGIN_NOT_ALLOWED: text('La solicitud se bloqueó por seguridad. Recargar la página suele solucionarlo.'),
  UNAUTHENTICATED: text('La sesión venció. Hay que volver a ingresar.'),
  NOT_FOUND: text('No se encontró lo que se buscaba.'),
  VALIDATION_ERROR: text('Los datos enviados no son válidos.'),
  PAYLOAD_TOO_LARGE: text('Los datos enviados son demasiado grandes.'),
  INTERNAL_ERROR: text(GENERIC),
  IDEMPOTENCY_CONFLICT: text('Esta operación ya se había enviado con otros datos.'),
  INVALID_OPERATION_ID: text('La operación no tiene un identificador válido.'),
  WEAK_CREDENTIAL: text('El PIN tiene que tener entre 6 y 12 dígitos; la contraseña, al menos 10 caracteres.'),
  SETUP_LOCAL_ONLY: text('La primera contraseña solo se puede crear desde la PC donde corre Financial Terminal.'),
  SETUP_REQUIRED: text('Primero hay que crear una contraseña o un PIN.'),
  ALREADY_SET_UP: text('Ya hay una contraseña configurada.'),
  INVALID_CREDENTIALS: text('Contraseña o PIN incorrecto.'),
  ACCOUNT_NOT_EMPTY: text('Solo se puede archivar una cuenta con saldo cero. Primero hay que transferir o gastar lo que tiene.'),
  ACCOUNT_ARCHIVED: text('La cuenta está archivada. Hay que reactivarla para usarla.'),
  UNKNOWN_CATEGORY: text('La categoría elegida no existe.'),
  ANNUAL_PERIOD_EXISTS: text('Ya hay un período para ese año.'),
  FUTURE_DATE: text('La fecha no puede ser posterior a hoy.'),
  LOCAL_ONLY: text('Esto solo se puede cambiar desde la PC donde corre Financial Terminal.'),
  NO_RATE: text('No hay cotización del dólar cargada. Cargala en Configuración para ver los importes en dólares.'),
  RATES_UNAVAILABLE: text('No se pudo actualizar la cotización (puede faltar conexión a internet). Se sigue usando la última guardada.'),
  LOCKED: ({ retryAfterSeconds }) =>
    `Demasiados intentos fallidos. Se podrá volver a intentar en ${formatWait(retryAfterSeconds)}.`,
  // Client
  NETWORK_ERROR: text('No hay conexión con Financial Terminal. La app tiene que estar abierta en la PC.'),
};

const isKnownCode = (code: string): code is ApiErrorCode => Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code);

export function errorMessage(code: string, context: ErrorContext = {}): string {
  if (isKnownCode(code)) return ERROR_MESSAGES[code](context);
  console.warn(`Untranslated error code: ${code}`);
  return GENERIC;
}
