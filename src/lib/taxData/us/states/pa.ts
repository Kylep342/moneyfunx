/**
 * Pennsylvania (PA) 2026 state income tax plugin.
 * Archetype: Flat 3.07% tax on gross taxable income with no standard/itemized deductions.
 */

import type { FilingStatus, JurisdictionTaxRule, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';

const PA_FLAT_RATE = 30_700n; // 3.07%

export const usPa2026: TaxJurisdictionPlugin = {
  id: 'us-pa',
  name: 'Pennsylvania (2026)',
  level: 'state',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-pa',
    name: 'Pennsylvania (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'gross',
    ordinaryBrackets: [{ floor: 0n, rate: PA_FLAT_RATE }],
    allowItemizedDeduction: false,
    ltcgMode: 'ordinary',
  }),
};

export default usPa2026;
