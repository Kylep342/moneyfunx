/**
 * Pure BigInt US federal statutory tax mechanics:
 * - Schedule SE self-employment tax (92.35% net earnings, coordinated OASDI cap, 50% AGI deduction)
 * - IRS Pub 915 Social Security benefit provisional-income taxation (0% / 50% / 85%)
 * - Schedule D capital gain/loss netting ($3,000 / $1,500 MFS ordinary offset + ST/LT carryforwards)
 * - Section 199A Qualified Business Income (20% QBI deduction with SSTB/wage phase-out)
 * - Form 6251 Alternative Minimum Tax (26% / 28% + LTCG preservation + exemption phase-out)
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxInputError } from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import { computeBracketTax, computeStackedBracketTax } from './brackets.js';
import { applyPhaseOut } from './phaseOut.js';
import type {
  AmtResult,
  CapitalGainLossResult,
  FilingStatus,
  QbiOptions,
  SelfEmploymentTaxResult,
  SocialSecurityTaxabilityResult,
  TaxBracket,
} from './taxTypes.js';

const SE_NET_EARNINGS_FACTOR = 923_500n; // 92.35%
const SE_FILING_THRESHOLD = 400_00n; // $400 statutory Schedule SE threshold
const SE_OASDI_RATE = 124_000n; // 12.4%
const SE_MEDICARE_RATE = 29_000n; // 2.9%
const SE_ADDITIONAL_MEDICARE_RATE = 9_000n; // 0.9%

const CAPITAL_LOSS_LIMIT_STANDARD = 3_000_00n;
const CAPITAL_LOSS_LIMIT_MFS = 1_500_00n;

const QBI_RATE = 200_000n; // 20%
const AMT_RATE_LOWER = 260_000n; // 26%
const AMT_RATE_UPPER = 280_000n; // 28%

/** Statutory unindexed Social Security provisional income thresholds (IRS Pub 915). */
const SS_THRESHOLDS: Record<FilingStatus, { base1: bigint; base2: bigint }> = {
  single: { base1: 25_000_00n, base2: 34_000_00n },
  headOfHousehold: { base1: 25_000_00n, base2: 34_000_00n },
  marriedFilingJointly: { base1: 32_000_00n, base2: 44_000_00n },
  marriedFilingSeparately: { base1: 0n, base2: 0n },
};

/**
 * Computes Schedule SE self-employment tax, coordinating the OASDI wage base cap and
 * Additional Medicare threshold with W-2 FICA-taxable wages, plus the statutory 50%
 * above-the-line AGI deduction (which excludes the 0.9% Additional Medicare surtax).
 */
export function computeSelfEmploymentTax(
  netSelfEmploymentIncome: bigint,
  w2FicaWages: bigint,
  socialSecurityWageBaseCap: bigint,
  additionalMedicareThreshold: bigint
): SelfEmploymentTaxResult {
  if (netSelfEmploymentIncome < 0n) {
    throw new InvalidTaxInputError('netSelfEmploymentIncome must be non-negative.');
  }
  if (w2FicaWages < 0n) {
    throw new InvalidTaxInputError('w2FicaWages must be non-negative.');
  }
  if (socialSecurityWageBaseCap < 0n || additionalMedicareThreshold < 0n) {
    throw new InvalidTaxInputError('SE tax caps and thresholds must be non-negative.');
  }

  const netEarningsFromSE = netSelfEmploymentIncome > 0n
    ? divideRound(netSelfEmploymentIncome * SE_NET_EARNINGS_FACTOR, RATE_SCALE)
    : 0n;

  if (netEarningsFromSE < SE_FILING_THRESHOLD) {
    return {
      netEarningsFromSE,
      oasdiTax: 0n,
      medicareTax: 0n,
      additionalMedicareTax: 0n,
      totalTax: 0n,
      deductibleHalf: 0n,
    };
  }

  const remainingCap = socialSecurityWageBaseCap > w2FicaWages
    ? socialSecurityWageBaseCap - w2FicaWages
    : 0n;
  const oasdiBase = netEarningsFromSE < remainingCap ? netEarningsFromSE : remainingCap;
  const oasdiTax = oasdiBase > 0n
    ? divideRound(oasdiBase * SE_OASDI_RATE, RATE_SCALE)
    : 0n;

  const medicareTax = divideRound(netEarningsFromSE * SE_MEDICARE_RATE, RATE_SCALE);

  const w2Over = w2FicaWages > additionalMedicareThreshold
    ? w2FicaWages - additionalMedicareThreshold
    : 0n;
  const combinedEarned = w2FicaWages + netEarningsFromSE;
  const combinedOver = combinedEarned > additionalMedicareThreshold
    ? combinedEarned - additionalMedicareThreshold
    : 0n;
  const seAddlBase = combinedOver - w2Over;
  const additionalMedicareTax = seAddlBase > 0n
    ? divideRound(seAddlBase * SE_ADDITIONAL_MEDICARE_RATE, RATE_SCALE)
    : 0n;

  const regularSeTax = oasdiTax + medicareTax;
  const deductibleHalf = divideRound(regularSeTax, 2n);

  return {
    netEarningsFromSE,
    oasdiTax,
    medicareTax,
    additionalMedicareTax,
    totalTax: regularSeTax + additionalMedicareTax,
    deductibleHalf,
  };
}

