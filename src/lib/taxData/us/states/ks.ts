/**
 * Kansas (KS) 2026 state income tax plugin.
 * Archetype: 2-bracket progressive (5.20% / 5.58%) + standard deduction + filer/dependent exemptions.
 */

import type { FilingStatus, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj, standardDeductionTable } from './shared.js';

export const usKs2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ks',
  name: 'Kansas',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 52_000n },
    { floor: 23_000_00n, rate: 55_800n },
  ]),
  standardDeduction: standardDeductionTable(3_605_00n, 8_240_00n, 6_180_00n),
  exemption: (status: FilingStatus) => ({
    kind: 'deduction',
    filerExemption: status === 'marriedFilingJointly' ? 18_320_00n : 9_160_00n,
    perDependent: 2_320_00n,
  }),
});

export default usKs2026;
