/**
 * Puerto Rico (PR) 2025 & 2026 territorial income tax plugins (IRC Section 933 +
 * PR Departamento de Hacienda Internal Revenue Code of 2011, as amended).
 *
 * Bona fide Puerto Rico residents pay $0 US Federal income tax on PR-sourced income,
 * full US FICA / Self-Employment tax, PR progressive brackets (0% / 7% / 14% / 25% / 33%),
 * 15% flat LTCG (0% under Act 60 decree variant), and a 5% gradual adjustment recapture
 * above $500,000 net taxable income. Social Security benefits are exempt from PR income tax.
 */

import { RATE_SCALE } from '../../../constants.js';
import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { divideRound } from '../../../shared/primitives.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';
import { usFederal2025 } from '../federal/2025.js';
import { usFederal2026 } from '../federal/2026.js';
import { subtractSocialSecurity } from '../states/shared.js';

const PR_ORDINARY_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 0n },
  { floor: 9_000_00n, rate: 70_000n },
  { floor: 25_000_00n, rate: 140_000n },
  { floor: 41_500_00n, rate: 250_000n },
  { floor: 61_500_00n, rate: 330_000n },
];

const PR_RECAPTURE_THRESHOLD = 500_000_00n;
const PR_RECAPTURE_RATE = 50_000n; // 5.0%
const PR_MAX_RECAPTURE_SINGLE = 12_195_00n;
const PR_MAX_RECAPTURE_MFJ = 13_350_00n;
const PR_STANDARD_LTCG_RATE = 150_000n; // 15.0%

function applyPrGradualAdjustmentRecapture(
  preliminaryTax: bigint,
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  if (taxableIncome <= PR_RECAPTURE_THRESHOLD) {
    return preliminaryTax;
  }
  const rawRecapture = divideRound(
    (taxableIncome - PR_RECAPTURE_THRESHOLD) * PR_RECAPTURE_RATE,
    RATE_SCALE
  );
  const cap =
    ctx.input.filingStatus === 'marriedFilingJointly'
      ? PR_MAX_RECAPTURE_MFJ
      : PR_MAX_RECAPTURE_SINGLE;
  return preliminaryTax + (rawRecapture > cap ? cap : rawRecapture);
}

export interface UsPrPluginOptions {
  /** When true, models an Act 60 Individual Resident Investor decree (0% LTCG rate). */
  act60?: boolean;
}

export function createUsPrPlugin(
  taxYear: number,
  baseFederalPlugin: TaxJurisdictionPlugin,
  options: UsPrPluginOptions = {}
): TaxJurisdictionPlugin {
  const isAct60 = options.act60 === true;
  const id = isAct60 ? 'us-pr-act60' : 'us-pr';
  const name = isAct60
    ? `Puerto Rico Hacienda Act 60 (${taxYear})`
    : `Puerto Rico Hacienda (${taxYear})`;

  const baseGetRule = (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id,
    name,
    level: 'federal',
    taxYear,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: PR_ORDINARY_BRACKETS,
    standardDeduction: 0n,
    allowItemizedDeduction: false,
    exemption: {
      kind: 'deduction',
      filerExemption: filingStatus === 'marriedFilingJointly' ? 7_000_00n : 3_500_00n,
      perDependent: 2_500_00n,
    },
    ltcgMode: 'separate',
    ltcgStacked: false,
    ltcgBrackets: [{ floor: 0n, rate: isAct60 ? 0n : PR_STANDARD_LTCG_RATE }],
    payrollRules: baseFederalPlugin.getRule(filingStatus).payrollRules,
  });

  const makePlugin = (
    ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule
  ): TaxJurisdictionPlugin => ({
    id,
    name,
    level: 'federal',
    taxYear,
    getRule: ruleResolver,
    adjustTaxableIncome: subtractSocialSecurity,
    adjustTax: applyPrGradualAdjustmentRecapture,
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      indexOptions?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      makePlugin((status) =>
        indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, indexOptions)
      ),
  });

  return makePlugin(baseGetRule);
}

export const usPr2025: TaxJurisdictionPlugin = createUsPrPlugin(2025, usFederal2025);
export const usPr2026: TaxJurisdictionPlugin = createUsPrPlugin(2026, usFederal2026);
export const usPrAct602026: TaxJurisdictionPlugin = createUsPrPlugin(2026, usFederal2026, {
  act60: true,
});

export default usPr2026;
