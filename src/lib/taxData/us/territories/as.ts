/**
 * American Samoa (AS) 2025 & 2026 territorial income tax plugins.
 * Placed in the `federal` slot with `states: []` and `locals: []`.
 * Applies local territorial brackets (2000 IRC base with 4% minimum wage tax)
 * alongside US FICA / Self-Employment payroll taxes.
 */

import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';
import { usFederal2025 } from '../federal/2025.js';
import { usFederal2026 } from '../federal/2026.js';
import { doubleBracketsForMfj, standardDeductionTable } from '../states/shared.js';

const AS_SINGLE_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 40_000n },
  { floor: 10_000_00n, rate: 100_000n },
  { floor: 26_250_00n, rate: 150_000n },
  { floor: 63_550_00n, rate: 250_000n },
  { floor: 132_600_00n, rate: 280_000n },
  { floor: 288_350_00n, rate: 330_000n },
  { floor: 372_950_00n, rate: 350_000n },
];

const AS_BRACKETS = doubleBracketsForMfj(AS_SINGLE_BRACKETS);
const AS_STANDARD_DEDUCTIONS = standardDeductionTable(4_400_00n, 7_350_00n, 6_450_00n);

export function createUsAsPlugin(
  taxYear: number,
  baseFederalPlugin: TaxJurisdictionPlugin
): TaxJurisdictionPlugin {
  const name = `American Samoa Territorial (${taxYear})`;

  const baseGetRule = (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-as',
    name,
    level: 'federal',
    taxYear,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: AS_BRACKETS[filingStatus],
    standardDeduction: AS_STANDARD_DEDUCTIONS[filingStatus],
    allowItemizedDeduction: true,
    ltcgMode: 'ordinary',
    payrollRules: baseFederalPlugin.getRule(filingStatus).payrollRules,
  });

  const makePlugin = (
    ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule
  ): TaxJurisdictionPlugin => ({
    id: 'us-as',
    name,
    level: 'federal',
    taxYear,
    getRule: ruleResolver,
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      makePlugin((status) =>
        indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, options)
      ),
  });

  return makePlugin(baseGetRule);
}

export const usAs2025: TaxJurisdictionPlugin = createUsAsPlugin(2025, usFederal2025);
export const usAs2026: TaxJurisdictionPlugin = createUsAsPlugin(2026, usFederal2026);

export default usAs2026;
