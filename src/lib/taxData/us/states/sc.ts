/**
 * South Carolina (SC) 2026 state income tax plugin.
 * Archetype: Progressive 0% / 3.00% / 6.20% + federal-conforming standard deduction +
 * 44% long-term capital gains exclusion.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, uniformStatusTable } from './shared.js';

export const usSc2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-sc',
  name: 'South Carolina',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 3_560_00n, rate: 30_000n },
    { floor: 17_830_00n, rate: 62_000n },
  ]),
  standardDeduction: 'federal',
  ltcgExclusionRate: 440_000n,
});

export default usSc2026;
