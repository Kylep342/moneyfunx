/**
 * New Mexico (NM) 2026 state income tax plugin.
 * Archetype: Progressive 1.50%-5.90% + federal-conforming standard deduction +
 * 40% long-term capital gains exclusion.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj } from './shared.js';

export const usNm2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-nm',
  name: 'New Mexico',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 15_000n },
    { floor: 5_500_00n, rate: 32_000n },
    { floor: 16_500_00n, rate: 43_000n },
    { floor: 33_500_00n, rate: 47_000n },
    { floor: 66_500_00n, rate: 49_000n },
    { floor: 210_000_00n, rate: 59_000n },
  ]),
  standardDeduction: 'federal',
  ltcgExclusionRate: 400_000n,
});

export default usNm2026;
