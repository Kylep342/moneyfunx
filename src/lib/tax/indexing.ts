/**
 * Pure BigInt inflation indexing for tax brackets, schedules, jurisdiction rules,
 * and plugins using moneyfunx's shared inflation primitives.
 */

import {
  computePriceIndex,
  inflateAmount,
  type InflationLimitOptions,
  type InflationSchedule,
} from '../shared/inflation.js';
import type {
  ExemptionRule,
  FederalTaxDeductionRule,
  FilingStatus,
  JurisdictionTaxRule,
  PayrollTaxRule,
  PhaseOutRule,
  TaxBracket,
  TaxCredit,
  TaxJurisdictionPlugin,
  TaxSchedule,
} from './taxTypes.js';

function scaleDollarThreshold(
  amount: bigint,
  priceIndex: bigint,
  stepIncrement: bigint
): bigint {
  if (amount === 0n) {
    return 0n;
  }
  const inflated = inflateAmount(amount, priceIndex);
  if (stepIncrement > 0n) {
    return (inflated / stepIncrement) * stepIncrement;
  }
  return inflated;
}

function indexPhaseOutRule(
  rule: PhaseOutRule,
  priceIndex: bigint,
  stepIncrement: bigint
): PhaseOutRule {
  if (rule.mode === 'cliff') {
    return {
      mode: 'cliff',
      threshold: scaleDollarThreshold(rule.threshold, priceIndex, stepIncrement),
    };
  }

  if (rule.mode === 'linear') {
    const start = scaleDollarThreshold(rule.start, priceIndex, stepIncrement);
    const end = scaleDollarThreshold(rule.end, priceIndex, stepIncrement);
    return {
      mode: 'linear',
      start,
      end: end > start ? end : start + (stepIncrement > 0n ? stepIncrement : 1n),
    };
  }

  return {
    mode: 'step',
    start: scaleDollarThreshold(rule.start, priceIndex, stepIncrement),
    stepSize: rule.stepSize,
    reductionPerStep: rule.reductionPerStep,
  };
}

function indexBracketsWithPriceIndex(
  brackets: readonly TaxBracket[],
  priceIndex: bigint,
  stepIncrement: bigint
): TaxBracket[] {
  return brackets.map((bracket, idx) => ({
    floor: idx === 0 ? 0n : scaleDollarThreshold(bracket.floor, priceIndex, stepIncrement),
    rate: bracket.rate,
  }));
}

/**
 * Indexes progressive bracket floors forward/backward with inflation, preserving rates
 * and optionally applying IRS-style floor rounding via `stepIncrement`.
 */
export function indexBrackets(
  brackets: readonly TaxBracket[],
  inflation: InflationSchedule,
  period: number,
  periodsPerYear: number,
  options: InflationLimitOptions = {}
): TaxBracket[] {
  const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options;
  const priceIndex = computePriceIndex(period, inflation, periodsPerYear, {
    cadence,
    basePeriod,
  });
  return indexBracketsWithPriceIndex(brackets, priceIndex, stepIncrement);
}

/**
 * Indexes a simple TaxSchedule (brackets + optional standard deduction) with inflation.
 */
export function indexTaxSchedule(
  schedule: TaxSchedule,
  inflation: InflationSchedule,
  period: number,
  periodsPerYear: number,
  options: InflationLimitOptions = {}
): TaxSchedule {
  const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options;
  const priceIndex = computePriceIndex(period, inflation, periodsPerYear, {
    cadence,
    basePeriod,
  });

  return {
    ...schedule,
    brackets: indexBracketsWithPriceIndex(schedule.brackets, priceIndex, stepIncrement),
    ...(schedule.standardDeduction !== undefined
      ? {
          standardDeduction: scaleDollarThreshold(
            schedule.standardDeduction,
            priceIndex,
            stepIncrement
          ),
        }
      : {}),
  };
}

/**
 * Indexes all dollar thresholds on a declarative JurisdictionTaxRule (brackets,
 * deductions, exemptions, payroll wage caps, phase-out bounds, credits) while leaving rates untouched.
 */
