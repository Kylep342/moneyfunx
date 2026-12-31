/**
 * Delaware (DE) 2026 state income tax plugin.
 * Archetype: Progressive 0%-6.60% + DE standard deduction + $110 per-person credit.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  perPersonExemption,
  standardDeductionTable,
  uniformStatusTable,
} from './shared.js';

export const usDe2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-de',
  name: 'Delaware',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 0n },
    { floor: 2_000_00n, rate: 22_000n },
    { floor: 5_000_00n, rate: 39_000n },
    { floor: 10_000_00n, rate: 48_000n },
    { floor: 20_000_00n, rate: 52_000n },
    { floor: 25_000_00n, rate: 55_500n },
    { floor: 60_000_00n, rate: 66_000n },
  ]),
  standardDeduction: standardDeductionTable(3_250_00n, 6_500_00n, 3_250_00n),
  exemption: perPersonExemption(110_00n, 110_00n, 'credit'),
});

export default usDe2026;
