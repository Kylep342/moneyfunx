/**
 * Hawaii (HI) 2026 state income tax plugin.
 * Archetype: Progressive 12-bracket schedule (1.40%-11.00%) + 7.25% separate LTCG rate cap.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  flatBrackets,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usHi2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-hi',
  name: 'Hawaii',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 14_000n },
    { floor: 9_600_00n, rate: 32_000n },
    { floor: 14_400_00n, rate: 55_000n },
    { floor: 19_200_00n, rate: 64_000n },
    { floor: 24_000_00n, rate: 68_000n },
    { floor: 36_000_00n, rate: 72_000n },
    { floor: 48_000_00n, rate: 76_000n },
    { floor: 125_000_00n, rate: 79_000n },
    { floor: 175_000_00n, rate: 82_500n },
    { floor: 225_000_00n, rate: 90_000n },
    { floor: 325_000_00n, rate: 100_000n },
    { floor: 400_000_00n, rate: 110_000n },
  ]),
  standardDeduction: standardDeductionTable(4_400_00n, 8_800_00n, 6_424_00n),
  exemption: perPersonExemption(1_144_00n),
  ltcgMode: 'separate',
  ltcgBrackets: flatBrackets(72_500n),
});

export default usHi2026;
