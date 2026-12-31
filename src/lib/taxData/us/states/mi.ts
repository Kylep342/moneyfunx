/**
 * Michigan (MI) 2026 state income tax plugin.
 * Archetype: Flat 4.25% on Federal AGI + $5,800 per-person exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, flatBrackets, perPersonExemption } from './shared.js';

export const usMi2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-mi',
  name: 'Michigan',
  brackets: flatBrackets(42_500n),
  exemption: perPersonExemption(5_800_00n),
});

export default usMi2026;
