/**
 * Florida (FL) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usFl2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin('us-fl', 'Florida', 2026);

export default usFl2026;
