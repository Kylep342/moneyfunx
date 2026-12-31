/**
 * West Virginia (WV) 2026 state income tax plugin.
 * Archetype: Progressive 2.22%-4.82% + $2,000 per-person exemption.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, perPersonExemption, uniformStatusTable } from './shared.js';

export const usWv2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-wv',
  name: 'West Virginia',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 22_200n },
    { floor: 10_000_00n, rate: 29_600n },
    { floor: 25_000_00n, rate: 33_300n },
    { floor: 40_000_00n, rate: 44_400n },
    { floor: 60_000_00n, rate: 48_200n },
  ]),
  exemption: perPersonExemption(2_000_00n),
});

export default usWv2026;
