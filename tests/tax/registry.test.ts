import { describe, expect, it } from 'vitest';
import { createTaxRegistry } from '@/lib/tax/registry';
import type { TaxJurisdictionPlugin } from '@/lib/tax/taxTypes';

const makePlugin = (id: string, taxYear: number): TaxJurisdictionPlugin => ({
  id,
  name: id.toUpperCase(),
  level: 'state',
  taxYear,
  getRule: () => ({
    id,
    name: id.toUpperCase(),
    level: 'state',
    base: 'federalAGI',
    ordinaryBrackets: [],
  }),
});

describe('tax/registry', () => {
  it('registers, retrieves, checks existence, and lists plugins by (id, taxYear)', () => {
    const tx2025 = makePlugin('us-tx', 2025);
    const tx2026 = makePlugin('us-tx', 2026);
    const ca2026 = makePlugin('us-ca', 2026);

    const reg = createTaxRegistry([tx2025]);
    expect(reg.has('us-tx', 2025)).toBe(true);
    expect(reg.has('us-tx', 2026)).toBe(false);
    expect(reg.get('us-tx', 2025)).toBe(tx2025);
    expect(reg.get('us-ca', 2026)).toBeUndefined();

    reg.register(tx2026);
    reg.register(ca2026);
    expect(reg.has('us-tx', 2026)).toBe(true);
    expect(reg.list()).toEqual([tx2025, tx2026, ca2026]);

    // Empty constructor default
    const empty = createTaxRegistry();
    expect(empty.list()).toEqual([]);
  });
});
