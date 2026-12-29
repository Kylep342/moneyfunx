/**
 * Convenience bundle for 2026 US Federal + available state & local archetype plugins.
 */

import { createTaxRegistry } from '../../tax/registry.js';
import type { TaxJurisdictionPlugin, TaxRegistry } from '../../tax/taxTypes.js';
import { usFederal2026 } from './federal/2026.js';
import { usContributionLimits2026 } from './federal/limits.js';
import { usWithholdingRules } from './federal/withholdingRules.js';
import { usCa2026 } from './states/ca.js';
import { usCo2026 } from './states/co.js';
import { usIl2026 } from './states/il.js';
import { usNy2026, usNyNyc2026 } from './states/ny.js';
import { usPa2026 } from './states/pa.js';
import { usTx2026 } from './states/tx.js';
import { usWa2026 } from './states/wa.js';

export {
  usFederal2026,
  usContributionLimits2026,
  usWithholdingRules,
  usCa2026,
  usCo2026,
  usIl2026,
  usNy2026,
  usNyNyc2026,
  usPa2026,
  usTx2026,
  usWa2026,
};

export const us2026Plugins: readonly TaxJurisdictionPlugin[] = [
  usFederal2026,
  usCa2026,
  usCo2026,
  usIl2026,
  usNy2026,
  usNyNyc2026,
  usPa2026,
  usTx2026,
  usWa2026,
];

export function createUs2026TaxRegistry(): TaxRegistry {
  return createTaxRegistry(us2026Plugins);
}
