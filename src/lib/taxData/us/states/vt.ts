/**
 * Vermont (VT) 2026 state income tax plugin.
 * Archetype: Progressive 3.35%-8.75% + VT standard deduction + $5,100 per-person exemption +
 * statutory $5,000 flat general net capital gain exclusion.
 */

import type { JurisdictionEvalContext, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import {
  createStatePlugin,
  doubleBracketsForMfj,
  perPersonExemption,
  standardDeductionTable,
} from './shared.js';

const VT_FLAT_LTCG_EXCLUSION = 5_000_00n;

function applyVtFlatLtcgExclusion(
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  const netLtcg = ctx.capitalGainLoss.netLongTermGain;
  if (netLtcg <= 0n) {
    return taxableIncome;
  }
  const exclusion = netLtcg < VT_FLAT_LTCG_EXCLUSION ? netLtcg : VT_FLAT_LTCG_EXCLUSION;
  return taxableIncome > exclusion ? taxableIncome - exclusion : 0n;
}

export const usVt2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-vt',
  name: 'Vermont',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 33_500n },
    { floor: 47_900_00n, rate: 66_000n },
    { floor: 116_000_00n, rate: 76_000n },
    { floor: 242_000_00n, rate: 87_500n },
  ]),
  standardDeduction: standardDeductionTable(7_400_00n, 14_800_00n, 11_100_00n),
  exemption: perPersonExemption(5_100_00n),
  exemptSocialSecurity: false,
  adjustTaxableIncome: applyVtFlatLtcgExclusion,
});

export default usVt2026;
