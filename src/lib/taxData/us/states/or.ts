/**
 * Oregon (OR) 2026 state income tax plugin.
 * Archetype: Progressive 4.75%-9.90% + OR standard deduction + $256 per-person credit +
 * capped federal tax deduction ($8,450).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usOr2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-or',
  name: 'Oregon',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 47_500n },
    { floor: 4_400_00n, rate: 67_500n },
    { floor: 11_050_00n, rate: 87_500n },
    { floor: 125_000_00n, rate: 99_000n },
  ]),
  standardDeduction: standardDeductionTable(2_800_00n, 5_600_00n, 4_500_00n),
  exemption: perPersonExemption(256_00n, 256_00n, 'credit'),
  federalTaxDeduction: () => ({ cap: 8_450_00n }),
});

export default usOr2026;
