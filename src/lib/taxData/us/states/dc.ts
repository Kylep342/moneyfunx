/**
 * District of Columbia (DC) 2026 income tax plugin.
 * Archetype: Progressive 4.00%-10.75% with federal-conforming standard deduction.
 */

import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, uniformStatusTable } from './shared.js';

export const usDc2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-dc',
  name: 'District of Columbia',
  brackets: uniformStatusTable([
    { floor: 0n, rate: 40_000n },
    { floor: 10_000_00n, rate: 60_000n },
    { floor: 40_000_00n, rate: 65_000n },
    { floor: 60_000_00n, rate: 85_000n },
    { floor: 250_000_00n, rate: 92_500n },
    { floor: 500_000_00n, rate: 97_500n },
    { floor: 1_000_000_00n, rate: 107_500n },
  ]),
  standardDeduction: 'federal',
});

export default usDc2026;
