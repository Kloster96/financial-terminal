export type RateType = 'oficial' | 'mep';

export interface FetchedRate {
  readonly type: RateType;
  /** Exact decimal strings, never floats in storage. */
  readonly buy: string;
  readonly sell: string;
  /** ISO timestamp from the provider. */
  readonly updatedAt: string;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

// dolarapi.com: free, no key. MEP is published as "bolsa" (ADR 0017).
const ENDPOINTS: ReadonlyArray<readonly [RateType, string]> = [
  ['oficial', 'https://dolarapi.com/v1/dolares/oficial'],
  ['mep', 'https://dolarapi.com/v1/dolares/bolsa'],
];

/** JSON numbers → decimal strings; anything that is not a plain positive number is rejected. */
function decimal(value: unknown): string {
  const text = typeof value === 'number' && Number.isFinite(value) && value > 0 ? String(value) : '';
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`Unexpected rate value from dolarapi.com: ${JSON.stringify(value)}`);
  return text;
}

export async function fetchDollarRates(fetchFn: FetchFn = fetch): Promise<FetchedRate[]> {
  const results: FetchedRate[] = [];
  for (const [type, url] of ENDPOINTS) {
    const response = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`dolarapi.com answered ${response.status} for ${type}`);
    const body = (await response.json()) as { compra?: unknown; venta?: unknown; fechaActualizacion?: unknown };
    if (typeof body.fechaActualizacion !== 'string' || Number.isNaN(Date.parse(body.fechaActualizacion))) {
      throw new Error(`Unexpected update date from dolarapi.com for ${type}`);
    }
    results.push({ type, buy: decimal(body.compra), sell: decimal(body.venta), updatedAt: body.fechaActualizacion });
  }
  return results;
}
