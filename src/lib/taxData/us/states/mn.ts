/**
 * Minnesota (MN) 2026 state income tax plugin.
 * Archetype: Progressive 5.35%-9.85% + MN standard deduction +
 * statutory unindexed 1.00% net investment income surtax above $1,000,000.
 */

import { RATE_SCALE } from '../../../constants.js';
import { divideRound } from '../../../shared/primitives.js';
import type { JurisdictionEvalContext, TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { createStatePlugin, doubleBracketsForMfj, standardDeductionTable } from './shared.js';

const MN_NIIT_THRESHOLD = 1_000_000_00n;
const MN_NIIT_RATE = 10_000n; // 1.00%

function applyMnNetInvestmentIncomeSurtax(
  preliminaryTax: bigint,
  _taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  const nii =
    (ctx.input.income.investmentOrdinaryIncome ?? 0n) +
    ctx.capitalGainLoss.netShortTermGain +
    ctx.capitalGainLoss.netLongTermGain;
  if (nii <= MN_NIIT_THRESHOLD) {
    return preliminaryTax;
  }
  return preliminaryTax + divideRound((nii - MN_NIIT_THRESHOLD) * MN_NIIT_RATE, RATE_SCALE);
}

export const usMn2026: TaxJurisdictionPlugin = createStatePlugin({
  id: 'us-mn',
  name: 'Minnesota',
  brackets: doubleBracketsForMfj([
    { floor: 0n, rate: 53_500n },
    { floor: 32_570_00n, rate: 68_000n },
    { floor: 106_990_00n, rate: 78_500n },
    { floor: 198_630_00n, rate: 98_500n },
  ]),
  standardDeduction: standardDeductionTable(14_950_00n, 29_900_00n, 22_500_00n),
  exemptSocialSecurity: false,
  adjustTax: applyMnNetInvestmentIncomeSurtax,
});

export default usMn2026;
