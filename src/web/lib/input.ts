/**
 * Operation id for idempotent writes (ADR 0011). Built from getRandomValues because
 * crypto.randomUUID only exists in secure contexts, and the phone reaches the app over plain
 * HTTP on the LAN.
 */
export function newOperationId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x40; // version 4
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80; // RFC 4122 variant
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const AMOUNT = /^\d{1,15}(\.\d{1,2})?$/;
const THOUSANDS_ONLY = /^\d{1,3}(\.\d{3})+$/;

/**
 * Reads an amount as typed in Argentina into the API's decimal format, or null if invalid.
 * A comma is the decimal separator ("1.500,50"); without a comma, dot groups of three are
 * thousands ("1.000.000") and any other dot is decimal ("1500.5").
 */
export function parseAmountInput(raw: string): string | null {
  const text = raw.trim();
  let normalized: string;
  if (text.includes(',')) {
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (THOUSANDS_ONLY.test(text)) {
    normalized = text.replace(/\./g, '');
  } else {
    normalized = text;
  }
  return AMOUNT.test(normalized) ? normalized : null;
}

const isoDate = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });

/** Today's calendar date in the browser's time zone, as YYYY-MM-DD. */
export const todayLocal = (now: Date = new Date()): string => isoDate.format(now);
