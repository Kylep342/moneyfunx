/**
 * Tennessee (TN) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usTn2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin(
  'us-tn',
  'Tennessee',
  2026
);

export default usTn2026;
