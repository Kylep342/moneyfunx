/**
 * New Hampshire (NH) 2026 state income tax plugin.
 * Archetype: No personal state income tax (Interest & Dividends tax repealed effective Jan 1, 2025).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usNh2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin(
  'us-nh',
  'New Hampshire',
  2026
);

export default usNh2026;
