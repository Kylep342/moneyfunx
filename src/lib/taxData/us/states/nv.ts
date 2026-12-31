/**
 * Nevada (NV) 2026 state income tax plugin.
 * Archetype: No personal state income tax.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createNoIncomeTaxStatePlugin } from './shared.js';

export const usNv2026: TaxJurisdictionPlugin = createNoIncomeTaxStatePlugin('us-nv', 'Nevada', 2026);

export default usNv2026;
