/**
 * Ohio (OH) 2026 state income tax plugin.
 * Archetype: 0% up to $26,050, flat 2.75% above $26,050 + $2,400 per-person exemption
 * (excludes municipal income taxes).
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, perPersonExemption, uniformStatusTable } from './shared.js';

export const usOh2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-oh',
  name: 'Ohio',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 26_050_00n, rate: 27_500n },
  ]),
  exemption: perPersonExemption(2_400_00n),
});

export default usOh2026;