export function indexJurisdictionRule(
  rule: JurisdictionTaxRule,
  inflation: InflationSchedule,
  period: number,
  periodsPerYear: number,
  options: InflationLimitOptions = {}
): JurisdictionTaxRule {
  const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options;
  const priceIndex = computePriceIndex(period, inflation, periodsPerYear, {
    cadence,
    basePeriod,
  });

  const indexed: JurisdictionTaxRule = {
    ...rule,
    ordinaryBrackets: indexBracketsWithPriceIndex(rule.ordinaryBrackets, priceIndex, stepIncrement),
  };

  if (rule.standardDeduction !== undefined) {
    indexed.standardDeduction = scaleDollarThreshold(
      rule.standardDeduction,
      priceIndex,
      stepIncrement
    );
  }

  if (rule.standardDeductionPhaseOut) {
    indexed.standardDeductionPhaseOut = indexPhaseOutRule(
      rule.standardDeductionPhaseOut,
      priceIndex,
      stepIncrement
    );
  }

  if (rule.exemption) {
    const ex: ExemptionRule = {
      kind: rule.exemption.kind,
      filerExemption: scaleDollarThreshold(
        rule.exemption.filerExemption,
        priceIndex,
        stepIncrement
      ),
      ...(rule.exemption.perDependent !== undefined
        ? {
            perDependent: scaleDollarThreshold(
              rule.exemption.perDependent,
              priceIndex,
              stepIncrement
            ),
          }
        : {}),
      ...(rule.exemption.phaseOut
        ? { phaseOut: indexPhaseOutRule(rule.exemption.phaseOut, priceIndex, stepIncrement) }
        : {}),
    };
    indexed.exemption = ex;
  }

  if (rule.federalTaxDeduction) {
    const ftd: FederalTaxDeductionRule = {
      ...(rule.federalTaxDeduction.cap !== undefined
        ? {
            cap: scaleDollarThreshold(
              rule.federalTaxDeduction.cap,
              priceIndex,
              stepIncrement
            ),
          }
        : {}),
      ...(rule.federalTaxDeduction.phaseOut
        ? {
            phaseOut: indexPhaseOutRule(
              rule.federalTaxDeduction.phaseOut,
              priceIndex,
              stepIncrement
            ),
          }
        : {}),
    };
    indexed.federalTaxDeduction = ftd;
  }

  if (rule.ltcgBrackets) {
    indexed.ltcgBrackets = indexBracketsWithPriceIndex(
      rule.ltcgBrackets,
      priceIndex,
      stepIncrement
    );
  }

  if (rule.payrollRules) {
    indexed.payrollRules = rule.payrollRules.map((p): PayrollTaxRule => ({
      ...p,
      ...(p.wageBaseCap !== undefined
        ? { wageBaseCap: scaleDollarThreshold(p.wageBaseCap, priceIndex, stepIncrement) }
        : {}),
    }));
  }

  if (rule.defaultCredits) {
    indexed.defaultCredits = rule.defaultCredits.map((c): TaxCredit => ({
      ...c,
      amount: scaleDollarThreshold(c.amount, priceIndex, stepIncrement),
      ...(c.phaseOut
        ? { phaseOut: indexPhaseOutRule(c.phaseOut, priceIndex, stepIncrement) }
        : {}),
    }));
  }

  return indexed;
}

/**
 * Indexes a TaxJurisdictionPlugin while preserving its optional escape-hatch hooks
 * (`adjustTaxableIncome`, `adjustTax`). If the plugin implements its own `index` method,
 * delegates to it (allowing statutory unindexed thresholds like NIIT to remain unindexed).
 */
export function indexTaxPlugin(
  plugin: TaxJurisdictionPlugin,
  inflation: InflationSchedule,
  period: number,
  periodsPerYear: number,
  options: InflationLimitOptions = {}
): TaxJurisdictionPlugin {
  if (plugin.index) {
    return plugin.index(inflation, period, periodsPerYear, options);
  }

  return {
    id: plugin.id,
    name: plugin.name,
    level: plugin.level,
    taxYear: plugin.taxYear,
    getRule: (filingStatus: FilingStatus): JurisdictionTaxRule =>
      indexJurisdictionRule(
        plugin.getRule(filingStatus),
        inflation,
        period,
        periodsPerYear,
        options
      ),
    ...(plugin.adjustTaxableIncome
      ? { adjustTaxableIncome: plugin.adjustTaxableIncome }
      : {}),
    ...(plugin.adjustTax ? { adjustTax: plugin.adjustTax } : {}),
  };
}
