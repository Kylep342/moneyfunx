/**
 * Wisconsin (WI) 2026 state income tax plugin.
 * Archetype: Progressive 3.50%-7.65% + WI standard deduction + $700 per-person exemption +
 * 30% long-term capital gains exclusion.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usWi2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-wi',
  name: 'Wisconsin',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 35_000n },
    { floor: 14_680_00n, rate: 44_000n },
    { floor: 29_370_00n, rate: 53_000n },
    { floor: 323_290_00n, rate: 76_500n },
  ]),
  standardDeduction: standardDeductionTable(13_560_00n, 25_110_00n, 17_500_00n),
  exemption: perPersonExemption(700_00n),
  ltcgExclusionRate: 300_000n,
});

export default usWi2026;
