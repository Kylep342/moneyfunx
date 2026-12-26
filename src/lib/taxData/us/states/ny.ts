/**
 * New York State (NY) & New York City (NYC) 2026 plugins.
 * Archetype: Progressive state brackets + supplemental tax benefit recapture hook
 * above $107,650 AGI + separate local NYC plugin referencing stateTaxableIncome.
 */

import { RATE_SCALE } from '../../../constants.js';
import { divideRound } from '../../../shared/primitives.js';
import type {
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';

const NY_RECAPTURE_AGI_THRESHOLD = 107_650_00n;
const NY_RECAPTURE_PHASE_WINDOW = 50_000_00n;

const NY_SINGLE_MFS_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 39_000n },
  { floor: 8_500_00n, rate: 44_000n },
  { floor: 11_700_00n, rate: 51_500n },
  { floor: 13_900_00n, rate: 54_000n },
  { floor: 80_650_00n, rate: 59_000n },
  { floor: 215_400_00n, rate: 68_500n },
  { floor: 1_077_550_00n, rate: 96_500n },
  { floor: 5_000_000_00n, rate: 103_000n },
  { floor: 25_000_000_00n, rate: 109_000n },
];

const NY_MFJ_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 39_000n },
  { floor: 17_150_00n, rate: 44_000n },
  { floor: 23_600_00n, rate: 51_500n },
  { floor: 27_900_00n, rate: 54_000n },
  { floor: 161_550_00n, rate: 59_000n },
  { floor: 323_200_00n, rate: 68_500n },
  { floor: 2_155_350_00n, rate: 96_500n },
  { floor: 5_000_000_00n, rate: 103_000n },
  { floor: 25_000_000_00n, rate: 109_000n },
];

const NY_HOH_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 39_000n },
  { floor: 12_800_00n, rate: 44_000n },
  { floor: 17_650_00n, rate: 51_500n },
  { floor: 20_900_00n, rate: 54_000n },
  { floor: 107_650_00n, rate: 59_000n },
  { floor: 269_300_00n, rate: 68_500n },
  { floor: 1_616_450_00n, rate: 96_500n },
  { floor: 5_000_000_00n, rate: 103_000n },
  { floor: 25_000_000_00n, rate: 109_000n },
];

const NY_STANDARD_DEDUCTIONS: Record<FilingStatus, bigint> = {
  single: 8_000_00n,
  marriedFilingJointly: 16_050_00n,
  marriedFilingSeparately: 8_000_00n,
  headOfHousehold: 11_200_00n,
};

const NYC_SINGLE_MFS_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 30_780n },
  { floor: 12_000_00n, rate: 37_620n },
  { floor: 25_000_00n, rate: 38_190n },
  { floor: 50_000_00n, rate: 38_760n },
];

const NYC_MFJ_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 30_780n },
  { floor: 21_600_00n, rate: 37_620n },
  { floor: 45_000_00n, rate: 38_190n },
  { floor: 90_000_00n, rate: 38_760n },
];

const NYC_HOH_BRACKETS: readonly TaxBracket[] = [
  { floor: 0n, rate: 30_780n },
  { floor: 14_400_00n, rate: 37_620n },
  { floor: 30_000_00n, rate: 38_190n },
  { floor: 60_000_00n, rate: 38_760n },
];

const NY_BRACKETS_BY_STATUS: Record<FilingStatus, readonly TaxBracket[]> = {
  single: NY_SINGLE_MFS_BRACKETS,
  marriedFilingJointly: NY_MFJ_BRACKETS,
  marriedFilingSeparately: NY_SINGLE_MFS_BRACKETS,
  headOfHousehold: NY_HOH_BRACKETS,
};

const NYC_BRACKETS_BY_STATUS: Record<FilingStatus, readonly TaxBracket[]> = {
  single: NYC_SINGLE_MFS_BRACKETS,
  marriedFilingJointly: NYC_MFJ_BRACKETS,
  marriedFilingSeparately: NYC_SINGLE_MFS_BRACKETS,
  headOfHousehold: NYC_HOH_BRACKETS,
};

/**
 * Models New York Form IT-201 Line 39 supplemental tax benefit recapture:
 * Above $107,650 NY AGI, phases out lower-bracket tax savings over a $50,000 AGI
 * phase-in window so high earners pay their top statutory bracket rate across taxable income.
 */
function applyNyBenefitRecapture(
  preliminaryTax: bigint,
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  if (ctx.federalAGI <= NY_RECAPTURE_AGI_THRESHOLD || taxableIncome <= 0n) {
    return preliminaryTax;
  }

  const brackets = NY_BRACKETS_BY_STATUS[ctx.input.filingStatus];
  let activeBracket = brackets[0];
  for (let i = 0; i < brackets.length; i++) {
    if (taxableIncome > brackets[i].floor) {
      activeBracket = brackets[i];
    } else {
      break;
    }
  }

  const flatAtTopRate = divideRound(taxableIncome * activeBracket.rate, RATE_SCALE);
  const lowerBracketSavings = flatAtTopRate > preliminaryTax ? flatAtTopRate - preliminaryTax : 0n;
  if (lowerBracketSavings === 0n) {
    return preliminaryTax;
  }

  const phaseStart = activeBracket.floor > NY_RECAPTURE_AGI_THRESHOLD
    ? activeBracket.floor
    : NY_RECAPTURE_AGI_THRESHOLD;

  const excessAgi = ctx.federalAGI - phaseStart;
  const recapture = excessAgi >= NY_RECAPTURE_PHASE_WINDOW
    ? lowerBracketSavings
    : divideRound(lowerBracketSavings * excessAgi, NY_RECAPTURE_PHASE_WINDOW);

  return preliminaryTax + recapture;
}

export const usNy2026: TaxJurisdictionPlugin = {
  id: 'us-ny',
  name: 'New York (2026)',
  level: 'state',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-ny',
    name: 'New York (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: NY_BRACKETS_BY_STATUS[filingStatus],
    standardDeduction: NY_STANDARD_DEDUCTIONS[filingStatus],
    allowItemizedDeduction: true,
    ltcgMode: 'ordinary',
  }),
  adjustTax: applyNyBenefitRecapture,
};

export const usNyNyc2026: TaxJurisdictionPlugin = {
  id: 'us-ny-nyc',
  name: 'New York City (2026)',
  level: 'local',
  taxYear: 2026,
  getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-ny-nyc',
    name: 'New York City (2026)',
    level: 'local',
    taxYear: 2026,
    filingStatus,
    base: 'stateTaxableIncome',
    stateId: 'us-ny',
    ordinaryBrackets: NYC_BRACKETS_BY_STATUS[filingStatus],
    allowItemizedDeduction: false,
    ltcgMode: 'ordinary',
  }),
};

export default usNy2026;
