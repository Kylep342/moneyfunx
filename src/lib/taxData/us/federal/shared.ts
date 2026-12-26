/**
 * Shared factory for US Federal income tax plugins:
 * - Ordinary + stacked LTCG brackets
 * - FICA (OASDI cap + Medicare + Additional Medicare) & Schedule SE coordination
 * - Section 199A QBI deduction (`adjustTaxableIncome` hook)
 * - Statutory unindexed 3.8% NIIT + Form 6251 AMT (`adjustTax` hook)
 */

import { RATE_SCALE } from '../../../constants.js';
import {
  computePriceIndex,
  inflateAmount,
  type InflationLimitOptions,
  type InflationSchedule,
} from '../../../shared/inflation.js';
import { divideRound } from '../../../shared/primitives.js';
import { computeAmt, computeQbiDeduction } from '../../../tax/federalMechanics.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  PayrollTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';

export interface UsFederalQbiParameters {
  thresholds: Record<FilingStatus, bigint>;
  phaseOutRanges: Record<FilingStatus, bigint>;
}

export interface UsFederalAmtParameters {
  exemptions: Record<FilingStatus, bigint>;
  phaseOutStarts: Record<FilingStatus, bigint>;
  /** Exemption phase-out rate scaled by RATE_SCALE (250_000n = 25% in 2025; 500_000n = 50% in 2026 under OBBBA). */
  phaseOutRate: bigint;
  rate28Breakpoints: Record<FilingStatus, bigint>;
}

export interface UsFederalYearData {
  taxYear: number;
  standardDeductions: Record<FilingStatus, bigint>;
  ordinaryBrackets: Record<FilingStatus, readonly TaxBracket[]>;
  ltcgBrackets: Record<FilingStatus, readonly TaxBracket[]>;
  socialSecurityWageBaseCap: bigint;
  qbi: UsFederalQbiParameters;
  amt: UsFederalAmtParameters;
}

const SOCIAL_SECURITY_RATE = 62_000n; // 6.2%
const MEDICARE_RATE = 14_500n; // 1.45%
const ADDITIONAL_MEDICARE_RATE = 9_000n; // 0.9%
const NIIT_RATE = 38_000n; // 3.8%

/** Statutory unindexed thresholds for Additional Medicare (0.9%) and NIIT (3.8%). */
const SURTAX_THRESHOLDS: Record<FilingStatus, bigint> = {
  single: 200_000_00n,
  marriedFilingJointly: 250_000_00n,
  marriedFilingSeparately: 125_000_00n,
  headOfHousehold: 200_000_00n,
};

function scaleThreshold(amount: bigint, priceIndex: bigint, stepIncrement: bigint): bigint {
  const inflated = inflateAmount(amount, priceIndex);
  if (stepIncrement > 0n) {
    return (inflated / stepIncrement) * stepIncrement;
  }
  return inflated;
}

function indexStatusMap(
  map: Record<FilingStatus, bigint>,
  priceIndex: bigint,
  stepIncrement: bigint
): Record<FilingStatus, bigint> {
  return {
    single: scaleThreshold(map.single, priceIndex, stepIncrement),
    marriedFilingJointly: scaleThreshold(map.marriedFilingJointly, priceIndex, stepIncrement),
    marriedFilingSeparately: scaleThreshold(map.marriedFilingSeparately, priceIndex, stepIncrement),
    headOfHousehold: scaleThreshold(map.headOfHousehold, priceIndex, stepIncrement),
  };
}

function computeFederalNiit(ctx: JurisdictionEvalContext): bigint {
  const { income, filingStatus } = ctx.input;
  const netInvestmentIncome =
    (income.investmentOrdinaryIncome ?? 0n) +
    ctx.capitalGainLoss.netShortTermGain +
    ctx.capitalGainLoss.netLongTermGain;

  if (netInvestmentIncome <= 0n) {
    return 0n;
  }

  const threshold = SURTAX_THRESHOLDS[filingStatus];
  if (ctx.federalAGI <= threshold) {
    return 0n;
  }

  const excessMagi = ctx.federalAGI - threshold;
  const niitBase = netInvestmentIncome < excessMagi ? netInvestmentIncome : excessMagi;
  return divideRound(niitBase * NIIT_RATE, RATE_SCALE);
}

