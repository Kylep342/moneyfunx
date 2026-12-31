/**
 * New Jersey (NJ) 2026 state income tax plugin.
 * Archetype: Progressive 1.40%-10.75% on NJ gross income + personal/dependent exemptions
 * (no standard deduction).
 */

import type { TaxBracket, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, perPersonExemption } from './shared.js';

const NJ_SINGLE_MFS_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 14_000n },
  { floor: 20_000_00n, rate: 17_500n },
  { floor: 35_000_00n, rate: 35_000n },
  { floor: 40_000_00n, rate: 55_250n },
  { floor: 75_000_00n, rate: 63_700n },
  { floor: 500_000_00n, rate: 89_700n },
  { floor: 1_000_000_00n, rate: 107_500n },
];

const NJ_MFJ_HOH_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 14_000n },
  { floor: 20_000_00n, rate: 17_500n },
  { floor: 50_000_00n, rate: 24_500n },
  { floor: 70_000_00n, rate: 35_000n },
  { floor: 80_000_00n, rate: 55_250n },
  { floor: 150_000_00n, rate: 63_700n },
  { floor: 500_000_00n, rate: 89_700n },
  { floor: 1_000_000_00n, rate: 107_500n },
];

export const usNj2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-nj',
  name: 'New Jersey',
  base: 'gross',
  brackets: {
    single: NJ_SINGLE_MFS_BRACKETS,
    marriedFilingSeparately: NJ_SINGLE_MFS_BRACKETS,
    marriedFilingJointly: NJ_MFJ_HOH_BRACKETS,
    headOfHousehold: NJ_MFJ_HOH_BRACKETS,
  },
  exemption: perPersonExemption(1_000_00n, 1_500_00n),
});

export default usNj2026;
