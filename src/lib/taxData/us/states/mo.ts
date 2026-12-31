/**
 * Missouri (MO) 2026 state income tax plugin.
 * Archetype: Progressive up to 4.70% + federal-conforming standard deduction +
 * capped federal tax deduction ($5,000 Single/MFS/HOH, $10,000 MFJ).
 */

import type { FilingStatus, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, uniformStatusTable } from './shared.js';

export const usMo2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-mo',
  name: 'Missouri',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 1_313_00n, rate: 20_000n },
    { floor: 2_626_00n, rate: 25_000n },
    { floor: 3_939_00n, rate: 30_000n },
    { floor: 5_252_00n, rate: 35_000n },
    { floor: 6_565_00n, rate: 40_000n },
    { floor: 7_878_00n, rate: 45_000n },
    { floor: 9_191_00n, rate: 47_000n },
  ]),
  standardDeduction: 'federal',
  federalTaxDeduction: (status: FilingStatus) => ({
    cap: status === 'marriedFilingJointly' ? 10_000_00n : 5_000_00n,
  }),
});

export default usMo2026;
