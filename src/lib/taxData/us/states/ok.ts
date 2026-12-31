/**
 * Oklahoma (OK) 2026 state income tax plugin.
 * Archetype: Progressive 0.25%-4.75% + OK standard deduction + $1,000 per-person exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usOk2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ok',
  name: 'Oklahoma',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 2_500n },
    { floor: 1_000_00n, rate: 7_500n },
    { floor: 2_500_00n, rate: 17_500n },
    { floor: 3_750_00n, rate: 27_500n },
    { floor: 4_900_00n, rate: 37_500n },
    { floor: 7_200_00n, rate: 47_500n },
  ]),
  standardDeduction: standardDeductionTable(6_350_00n, 12_700_00n, 9_350_00n),
  exemption: perPersonExemption(1_000_00n),
});

export default usOk2026;
