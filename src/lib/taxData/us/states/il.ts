/**
 * Illinois (IL) 2025 & 2026 state income tax plugins (IDOR Form IL-1040).
 * Archetype: Flat 4.95% tax on Federal AGI + personal/dependent exemption allowance
 * ($2,850 in 2025; $2,925 in 2026) with hard AGI cliff ($250k Single/MFS/HOH, $500k MFJ)
 * + 100% subtraction of federally taxed retirement income (401k/IRA/pensions & Social Security).
 */

import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';

const IL_FLAT_RATE = 49_500n; // 4.95%

const IL_EXEMPTION_CLIFF_THRESHOLDS: Record<FilingStatus, bigint> = {
  single: 250_000_00n,
  marriedFilingJointly: 500_000_00n,
  marriedFilingSeparately: 250_000_00n,
  headOfHousehold: 250_000_00n,
};

/**
 * Form IL-1040 Line 5 subtraction: Illinois fully exempts qualified retirement
 * distributions (Traditional 401k/IRA/pensions) and Social Security benefits with
 * no age requirement and no dollar cap.
 */
function subtractIlExemptRetirementIncome(
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  const exemptRetirement =
    (ctx.input.income.unearnedOrdinaryIncome ?? 0n) + ctx.taxableSocialSecurity;
  return taxableIncome > exemptRetirement ? taxableIncome - exemptRetirement : 0n;
}

function createUsIlPlugin(taxYear: number, exemptionPerPerson: bigint): TaxJurisdictionPlugin {
  const baseGetRule = (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-il',
    name: `Illinois (${taxYear})`,
    level: 'state',
    taxYear,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: [{ floor: 0n, rate: IL_FLAT_RATE }],
    allowItemizedDeduction: false,
    exemption: {
      kind: 'deduction',
      filerExemption: filingStatus === 'marriedFilingJointly'
        ? exemptionPerPerson * 2n
        : exemptionPerPerson,
      perDependent: exemptionPerPerson,
      phaseOut: {
        mode: 'cliff',
        threshold: IL_EXEMPTION_CLIFF_THRESHOLDS[filingStatus],
      },
    },
    ltcgMode: 'ordinary',
  });

  const makePlugin = (
    ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule
  ): TaxJurisdictionPlugin => ({
    id: 'us-il',
    name: `Illinois (${taxYear})`,
    level: 'state',
    taxYear,
    getRule: ruleResolver,
    adjustTaxableIncome: subtractIlExemptRetirementIncome,
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      makePlugin((status) => {
        const indexed = indexJurisdictionRule(
          ruleResolver(status),
          inflation,
          period,
          periodsPerYear,
          options
        );
        // Illinois statutory AGI cliff thresholds ($250k / $500k) are unindexed
        if (indexed.exemption) {
          indexed.exemption = {
            ...indexed.exemption,
            phaseOut: {
              mode: 'cliff',
              threshold: IL_EXEMPTION_CLIFF_THRESHOLDS[status],
            },
          };
        }
        return indexed;
      }),
  });

  return makePlugin(baseGetRule);
}

export const usIl2025: TaxJurisdictionPlugin = createUsIlPlugin(2025, 2_850_00n);
export const usIl2026: TaxJurisdictionPlugin = createUsIlPlugin(2026, 2_925_00n);

export default usIl2026;
