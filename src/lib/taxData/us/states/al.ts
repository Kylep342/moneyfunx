/**
 * Alabama (AL) 2026 state income tax plugin.
 * Archetype: Progressive 2.0% / 4.0% / 5.0% + full federal income tax deduction +
 * standard deduction + personal/dependent exemptions.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usAl2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-al',
  name: 'Alabama',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 20_000n },
    { floor: 500_00n, rate: 40_000n },
    { floor: 3_000_00n, rate: 50_000n },
  ]),
  standardDeduction: standardDeductionTable(3_000_00n, 8_500_00n, 5_200_00n),
  exemption: perPersonExemption(1_500_00n, 1_000_00n),
  federalTaxDeduction: () => ({}),
});

export default usAl2026;
