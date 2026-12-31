/**
 * Rhode Island (RI) 2026 state income tax plugin.
 * Archetype: Progressive 3.75% / 4.75% / 5.99% + RI standard deduction + $5,100 per-person exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  perPersonExemption,
  standardDeductionTable,
  uniformStatusTable,
} from './shared.js';

export const usRi2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ri',
  name: 'Rhode Island',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 37_500n },
    { floor: 79_900_00n, rate: 47_500n },
    { floor: 181_650_00n, rate: 59_900n },
  ]),
  standardDeduction: standardDeductionTable(10_900_00n, 21_800_00n, 16_350_00n),
  exemption: perPersonExemption(5_100_00n),
});

export default usRi2026;
