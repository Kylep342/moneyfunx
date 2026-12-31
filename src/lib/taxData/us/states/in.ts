/**
 * Indiana (IN) 2026 state income tax plugin.
 * Archetype: Flat 2.95% state rate on Federal AGI + personal/dependent exemptions (excludes county tax).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, perPersonExemption } from './shared.js';

export const usIn2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-in',
  name: 'Indiana',
  brackets: flatBrackets(29_500n),
  exemption: perPersonExemption(1_000_00n, 1_500_00n),
});

export default usIn2026;
