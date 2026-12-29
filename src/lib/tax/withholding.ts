/**
 * Pure BigInt IRS Publication 15 supplemental withholding gap math, April refund/owed
 * withholding checkup projection, Form W-4 Step 4(c) extra-withholding solver, and
 * Form 2210 safe harbor evaluation.
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxInputError } from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import type {
  FilingStatus,
  IncomeTaxResult,
  SupplementalWithholdingGapInput,
  SupplementalWithholdingGapResult,
  SupplementalWithholdingRules,
  UsWithholdingRules,
  WithholdingCheckupInput,
  WithholdingCheckupResult,
} from './taxTypes.js';

const DEFAULT_WITHHOLDING_RULES: Readonly<UsWithholdingRules> = Object.freeze({
  supplementalBaseRate: 220_000n,
  supplementalHighRate: 370_000n,
  supplementalHighThreshold: 100_000_000n,
  safeHarborMinOwed: 100_000n,
  safeHarborCurrentYearRate: 900_000n,
  safeHarborPriorYearBaseRate: 1_000_000n,
  safeHarborPriorYearHighRate: 1_100_000n,
  safeHarborPriorYearHighAgiThreshold: Object.freeze<Record<FilingStatus, bigint>>({
    single: 15_000_000n,
    marriedFilingJointly: 15_000_000n,
    marriedFilingSeparately: 7_500_000n,
    headOfHousehold: 15_000_000n,
  }),
});

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function getTopActiveFederalOrdinaryRate(taxResult: IncomeTaxResult): bigint {
  let topRate = 0n;
  for (const slice of taxResult.federal.ordinaryTax.slices) {
    if (slice.taxableInBracket > 0n) {
      topRate = slice.rate;
    }
  }
  return topRate;
}

function validateSupplementalRules(rules: SupplementalWithholdingRules): void {
  if (
    rules.supplementalBaseRate < 0n ||
    rules.supplementalBaseRate > RATE_SCALE ||
    rules.supplementalHighRate < 0n ||
    rules.supplementalHighRate > RATE_SCALE
  ) {
    throw new InvalidTaxInputError('Supplemental withholding rates must be between 0n and RATE_SCALE.');
  }
  if (rules.supplementalHighThreshold < 0n) {
    throw new InvalidTaxInputError('supplementalHighThreshold must be non-negative.');
  }
}

/**
 * Compares mandatory/flat supplemental withholding (e.g., IRS Pub 15 22% up to $1M
 * and 37% above $1M on bonuses/RSUs) against the earner's top active federal ordinary
 * marginal bracket rate to quantify April under-withholding shortfall.
 */
export function computeSupplementalWithholdingGap(
  input: SupplementalWithholdingGapInput
): SupplementalWithholdingGapResult {
  const { supplementalIncome, taxResult, rules = DEFAULT_WITHHOLDING_RULES } = input;

  if (supplementalIncome < 0n) {
    throw new InvalidTaxInputError('supplementalIncome must be non-negative.');
  }
  validateSupplementalRules(rules);

  const federalMarginalRate = getTopActiveFederalOrdinaryRate(taxResult);

  if (supplementalIncome === 0n) {
    return {
      amount: 0n,
      effectiveFlatRate: 0n,
      federalMarginalRate,
      withheldAtFlatRate: 0n,
      estimatedFederalTax: 0n,
      shortfall: 0n,
    };
  }

  const basePortion = supplementalIncome < rules.supplementalHighThreshold
    ? supplementalIncome
    : rules.supplementalHighThreshold;
  const highPortion = supplementalIncome - basePortion;

  const withheldAtFlatRate =
    divideRound(basePortion * rules.supplementalBaseRate, RATE_SCALE) +
    divideRound(highPortion * rules.supplementalHighRate, RATE_SCALE);
  const estimatedFederalTax = divideRound(supplementalIncome * federalMarginalRate, RATE_SCALE);
  const shortfall = estimatedFederalTax > withheldAtFlatRate
    ? estimatedFederalTax - withheldAtFlatRate
    : 0n;
  const effectiveFlatRate = divideRound(withheldAtFlatRate * RATE_SCALE, supplementalIncome);

  return {
    amount: supplementalIncome,
    effectiveFlatRate,
    federalMarginalRate,
    withheldAtFlatRate,
    estimatedFederalTax,
    shortfall,
  };
}

/**
 * Projects full-year federal and state/local withholding against expected annual Form 1040
 * liability, solves Form W-4 Step 4(c) ceiling extra withholding per remaining paycheck,
 * evaluates IRS Form 2210 safe harbor, and optionally computes supplemental wage shortfall.
 */
