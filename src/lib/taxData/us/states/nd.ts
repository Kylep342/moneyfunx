/**
 * North Dakota (ND) 2026 state income tax plugin.
 * Archetype: Progressive 0% / 1.95% / 2.50% + federal-conforming standard deduction +
 * 40% long-term capital gains exclusion.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj } from './shared.js';

export const usNd2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-nd',
  name: 'North Dakota',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 0n },
    { floor: 48_475_00n, rate: 19_500n },
    { floor: 244_825_00n, rate: 25_000n },
  ]),
  standardDeduction: 'federal',
  ltcgExclusionRate: 400_000n,
});

export default usNd2026;
