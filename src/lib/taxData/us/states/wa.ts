/**
 * Washington (WA) 2026 state capital gains excise tax plugin.
 * Archetype: No ordinary income tax + standalone tiered LTCG tax above $290,000 standard deduction
 * (7% on first $1M of taxable LTCG, 9.9% above $1M).
 */

import type { FilingStatus, JurisdictionTaxRule, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';

const WA_LTCG_DEDUCTION_2026 = 290_000_00n;

export const usWa2026: TaxJurisdictionPlugin = {
  id: 'us-wa',
  name: 'Washington (2026)',
  level: 'state',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-wa',
    name: 'Washington (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: [],
    standardDeduction: WA_LTCG_DEDUCTION_2026,
    allowItemizedDeduction: false,
    ltcgMode: 'separate',
    ltcgStacked: false,
    ltcgBrackets: [
      { floor: 0n, rate: 70_000n }, // 7.0% up to $1M taxable LTCG
      { floor: 1_000_000_00n, rate: 99_000n }, // 9.9% above $1M taxable LTCG
    ],
  }),
};

export default usWa2026;
