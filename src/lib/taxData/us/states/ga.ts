/**
 * Georgia (GA) 2026 state income tax plugin.
 * Archetype: Flat 5.19% on Federal AGI + $12k/$24k standard deduction + $4,000 dependent exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, standardDeductionTable } from './shared.js';

export const usGa2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ga',
  name: 'Georgia',
  brackets: flatBrackets(51_900n),
  standardDeduction: standardDeductionTable(12_000_00n, 24_000_00n, 12_000_00n),
  exemption: () => ({
    kind: 'deduction',
    filerExemption: 0n,
    perDependent: 4_000_00n,
  }),
});

export default usGa2026;
