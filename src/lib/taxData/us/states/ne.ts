/**
 * Nebraska (NE) 2026 state income tax plugin.
 * Archetype: Progressive 2.46%-4.55% + NE standard deduction + $166 per-person credit.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usNe2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ne',
  name: 'Nebraska',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 24_600n },
    { floor: 4_030_00n, rate: 35_100n },
    { floor: 24_120_00n, rate: 45_500n },
  ]),
  standardDeduction: standardDeductionTable(8_600_00n, 17_200_00n, 12_600_00n),
  exemption: perPersonExemption(166_00n, 166_00n, 'credit'),
});

export default usNe2026;
