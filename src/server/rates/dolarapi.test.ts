import { describe, expect, it } from 'vitest';
import { fetchDollarRates } from './dolarapi';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('fetchDollarRates', () => {
  it('reads oficial and MEP ("bolsa") from dolarapi.com as exact decimal strings', async () => {
    const requested: string[] = [];
    const rates = await fetchDollarRates(async (url) => {
      requested.push(String(url));
      return String(url).endsWith('/oficial')
        ? json({ casa: 'oficial', compra: 1520, venta: 1570, fechaActualizacion: '2026-11-13T18:55:00.000Z' })
        : json({ casa: 'bolsa', compra: 1575.5, venta: 1580.9, fechaActualizacion: '2026-11-15T20:57:00.000Z' });
    });
    expect(requested).toEqual(['https://dolarapi.com/v1/dolares/oficial', 'https://dolarapi.com/v1/dolares/bolsa']);
    expect(rates).toEqual([
      { type: 'oficial', buy: '1520', sell: '1570', updatedAt: '2026-11-13T18:55:00.000Z' },
      { type: 'mep', buy: '1575.5', sell: '1580.9', updatedAt: '2026-11-15T20:57:00.000Z' },
    ]);
  });

  it('rejects HTTP errors and malformed payloads instead of storing garbage', async () => {
    await expect(fetchDollarRates(async () => json({}, 500))).rejects.toThrow(/500/);
    await expect(fetchDollarRates(async () => json({ compra: 'mil', venta: 1, fechaActualizacion: '2026-11-13T18:55:00.000Z' }))).rejects.toThrow(/Unexpected/);
    await expect(fetchDollarRates(async () => json({ compra: -1, venta: 1, fechaActualizacion: '2026-11-13T18:55:00.000Z' }))).rejects.toThrow(/Unexpected/);
  });
});

describe('fetchDollarRates dates', () => {
  it('rejects a missing or invalid update date', async () => {
    const res = () => new Response(JSON.stringify({ compra: 1, venta: 1, fechaActualizacion: 'ayer' }), { status: 200 });
    await expect(fetchDollarRates(async () => res())).rejects.toThrow(/update date/);
  });
});