function buildPayrollRules(
  filingStatus: FilingStatus,
  socialSecurityWageBaseCap: bigint
): PayrollTaxRule[] {
  return [
    {
      id: 'us-fica-oasdi',
      name: 'Social Security (OASDI)',
      rate: SOCIAL_SECURITY_RATE,
      wageBaseCap: socialSecurityWageBaseCap,
    },
    {
      id: 'us-fica-medicare',
      name: 'Medicare (HI)',
      rate: MEDICARE_RATE,
      additionalRate: ADDITIONAL_MEDICARE_RATE,
      additionalThreshold: SURTAX_THRESHOLDS[filingStatus],
    },
  ];
}

export function createUsFederalPlugin(data: UsFederalYearData): TaxJurisdictionPlugin {
  const makePlugin = (
    ruleResolver: (status: FilingStatus) => JurisdictionTaxRule,
    qbiParams: UsFederalQbiParameters,
    amtParams: UsFederalAmtParameters
  ): TaxJurisdictionPlugin => ({
    id: 'us-federal',
    name: `US Federal (${data.taxYear})`,
    level: 'federal',
    taxYear: data.taxYear,
    getRule: ruleResolver,
    adjustTaxableIncome: (taxableIncome: bigint, ctx: JurisdictionEvalContext): bigint => {
      const qbi = ctx.input.qualifiedBusinessIncome ?? 0n;
      if (qbi <= 0n || taxableIncome <= 0n) {
        return taxableIncome;
      }
      const status = ctx.input.filingStatus;
      const qbiDeduction = computeQbiDeduction({
        qualifiedBusinessIncome: qbi,
        taxableIncomeBeforeQbi: taxableIncome,
        netCapitalGains: ctx.capitalGainLoss.netLongTermGain,
        threshold: qbiParams.thresholds[status],
        phaseOutRange: qbiParams.phaseOutRanges[status],
        options: ctx.input.qbiOptions,
      });
      return taxableIncome > qbiDeduction ? taxableIncome - qbiDeduction : 0n;
    },
    adjustTax: (
      preliminaryTax: bigint,
      taxableIncome: bigint,
      ctx: JurisdictionEvalContext
    ): bigint => {
      const niit = computeFederalNiit(ctx);
      const status = ctx.input.filingStatus;
      const rule = ruleResolver(status);
      const stdDed = rule.standardDeduction ?? 0n;
      const itemized = ctx.input.itemizedDeductions ?? 0n;
      // Form 6251 Line 2a: standard deduction is added back to AMTI when not itemizing
      const stdDedAddback = itemized > stdDed ? 0n : stdDed;
      const amtAddbacks = stdDedAddback + (ctx.input.amtPreferenceItems ?? 0n);

      const amt = computeAmt({
        regularTaxableIncome: taxableIncome,
        regularIncomeTax: preliminaryTax,
        netLtcg: ctx.capitalGainLoss.netLongTermGain,
        ltcgBrackets: rule.ltcgBrackets ?? [],
        amtPreferenceItems: amtAddbacks,
        exemption: amtParams.exemptions[status],
        phaseOutStart: amtParams.phaseOutStarts[status],
        phaseOutRate: amtParams.phaseOutRate,
        rate28Breakpoint: amtParams.rate28Breakpoints[status],
      });

      return preliminaryTax + niit + amt.amtOwed;
    },
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin => {
      const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options ?? {};
      const priceIndex = computePriceIndex(period, inflation, periodsPerYear, {
        cadence,
        basePeriod,
      });

      const indexedQbi: UsFederalQbiParameters = {
        thresholds: indexStatusMap(qbiParams.thresholds, priceIndex, stepIncrement),
        phaseOutRanges: qbiParams.phaseOutRanges,
      };
      const indexedAmt: UsFederalAmtParameters = {
        exemptions: indexStatusMap(amtParams.exemptions, priceIndex, stepIncrement),
        phaseOutStarts: indexStatusMap(amtParams.phaseOutStarts, priceIndex, stepIncrement),
        phaseOutRate: amtParams.phaseOutRate,
        rate28Breakpoints: indexStatusMap(amtParams.rate28Breakpoints, priceIndex, stepIncrement),
      };

      return makePlugin(
        (status) =>
          indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, options),
        indexedQbi,
        indexedAmt
      );
    },
  });

  const baseGetRule = (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-federal',
    name: `US Federal (${data.taxYear})`,
    level: 'federal',
    taxYear: data.taxYear,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: data.ordinaryBrackets[filingStatus],
    standardDeduction: data.standardDeductions[filingStatus],
    allowItemizedDeduction: true,
    ltcgMode: 'separate',
    ltcgStacked: true,
    ltcgBrackets: data.ltcgBrackets[filingStatus],
    payrollRules: buildPayrollRules(filingStatus, data.socialSecurityWageBaseCap),
  });

  return makePlugin(baseGetRule, data.qbi, data.amt);
}
