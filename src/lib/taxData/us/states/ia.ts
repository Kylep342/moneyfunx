/**
 * Iowa (IA) 2026 state income tax plugin.
 * Archetype: Flat 3.80% on Federal AGI + retirement income and Social Security exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets } from './shared.js';

export const usIa2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ia',
  name: 'Iowa',
  brackets: flatBrackets(38_000n),
  exemptRetirement: true,
});

export default usIa2026;
