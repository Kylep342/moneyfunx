/**
 * Northern Mariana Islands (MP) 2025 & 2026 territorial income tax plugins (IRC Mirror Code).
 * Placed in the `federal` slot with `states: []` and `locals: []`.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { usFederal2025 } from '../federal/2025.js';
import { usFederal2026 } from '../federal/2026.js';
import { createMirrorCodeTerritoryPlugin } from './mirror.js';

export const usMp2025: TaxJurisdictionPlugin = createMirrorCodeTerritoryPlugin(
  'us-mp',
  'Northern Mariana Islands (IRC Mirror Code 2025)',
  usFederal2025
);

export const usMp2026: TaxJurisdictionPlugin = createMirrorCodeTerritoryPlugin(
  'us-mp',
  'Northern Mariana Islands (IRC Mirror Code 2026)',
  usFederal2026
);

export default usMp2026;
