/**
 * California (CA) 2026 state income tax plugin (FTB 2026 indexed schedules).
 * Archetype: Progressive 9-bracket schedule + standard deduction + personal/dependent
 * exemption credits + unindexed 1% Mental Health Services Tax surtax above $1,000,000.
 */

import { RATE_SCALE } from '../../../constants.js';
import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { divideRound } from '../../../shared/primitives.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';

const CA_MHSA_THRESHOLD = 1_000_000_00n; // Statutory unindexed $1,000,000 threshold (Prop 63)
const CA_MHSA_RATE = 10_000n; // 1.0%

const CA_SINGLE_MFS_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 10_000n },
  { floor: 11_456_00n, rate: 20_000n },
  { floor: 27_157_00n, rate: 40_000n },
  { floor: 42_861_00n, rate: 60_000n },
  { floor: 59_498_00n, rate: 80_000n },
  { floor: 75_197_00n, rate: 93_000n },
  { floor: 384_109_00n, rate: 103_000n },
  { floor: 460_927_00n, rate: 113_000n },
  { floor: 768_213_00n, rate: 123_000n },
];

const CA_MFJ_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 10_000n },
  { floor: 22_912_00n, rate: 20_000n },
  { floor: 54_314_00n, rate: 40_000n },
  { floor: 85_722_00n, rate: 60_000n },
  { floor: 118_996_00n, rate: 80_000n },
  { floor: 150_394_00n, rate: 93_000n },
  { floor: 768_218_00n, rate: 103_000n },
  { floor: 921_854_00n, rate: 113_000n },
  { floor: 1_536_426_00n, rate: 123_000n },
];

const CA_HOH_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 10_000n },
  { floor: 22_927_00n, rate: 20_000n },
  { floor: 54_316_00n, rate: 40_000n },
  { floor: 70_018_00n, rate: 60_000n },
  { floor: 86_654_00n, rate: 80_000n },
  { floor: 102_356_00n, rate: 93_000n },
  { floor: 522_385_00n, rate: 103_000n },
  { floor: 626_864_00n, rate: 113_000n },
  { floor: 1_044_771_00n, rate: 123_000n },
];

const CA_STANDARD_DEDUCTIONS: Record<FilingStatus, bigint> = {
  single: 5_900_00n,
  marriedFilingJointly: 11_800_00n,
  marriedFilingSeparately: 5_900_00n,
  headOfHousehold: 11_800_00n,
};

const CA_EXEMPTION_CREDITS: Record<FilingStatus, bigint> = {
  single: 158_00n,
  marriedFilingJointly: 316_00n,
  marriedFilingSeparately: 158_00n,
  headOfHousehold: 158_00n,
};

const CA_DEPENDENT_EXEMPTION_CREDIT = 491_00n;

const CA_BRACKETS_BY_STATUS: Record<FilingStatus, readonly TaxBracket[]> = {
  single: CA_SINGLE_MFS_BRACKETS,
  marriedFilingJointly: CA_MFJ_BRACKETS,
  marriedFilingSeparately: CA_SINGLE_MFS_BRACKETS,
  headOfHousehold: CA_HOH_BRACKETS,
};

function applyCaMentalHealthSurtax(preliminaryTax: bigint, taxableIncome: bigint): bigint {
  if (taxableIncome <= CA_MHSA_THRESHOLD) {
    return preliminaryTax;
  }
  const surtax = divideRound((taxableIncome - CA_MHSA_THRESHOLD) * CA_MHSA_RATE, RATE_SCALE);
  return preliminaryTax + surtax;
}

function makeCaPlugin(
  ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule
): TaxJurisdictionPlugin {
  return {
    id: 'us-ca',
    name: 'California (2026)',
    level: 'state',
    taxYear: 2026,
    getRule: ruleResolver,
    adjustTax: applyCaMentalHealthSurtax,
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      makeCaPlugin((status) =>
        indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, options)
      ),
  };
}

export const usCa2026: TaxJurisdictionPlugin = makeCaPlugin(
  (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-ca',
    name: 'California (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: CA_BRACKETS_BY_STATUS[filingStatus],
    standardDeduction: CA_STANDARD_DEDUCTIONS[filingStatus],
    allowItemizedDeduction: true,
    exemption: {
      kind: 'credit',
      filerExemption: CA_EXEMPTION_CREDITS[filingStatus],
      perDependent: CA_DEPENDENT_EXEMPTION_CREDIT,
    },
    ltcgMode: 'ordinary',
  })
);

export default usCa2026;
