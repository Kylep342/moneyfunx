/**
 * Idaho (ID) 2026 state income tax plugin.
 * Archetype: Flat 5.30% on Federal AGI with federal-conforming standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets } from './shared.js';

export const usId2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-id',
  name: 'Idaho',
  brackets: flatBrackets(53_000n),
  standardDeduction: 'federal',
});

export default usId2026;
