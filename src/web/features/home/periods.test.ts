import { describe, expect, it } from 'vitest';
import { periodRange } from './periods';

describe('periodRange', () => {
  const today = '2026-11-15';

  it('turns each preset into calendar dates', () => {
    expect(periodRange({ preset: 'mes' }, today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(periodRange({ preset: 'mes-anterior' }, today)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(periodRange({ preset: 'anio' }, today)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('handles January and February edges', () => {
    expect(periodRange({ preset: 'mes-anterior' }, '2026-01-10')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(periodRange({ preset: 'mes' }, '2028-02-03')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('uses a custom range only when it is complete and in order', () => {
    expect(periodRange({ preset: 'personalizado', from: '2026-03-01', to: '2026-03-15' }, today)).toEqual({ from: '2026-03-01', to: '2026-03-15' });
    expect(periodRange({ preset: 'personalizado', from: '2026-03-01' }, today)).toBeNull();
    expect(periodRange({ preset: 'personalizado', from: '2026-03-15', to: '2026-03-01' }, today)).toBeNull();
  });
});
