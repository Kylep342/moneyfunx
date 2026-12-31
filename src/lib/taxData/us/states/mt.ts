/**
 * Montana (MT) 2026 state income tax plugin.
 * Archetype: 2-bracket ordinary schedule (4.70% / 5.90%) + preferential separate
 * LTCG brackets (3.00% / 4.10%) + federal-conforming standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj } from './shared.js';

export const usMt2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-mt',
  name: 'Montana',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 47_000n },
    { floor: 21_100_00n, rate: 59_000n },
  ]),
  standardDeduction: 'federal',
  ltcgMode: 'separate',
  ltcgBrackets: doubleBracketsForMfj([
    { floor: 0n, rate: 30_000n },
    { floor: 21_100_00n, rate: 41_000n },
  ]),
  exemptSocialSecurity: false,
});

export default usMt2026;