/**
 * Computes the federally taxable portion of Social Security benefits (0%, up to 50%,
 * or up to 85%) using the exact IRS Publication 915 provisional income worksheet.
 */
export function computeTaxableSocialSecurity(
  socialSecurityBenefits: bigint,
  otherModifiedAgi: bigint,
  taxExemptIncome: bigint,
  filingStatus: FilingStatus
): SocialSecurityTaxabilityResult {
  if (socialSecurityBenefits < 0n || taxExemptIncome < 0n) {
    throw new InvalidTaxInputError('Social Security benefits and tax-exempt income must be non-negative.');
  }

  const halfBenefits = divideRound(socialSecurityBenefits, 2n);
  const provisionalIncome = (otherModifiedAgi > 0n ? otherModifiedAgi : 0n) +
    taxExemptIncome +
    halfBenefits;

  if (socialSecurityBenefits === 0n) {
    return {
      grossBenefits: 0n,
      provisionalIncome,
      taxableBenefits: 0n,
      taxableRatio: 0n,
    };
  }

  const { base1, base2 } = SS_THRESHOLDS[filingStatus];
  let taxableBenefits = 0n;

  if (provisionalIncome > base1) {
    const max85 = divideRound(socialSecurityBenefits * 850_000n, RATE_SCALE);
    if (provisionalIncome <= base2) {
      const halfExcess = divideRound(provisionalIncome - base1, 2n);
      taxableBenefits = halfBenefits < halfExcess ? halfBenefits : halfExcess;
    } else {
      const halfSpan = divideRound(base2 - base1, 2n);
      const tier1 = halfBenefits < halfSpan ? halfBenefits : halfSpan;
      const tier2 = divideRound((provisionalIncome - base2) * 850_000n, RATE_SCALE);
      const combined = tier1 + tier2;
      taxableBenefits = combined < max85 ? combined : max85;
    }
  }

  return {
    grossBenefits: socialSecurityBenefits,
    provisionalIncome,
    taxableBenefits,
    taxableRatio: divideRound(taxableBenefits * RATE_SCALE, socialSecurityBenefits),
  };
}

/**
 * Performs IRS Schedule D capital gain and loss netting:
 * 1. Nets ST gains against ST losses and LT gains against LT losses.
 * 2. Cross-nets opposite-sign ST and LT totals.
 * 3. Applies net capital loss deduction against ordinary income ($3,000, or $1,500 MFS),
 *    consuming short-term losses first and computing remaining ST/LT carryforwards.
 */
