/**
 * North Carolina (NC) 2026 state income tax plugin.
 * Archetype: Flat 3.99% on Federal AGI + NC standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, standardDeductionTable } from './shared.js';

export const usNc2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-nc',
  name: 'North Carolina',
  brackets: flatBrackets(39_900n),
  standardDeduction: standardDeductionTable(12_750_00n, 25_500_00n, 19_125_00n),
});

export default usNc2026;
