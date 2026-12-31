/**
 * Arkansas (AR) 2026 state income tax plugin.
 * Archetype: Progressive up to 3.90% + 50% long-term capital gains exclusion.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, standardDeductionTable, uniformStatusTable } from './shared.js';

export const usAr2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ar',
  name: 'Arkansas',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 5_499_00n, rate: 20_000n },
    { floor: 10_999_00n, rate: 39_000n },
  ]),
  standardDeduction: standardDeductionTable(2_410_00n, 4_820_00n, 2_410_00n),
  ltcgExclusionRate: 500_000n,
});

export default usAr2026;
