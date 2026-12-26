/**
 * Texas (TX) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { FilingStatus, JurisdictionTaxRule, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';

export const usTx2026: TaxJurisdictionPlugin = {
  id: 'us-tx',
  name: 'Texas (2026)',
  level: 'state',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-tx',
    name: 'Texas (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: [],
    allowItemizedDeduction: false,
  }),
};

export default usTx2026;
