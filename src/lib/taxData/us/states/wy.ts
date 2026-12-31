/**
 * Wyoming (WY) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usWy2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin(
  'us-wy',
  'Wyoming',
  2026
);

export default usWy2026;
