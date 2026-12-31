/**
 * Connecticut (CT) 2026 state income tax plugin.
 * Archetype: Progressive 2.00%-6.99% + linear personal exemption phase-out.
 */

import type { FilingStatus, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj } from './shared.js';

export const usCt2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-ct',
  name: 'Connecticut',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 20_000n },
    { floor: 10_000_00n, rate: 45_000n },
    { floor: 50_000_00n, rate: 55_000n },
    { floor: 100_000_00n, rate: 60_000n },
    { floor: 200_000_00n, rate: 65_000n },
    { floor: 250_000_00n, rate: 69_000n },
    { floor: 500_000_00n, rate: 69_900n },
  ]),
  exemption: (status: FilingStatus) => ({
    kind: 'deduction',
    filerExemption:
      status === 'marriedFilingJointly'
        ? 24_000_00n
        : status === 'headOfHousehold'
          ? 19_000_00n
          : 15_000_00n,
    phaseOut: {
      mode: 'linear',
      start:
        status === 'marriedFilingJointly'
          ? 48_000_00n
          : status === 'headOfHousehold'
            ? 38_000_00n
            : 30_000_00n,
      end:
        status === 'marriedFilingJointly'
          ? 72_000_00n
          : status === 'headOfHousehold'
            ? 57_000_00n
            : 45_000_00n,
    },
  }),
});

export default usCt2026;
