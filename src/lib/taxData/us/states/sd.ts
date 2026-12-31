/**
 * South Dakota (SD) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usSd2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin(
  'us-sd',
  'South Dakota',
  2026
);

export default usSd2026;