export function evaluateWithholdingCheckup(
  input: WithholdingCheckupInput
): WithholdingCheckupResult {
  const {
    taxResult,
    periodsPerYear,
    ytdFederalWithheld,
    ytdStateWithheld,
    currentPerCheckFederal,
    currentPerCheckState,
    filingStatus = taxResult.filingStatus,
    supplementalIncome,
    priorYearFederalTax,
    priorYearAgi,
    rules = DEFAULT_WITHHOLDING_RULES,
  } = input;

  if (!Number.isInteger(periodsPerYear) || periodsPerYear < 1) {
    throw new InvalidTaxInputError('periodsPerYear must be a positive integer.');
  }

  const nonNegativeFields: [string, bigint | undefined][] = [
    ['ytdFederalWithheld', ytdFederalWithheld],
    ['ytdStateWithheld', ytdStateWithheld],
    ['currentPerCheckFederal', currentPerCheckFederal],
    ['currentPerCheckState', currentPerCheckState],
    ['supplementalIncome', supplementalIncome],
    ['priorYearFederalTax', priorYearFederalTax],
    ['priorYearAgi', priorYearAgi],
  ];
  for (const [label, val] of nonNegativeFields) {
    if (val !== undefined && val < 0n) {
      throw new InvalidTaxInputError(`${label} must be non-negative.`);
    }
  }

  const checksCompleted = Math.max(0, Math.min(periodsPerYear, Math.trunc(input.checksCompleted)));
  const checksRemaining = periodsPerYear - checksCompleted;
  const remainingBig = BigInt(checksRemaining);

  // Form 1040 federal liability: federal income tax + Schedule SE tax (excludes W-2 FICA)
  const ficaOnlyTax = taxResult.federal.payrollTotalTax - taxResult.selfEmploymentTax.totalTax;
  const expectedFederalLiability = taxResult.federal.totalTax - ficaOnlyTax;
  const expectedStateLocalLiability =
    taxResult.states.reduce((sum, s) => sum + s.totalTax, 0n) +
    taxResult.locals.reduce((sum, l) => sum + l.totalTax, 0n);

  const projectedFederalWithheld = ytdFederalWithheld + currentPerCheckFederal * remainingBig;
  const projectedStateWithheld = ytdStateWithheld + currentPerCheckState * remainingBig;

  const federalBalance = projectedFederalWithheld - expectedFederalLiability;
  const stateBalance = projectedStateWithheld - expectedStateLocalLiability;
  const combinedBalance = federalBalance + stateBalance;

  const extraFederalPerRemainingCheck = checksRemaining > 0 && federalBalance < 0n
    ? ceilDiv(-federalBalance, remainingBig)
    : 0n;
  const extraStatePerRemainingCheck = checksRemaining > 0 && stateBalance < 0n
    ? ceilDiv(-stateBalance, remainingBig)
    : 0n;

  const federalCoverageRate = expectedFederalLiability > 0n
    ? divideRound(projectedFederalWithheld * RATE_SCALE, expectedFederalLiability)
    : RATE_SCALE;

  // IRS Form 2210 Safe Harbor evaluation
  const fedOwed = expectedFederalLiability > projectedFederalWithheld
    ? expectedFederalLiability - projectedFederalWithheld
    : 0n;
  const positiveFedLiability = expectedFederalLiability > 0n ? expectedFederalLiability : 0n;
  const currentYearTarget = ceilDiv(
    positiveFedLiability * rules.safeHarborCurrentYearRate,
    RATE_SCALE
  );

  let safeHarborTarget = currentYearTarget;
  if (priorYearFederalTax !== undefined) {
    const highAgiThreshold = rules.safeHarborPriorYearHighAgiThreshold[filingStatus];
    const priorRate = (priorYearAgi ?? 0n) >= highAgiThreshold
      ? rules.safeHarborPriorYearHighRate
      : rules.safeHarborPriorYearBaseRate;
    const priorYearTarget = ceilDiv(priorYearFederalTax * priorRate, RATE_SCALE);
    if (priorYearTarget < safeHarborTarget) {
      safeHarborTarget = priorYearTarget;
    }
  }

  const meetsSafeHarbor =
    expectedFederalLiability <= 0n ||
    fedOwed < rules.safeHarborMinOwed ||
    projectedFederalWithheld >= safeHarborTarget;
  const safeHarborShortfall = meetsSafeHarbor
    ? 0n
    : safeHarborTarget - projectedFederalWithheld;

  const supplementalGap = supplementalIncome !== undefined && supplementalIncome > 0n
    ? computeSupplementalWithholdingGap({ supplementalIncome, taxResult, rules })
    : null;

  return {
    periodsPerYear,
    checksCompleted,
    checksRemaining,
    expectedFederalLiability,
    expectedStateLocalLiability,
    projectedFederalWithheld,
    projectedStateWithheld,
    federalBalance,
    stateBalance,
    combinedBalance,
    extraFederalPerRemainingCheck,
    extraStatePerRemainingCheck,
    federalCoverageRate,
    meetsSafeHarbor,
    safeHarborShortfall,
    supplementalGap,
  };
}
