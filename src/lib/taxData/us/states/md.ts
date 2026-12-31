/**
 * Maryland (MD) 2026 state income tax plugin.
 * Archetype: Progressive 2.00%-5.75% state schedule + standard deduction + exemptions (excludes county tax).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

export const usMd2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-md',
  name: 'Maryland',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 20_000n },
    { floor: 1_000_00n, rate: 30_000n },
    { floor: 2_000_00n, rate: 40_000n },
    { floor: 3_000_00n, rate: 47_500n },
    { floor: 100_000_00n, rate: 50_000n },
    { floor: 125_000_00n, rate: 52_500n },
    { floor: 150_000_00n, rate: 55_000n },
    { floor: 250_000_00n, rate: 57_500n },
  ]),
  standardDeduction: standardDeductionTable(2_800_00n, 5_600_00n, 2_800_00n),
  exemption: perPersonExemption(3_200_00n),
});

export default usMd2026;
