/**
 * Louisiana (LA) 2026 state income tax plugin.
 * Archetype: Flat 3.00% on Federal AGI + $12,500/$25,000 standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, standardDeductionTable } from './shared.js';

export const usLa2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-la',
  name: 'Louisiana',
  brackets: flatBrackets(30_000n),
  standardDeduction: standardDeductionTable(12_500_00n, 25_000_00n, 12_500_00n),
});

export default usLa2026;