export function computeCapitalGainLossNetting(
  gainsAndLosses: {
    shortTermCapitalGains?: bigint;
    shortTermCapitalLosses?: bigint;
    longTermCapitalGains?: bigint;
    longTermCapitalLosses?: bigint;
  },
  filingStatus: FilingStatus
): CapitalGainLossResult {
  const stcg = gainsAndLosses.shortTermCapitalGains ?? 0n;
  const stcl = gainsAndLosses.shortTermCapitalLosses ?? 0n;
  const ltcg = gainsAndLosses.longTermCapitalGains ?? 0n;
  const ltcl = gainsAndLosses.longTermCapitalLosses ?? 0n;

  if (stcg < 0n || stcl < 0n || ltcg < 0n || ltcl < 0n) {
    throw new InvalidTaxInputError('Capital gain and loss buckets must be non-negative.');
  }

  let netST = stcg - stcl;
  let netLT = ltcg - ltcl;

  // Cross-net when ST and LT have opposite signs
  if (netST > 0n && netLT < 0n) {
    const offset = netST < -netLT ? netST : -netLT;
    netST -= offset;
    netLT += offset;
  } else if (netLT > 0n && netST < 0n) {
    const offset = netLT < -netST ? netLT : -netST;
    netLT -= offset;
    netST += offset;
  }

  const netShortTermGain = netST > 0n ? netST : 0n;
  const netLongTermGain = netLT > 0n ? netLT : 0n;

  const remStLoss = netST < 0n ? -netST : 0n;
  const remLtLoss = netLT < 0n ? -netLT : 0n;
  const totalNetLoss = remStLoss + remLtLoss;

  if (totalNetLoss === 0n) {
    return {
      netShortTermGain,
      netLongTermGain,
      ordinaryLossDeduction: 0n,
      shortTermLossCarryforward: 0n,
      longTermLossCarryforward: 0n,
      totalLossCarryforward: 0n,
    };
  }

  const cap = filingStatus === 'marriedFilingSeparately'
    ? CAPITAL_LOSS_LIMIT_MFS
    : CAPITAL_LOSS_LIMIT_STANDARD;
  const ordinaryLossDeduction = totalNetLoss < cap ? totalNetLoss : cap;

  // Schedule D Capital Loss Carryover Worksheet: short-term loss offsets ordinary income first
  const stUsed = remStLoss < ordinaryLossDeduction ? remStLoss : ordinaryLossDeduction;
  const ltUsed = ordinaryLossDeduction - stUsed;
  const shortTermLossCarryforward = remStLoss - stUsed;
  const longTermLossCarryforward = remLtLoss - ltUsed;

  return {
    netShortTermGain,
    netLongTermGain,
    ordinaryLossDeduction,
    shortTermLossCarryforward,
    longTermLossCarryforward,
    totalLossCarryforward: shortTermLossCarryforward + longTermLossCarryforward,
  };
}

export interface QbiDeductionParams {
  qualifiedBusinessIncome: bigint;
  taxableIncomeBeforeQbi: bigint;
  netCapitalGains: bigint;
  threshold: bigint;
  phaseOutRange: bigint;
  options?: QbiOptions;
}

/**
 * Computes the Section 199A 20% Qualified Business Income (QBI) deduction,
 * respecting the overall 20% taxable-income-less-net-capital-gains cap, SSTB linear
 * phase-out, and optional W-2 wage / UBIA limitation above the statutory threshold.
 */
export function computeQbiDeduction(params: QbiDeductionParams): bigint {
  const {
    qualifiedBusinessIncome,
    taxableIncomeBeforeQbi,
    netCapitalGains,
    threshold,
    phaseOutRange,
    options = {},
  } = params;

  if (qualifiedBusinessIncome < 0n) {
    throw new InvalidTaxInputError('qualifiedBusinessIncome must be non-negative.');
  }
  if (phaseOutRange <= 0n || threshold < 0n) {
    throw new InvalidTaxInputError('QBI threshold must be non-negative and phaseOutRange positive.');
  }
  if (options.w2WagesLimit !== undefined && options.w2WagesLimit < 0n) {
    throw new InvalidTaxInputError('w2WagesLimit must be non-negative.');
  }

  const ordinaryTaxableForCap = taxableIncomeBeforeQbi > netCapitalGains
    ? taxableIncomeBeforeQbi - netCapitalGains
    : 0n;
  if (qualifiedBusinessIncome === 0n || ordinaryTaxableForCap === 0n) {
    return 0n;
  }

  const baseQbi = divideRound(qualifiedBusinessIncome * QBI_RATE, RATE_SCALE);
  const overallCap = divideRound(ordinaryTaxableForCap * QBI_RATE, RATE_SCALE);
  const phaseEnd = threshold + phaseOutRange;

  let tentativeQbi = baseQbi;

  if (taxableIncomeBeforeQbi > threshold) {
    if (options.isSstb) {
      tentativeQbi = applyPhaseOut(baseQbi, taxableIncomeBeforeQbi, {
        mode: 'linear',
        start: threshold,
        end: phaseEnd,
      });
    } else if (options.w2WagesLimit !== undefined) {
      const cappedByWages = baseQbi < options.w2WagesLimit ? baseQbi : options.w2WagesLimit;
      const excessOverLimit = baseQbi - cappedByWages;
      if (excessOverLimit > 0n) {
        const phasedExcess = applyPhaseOut(excessOverLimit, taxableIncomeBeforeQbi, {
          mode: 'linear',
          start: threshold,
          end: phaseEnd,
        });
        tentativeQbi = cappedByWages + phasedExcess;
      }
    }
  }

  return tentativeQbi < overallCap ? tentativeQbi : overallCap;
}

