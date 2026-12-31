/**
 * Maine (ME) 2026 state income tax plugin.
 * Archetype: Progressive 5.80% / 6.75% / 7.15% + federal-conforming standard deduction + exemptions.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj, perPersonExemption } from './shared.js';

export const usMe2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-me',
  name: 'Maine',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 58_000n },
    { floor: 26_800_00n, rate: 67_500n },
    { floor: 63_450_00n, rate: 71_500n },
  ]),
  standardDeduction: 'federal',
  exemption: perPersonExemption(5_150_00n),
});

export default usMe2026;
