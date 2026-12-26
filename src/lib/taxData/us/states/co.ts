/**
 * Colorado (CO) 2026 state income tax plugin.
 * Archetype: Flat 4.40% tax on Federal Taxable Income (no duplicate deduction).
 */

import type { FilingStatus, JurisdictionTaxRule, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';

const CO_FLAT_RATE = 44_000n; // 4.40%

export const usCo2026: TaxJurisdictionPlugin = {
  id: 'us-co',
  name: 'Colorado (2026)',
  level: 'state',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-co',
    name: 'Colorado (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalTaxableIncome',
    ordinaryBrackets: [{ floor: 0n, rate: CO_FLAT_RATE }],
    allowItemizedDeduction: false,
    ltcgMode: 'ordinary',
  }),
};

export default usCo2026;