export interface AmtParams {
  regularTaxableIncome: bigint;
  regularIncomeTax: bigint;
  netLtcg: bigint;
  ltcgBrackets: readonly TaxBracket[];
  amtPreferenceItems: bigint;
  exemption: bigint;
  phaseOutStart: bigint;
  phaseOutRate: bigint;
  rate28Breakpoint: bigint;
}

/**
 * Computes Federal Alternative Minimum Tax (Form 6251):
 * 26% / 28% tentative minimum tax with exemption phase-out and Part III LTCG rate preservation.
 */
export function computeAmt(params: AmtParams): AmtResult {
  const {
    regularTaxableIncome,
    regularIncomeTax,
    netLtcg,
    ltcgBrackets,
    amtPreferenceItems,
    exemption,
    phaseOutStart,
    phaseOutRate,
    rate28Breakpoint,
  } = params;

  if (amtPreferenceItems < 0n || exemption < 0n || phaseOutStart < 0n || rate28Breakpoint <= 0n) {
    throw new InvalidTaxInputError('AMT parameters must be non-negative (and rate28Breakpoint positive).');
  }

  const amtiRaw = regularTaxableIncome + amtPreferenceItems;
  const amti = amtiRaw > 0n ? amtiRaw : 0n;

  const exemptionReduction = amti > phaseOutStart
    ? divideRound((amti - phaseOutStart) * phaseOutRate, RATE_SCALE)
    : 0n;
  const allowableExemption = exemption > exemptionReduction
    ? exemption - exemptionReduction
    : 0n;
  const amtTaxableExcess = amti > allowableExemption ? amti - allowableExemption : 0n;

  if (amtTaxableExcess === 0n) {
    return {
      amti,
      allowableExemption,
      amtTaxableExcess: 0n,
      tentativeMinimumTax: 0n,
      amtOwed: 0n,
    };
  }

  const clampedLtcg = netLtcg > 0n ? netLtcg : 0n;
  const amtOrdinaryExcess = amtTaxableExcess > clampedLtcg ? amtTaxableExcess - clampedLtcg : 0n;
  const amtLtcgExcess = amtTaxableExcess - amtOrdinaryExcess;

  const amtOrdinaryBrackets: TaxBracket[] = [
    { floor: 0n, rate: AMT_RATE_LOWER },
    { floor: rate28Breakpoint, rate: AMT_RATE_UPPER },
  ];
  const amtOrdinaryTax = computeBracketTax(amtOrdinaryExcess, amtOrdinaryBrackets).totalTax;
  const amtLtcgTax = amtLtcgExcess > 0n && ltcgBrackets.length > 0
    ? computeStackedBracketTax(amtOrdinaryExcess, amtLtcgExcess, ltcgBrackets).totalTax
    : 0n;

  const tentativeMinimumTax = amtOrdinaryTax + amtLtcgTax;
  const amtOwed = tentativeMinimumTax > regularIncomeTax
    ? tentativeMinimumTax - regularIncomeTax
    : 0n;

  return {
    amti,
    allowableExemption,
    amtTaxableExcess,
    tentativeMinimumTax,
    amtOwed,
  };
}
