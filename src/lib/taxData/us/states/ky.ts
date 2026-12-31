/**
 * Kentucky (KY) 2026 state income tax plugin.
 * Archetype: Flat 3.50% on Federal AGI + Kentucky standard deduction ($3,360).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, standardDeductionTable } from './shared.js';

export const usKy2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ky',
  name: 'Kentucky',
  brackets: flatBrackets(35_000n),
  standardDeduction: standardDeductionTable(3_360_00n, 3_360_00n, 3_360_00n),
});

export default usKy2026;
