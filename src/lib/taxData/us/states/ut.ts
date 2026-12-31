/**
 * Utah (UT) 2026 state income tax plugin.
 * Archetype: Flat 4.50% on Federal AGI with federal-conforming standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets } from './shared.js';

export const usUt2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ut',
  name: 'Utah',
  brackets: flatBrackets(45_000n),
  standardDeduction: 'federal',
  exemptSocialSecurity: false,
});

export default usUt2026;
