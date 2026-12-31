/**
 * Virginia (VA) 2026 state income tax plugin.
 * Archetype: Progressive 2.00%-5.75% + $8,500/$17,000 standard deduction + $930 per-person exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  perPersonExemption,
  standardDeductionTable,
  uniformStatusTable,
} from './shared.js';

export const usVa2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-va',
  name: 'Virginia',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 20_000n },
    { floor: 3_000_00n, rate: 30_000n },
    { floor: 5_000_00n, rate: 50_000n },
    { floor: 17_000_00n, rate: 57_500n },
  ]),
  standardDeduction: standardDeductionTable(8_500_00n, 17_000_00n, 8_500_00n),
  exemption: perPersonExemption(930_00n),
});

export default usVa2026;
