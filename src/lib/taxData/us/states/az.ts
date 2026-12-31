/**
 * Arizona (AZ) 2026 state income tax plugin.
 * Archetype: Flat 2.50% on Federal AGI with federal-conforming standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets } from './shared.js';

export const usAz2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-az',
  name: 'Arizona',
  brackets: flatBrackets(25_000n),
  standardDeduction: 'federal',
});

export default usAz2026;
