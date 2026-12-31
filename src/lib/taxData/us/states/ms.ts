/**
 * Mississippi (MS) 2026 state income tax plugin.
 * Archetype: 0% up to $10,000, flat 4.00% above $10,000 + standard deduction + exemptions.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  perPersonExemption,
  standardDeductionTable,
  uniformStatusTable,
} from './shared.js';

export const usMs2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ms',
  name: 'Mississippi',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 10_000_00n, rate: 40_000n },
  ]),
  standardDeduction: standardDeductionTable(2_300_00n, 4_600_00n, 3_400_00n),
  exemption: perPersonExemption(6_000_00n, 1_500_00n),
});

export default usMs2026;
