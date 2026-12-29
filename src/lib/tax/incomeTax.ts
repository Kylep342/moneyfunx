/**
 * Multi-jurisdiction income tax waterfall orchestrator (Federal + State + Local)
 * supporting earned vs. unearned ordinary income, self-employment tax, Social Security
 * provisional-income taxability, Schedule D capital gain/loss netting, stacked or
 * standalone LTCG, FICA/payroll, deductions, exemptions, credits, and plugin hooks.
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxBracketsError, InvalidTaxInputError } from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import { computeBracketTax, computeStackedBracketTax, solveGrossForNet } from './brackets.js';
import {
  computeCapitalGainLossNetting,
  computeSelfEmploymentTax,
  computeTaxableSocialSecurity,
} from './federalMechanics.js';
import { computePayrollTax } from './payroll.js';
import { applyPhaseOut } from './phaseOut.js';
import type {
  BracketTaxResult,
  IncomeBucketKey,
  IncomeTaxGrossUpBaseInput,
  IncomeTaxGrossUpResult,
  IncomeTaxInput,
  IncomeTaxResult,
  JurisdictionEvalContext,
  JurisdictionTaxResult,
  JurisdictionTaxRule,
  MarginalTaxResult,
  PayrollTaxBreakdown,
  PreTaxDeltaOptions,
  PreTaxDeltaResult,
  SelfEmploymentTaxResult,
  TaxCredit,
  TaxJurisdictionPlugin,
} from './taxTypes.js';

const DEFAULT_MARGINAL_DELTA = 100_00n;

const ZERO_SE_TAX: SelfEmploymentTaxResult = {
  netEarningsFromSE: 0n,
  oasdiTax: 0n,
  medicareTax: 0n,
  additionalMedicareTax: 0n,
  totalTax: 0n,
  deductibleHalf: 0n,
};

function isTaxPlugin(
  item: JurisdictionTaxRule | TaxJurisdictionPlugin
): item is TaxJurisdictionPlugin {
  return typeof (item as TaxJurisdictionPlugin).getRule === 'function';
}

function emptyBracketResult(): BracketTaxResult {
  return {
    taxableIncome: 0n,
    totalTax: 0n,
    netIncome: 0n,
    effectiveRate: 0n,
    marginalRate: 0n,
    slices: [],
  };
}

function validateIncomeTaxInput(input: IncomeTaxInput): void {
  const {
    income,
    preTaxDeductions,
    itemizedDeductions,
    qualifiedBusinessIncome,
    qbiOptions,
    amtPreferenceItems,
    dependents,
    marginalDelta,
  } = input;

  const values: [string, bigint | undefined][] = [
    ['income.wages', income.wages],
    ['income.selfEmploymentIncome', income.selfEmploymentIncome],
    ['income.unearnedOrdinaryIncome', income.unearnedOrdinaryIncome],
    ['income.investmentOrdinaryIncome', income.investmentOrdinaryIncome],
    ['income.socialSecurityBenefits', income.socialSecurityBenefits],
    ['income.shortTermCapitalGains', income.shortTermCapitalGains],
    ['income.shortTermCapitalLosses', income.shortTermCapitalLosses],
    ['income.longTermCapitalGains', income.longTermCapitalGains],
    ['income.longTermCapitalLosses', income.longTermCapitalLosses],
    ['income.taxExemptIncome', income.taxExemptIncome],
    ['preTaxDeductions.incomeTaxOnly', preTaxDeductions?.incomeTaxOnly],
    ['preTaxDeductions.ficaAndIncomeTax', preTaxDeductions?.ficaAndIncomeTax],
    ['itemizedDeductions', itemizedDeductions],
    ['qualifiedBusinessIncome', qualifiedBusinessIncome],
    ['qbiOptions.w2WagesLimit', qbiOptions?.w2WagesLimit],
    ['amtPreferenceItems', amtPreferenceItems],
  ];

  for (const [label, val] of values) {
    if (val !== undefined && val < 0n) {
      throw new InvalidTaxInputError(`${label} must be non-negative.`);
    }
  }

  if (input.stateItemizedDeductions) {
    for (const [id, val] of Object.entries(input.stateItemizedDeductions)) {
      if (val < 0n) {
        throw new InvalidTaxInputError(`stateItemizedDeductions[${id}] must be non-negative.`);
      }
    }
  }

  if (dependents !== undefined && (!Number.isInteger(dependents) || dependents < 0)) {
    throw new InvalidTaxInputError('dependents must be a non-negative integer.');
  }

  if (marginalDelta !== undefined && marginalDelta <= 0n) {
    throw new InvalidTaxInputError('marginalDelta must be strictly positive.');
  }
}

function resolveCreditsForJurisdiction(
  rule: JurisdictionTaxRule,
  input: IncomeTaxInput
): readonly TaxCredit[] {
  const defaults = rule.defaultCredits ?? [];
  const customById = input.credits?.[rule.id] ?? [];
  const customByLevel = rule.level === 'federal' && rule.id !== 'federal'
    ? (input.credits?.federal ?? [])
    : [];
  return [...defaults, ...customById, ...customByLevel];
}

function resolveBaseIncome(
  rule: JurisdictionTaxRule,
  ctx: JurisdictionEvalContext
): bigint {
  const { income, preTaxDeductions } = ctx.input;
  const wages = income.wages ?? 0n;
  const seIncome = income.selfEmploymentIncome ?? 0n;
  const unearned = income.unearnedOrdinaryIncome ?? 0n;
  const investOrd = income.investmentOrdinaryIncome ?? 0n;
  const netStcg = ctx.capitalGainLoss.netShortTermGain;
  const netLtcg = ctx.capitalGainLoss.netLongTermGain;

  switch (rule.base) {
    case 'gross': {
      // Gross taxable income (excludes taxExemptIncome, Social Security, and FICA-exempt cafeteria deductions)
      const ficaExempt = preTaxDeductions?.ficaAndIncomeTax ?? 0n;
      const grossTaxable = wages + seIncome + unearned + investOrd + netStcg + netLtcg - ficaExempt;
      return grossTaxable > 0n ? grossTaxable : 0n;
    }
    case 'federalAGI':
      return ctx.federalAGI;
    case 'federalTaxableIncome':
      if (!ctx.federal) {
        return ctx.federalAGI;
      }
      return ctx.federal.ordinaryTaxableIncome + ctx.federal.ltcgTaxableIncome;
    case 'stateTaxableIncome':
    default: {
      const states = ctx.states ?? [];
      const targetState = rule.stateId
        ? states.find((s) => s.id === rule.stateId)
        : states[0];
      if (!targetState) {
        return ctx.federalAGI;
      }
      return targetState.ordinaryTaxableIncome + targetState.ltcgTaxableIncome;
    }
  }
}

/**
 * Evaluates a single jurisdiction rule or plugin within an evaluation context.
 */
export function computeJurisdictionTax(
  ruleOrPlugin: JurisdictionTaxRule | TaxJurisdictionPlugin,
  ctx: JurisdictionEvalContext
): JurisdictionTaxResult {
  const plugin = isTaxPlugin(ruleOrPlugin) ? ruleOrPlugin : undefined;
  const rule: JurisdictionTaxRule = isTaxPlugin(ruleOrPlugin)
    ? ruleOrPlugin.getRule(ctx.input.filingStatus)
    : ruleOrPlugin;

  const wages = ctx.input.income.wages ?? 0n;
  const netLtcg = ctx.capitalGainLoss.netLongTermGain;
  const ficaExempt = ctx.input.preTaxDeductions?.ficaAndIncomeTax ?? 0n;
  const dependents = BigInt(ctx.input.dependents ?? 0);

  // 1. Payroll / FICA taxes run strictly on earned W-2 wages minus FICA-exempt deductions
  const ficaTaxableWages = wages > ficaExempt ? wages - ficaExempt : 0n;
  const payrollTaxes: PayrollTaxBreakdown[] = rule.payrollRules?.length
    ? computePayrollTax(ficaTaxableWages, rule.payrollRules)
    : [];

  // Include Schedule SE self-employment tax on federal payroll totals when present
  if (rule.level === 'federal' && ctx.selfEmploymentTax.totalTax > 0n) {
    payrollTaxes.push({
      id: 'us-se-tax',
      name: 'Self-Employment Tax (Schedule SE)',
      taxableWages: ctx.selfEmploymentTax.netEarningsFromSE,
      baseTax: ctx.selfEmploymentTax.oasdiTax + ctx.selfEmploymentTax.medicareTax,
      additionalTax: ctx.selfEmploymentTax.additionalMedicareTax,
      totalTax: ctx.selfEmploymentTax.totalTax,
    });
  }

  const payrollTotalTax = payrollTaxes.reduce((sum, p) => sum + p.totalTax, 0n);

  // 2. Starting tax base
  const baseIncome = resolveBaseIncome(rule, ctx);

  // 3. Deductions (standard vs itemized, plus optional federal tax deduction)
  const rawStdDed = rule.standardDeduction ?? 0n;
  const stdDed = applyPhaseOut(rawStdDed, baseIncome, rule.standardDeductionPhaseOut);

  const allowItemized = rule.allowItemizedDeduction ?? (
    rule.base !== 'federalTaxableIncome' &&
    rule.base !== 'stateTaxableIncome' &&
    rule.standardDeduction !== undefined
  );
  const rawItemized = rule.level === 'federal'
    ? (ctx.input.itemizedDeductions ?? 0n)
    : (ctx.input.stateItemizedDeductions?.[rule.id] ?? ctx.input.itemizedDeductions ?? 0n);
  const itemized = allowItemized ? rawItemized : 0n;

  let deductionUsed = itemized > stdDed ? itemized : stdDed;

  if (rule.federalTaxDeduction && ctx.federal) {
    const fedIncomeTax = ctx.federal.ordinaryTax.totalTax + ctx.federal.ltcgTax.totalTax + ctx.federal.adjustmentTax;
    const positiveFedTax = fedIncomeTax > 0n ? fedIncomeTax : 0n;
    const cappedFedTax = rule.federalTaxDeduction.cap !== undefined && positiveFedTax > rule.federalTaxDeduction.cap
      ? rule.federalTaxDeduction.cap
      : positiveFedTax;
    deductionUsed += applyPhaseOut(cappedFedTax, baseIncome, rule.federalTaxDeduction.phaseOut);
  }

  // 4. Exemptions (deduction vs credit)
  let exemptionDeduction = 0n;
  let exemptionCredit = 0n;
  if (rule.exemption) {
    const rawExemption = rule.exemption.filerExemption +
      dependents * (rule.exemption.perDependent ?? 0n);
    const phasedExemption = applyPhaseOut(rawExemption, baseIncome, rule.exemption.phaseOut);
    if (rule.exemption.kind === 'deduction') {
      exemptionDeduction = phasedExemption;
    } else {
      exemptionCredit = phasedExemption;
    }
  }

  // 5. Partial or full LTCG exclusion before taxable split
  const ltcgMode = rule.ltcgMode ?? 'ordinary';
  let ltcgExcluded = 0n;
  if (ltcgMode === 'excluded') {
    ltcgExcluded = netLtcg;
  } else if (rule.ltcgExclusionRate !== undefined && rule.ltcgExclusionRate > 0n && netLtcg > 0n) {
    if (rule.ltcgExclusionRate > RATE_SCALE) {
      throw new InvalidTaxInputError('ltcgExclusionRate must be between 0n and RATE_SCALE.');
    }
    ltcgExcluded = divideRound(netLtcg * rule.ltcgExclusionRate, RATE_SCALE);
  }
  const taxableLtcgCap = netLtcg - ltcgExcluded;

  const rawTotalTaxable = baseIncome - ltcgExcluded - deductionUsed - exemptionDeduction;
  let totalTaxable = rawTotalTaxable > 0n ? rawTotalTaxable : 0n;

  if (plugin?.adjustTaxableIncome) {
    totalTaxable = plugin.adjustTaxableIncome(totalTaxable, ctx);
    if (totalTaxable < 0n) {
      totalTaxable = 0n;
    }
  }

  // 6. Split ordinary vs separate LTCG taxable income
  let ordinaryTaxableIncome = totalTaxable;
  let ltcgTaxableIncome = 0n;
  let ordinaryTax: BracketTaxResult = emptyBracketResult();
  let ltcgTax: BracketTaxResult = emptyBracketResult();

  if (ltcgMode === 'separate') {
    if (!rule.ltcgBrackets || rule.ltcgBrackets.length === 0) {
      throw new InvalidTaxBracketsError(
        `Jurisdiction ${rule.id} uses ltcgMode 'separate' but provides no ltcgBrackets.`
      );
    }

    const stacked = rule.ltcgStacked ?? true;
    if (!stacked && rule.ordinaryBrackets.length === 0) {
      // Standalone LTCG-only jurisdiction (e.g., WA capital gains excise tax)
      ordinaryTaxableIncome = 0n;
      const netLtcgAfterDed = taxableLtcgCap > deductionUsed ? taxableLtcgCap - deductionUsed : 0n;
      ltcgTaxableIncome = netLtcgAfterDed;
      ltcgTax = computeBracketTax(ltcgTaxableIncome, rule.ltcgBrackets);
    } else {
      // IRS Qualified Dividends & Capital Gain Worksheet ordering:
      // leftover deductions reduce LTCG when ordinary income < deductions
      ordinaryTaxableIncome = totalTaxable > taxableLtcgCap ? totalTaxable - taxableLtcgCap : 0n;
      ltcgTaxableIncome = totalTaxable - ordinaryTaxableIncome;

      if (rule.ordinaryBrackets.length > 0) {
        ordinaryTax = computeBracketTax(ordinaryTaxableIncome, rule.ordinaryBrackets);
      }
      ltcgTax = stacked
        ? computeStackedBracketTax(ordinaryTaxableIncome, ltcgTaxableIncome, rule.ltcgBrackets)
        : computeBracketTax(ltcgTaxableIncome, rule.ltcgBrackets);
    }
  } else if (rule.ordinaryBrackets.length > 0) {
    ordinaryTax = computeBracketTax(ordinaryTaxableIncome, rule.ordinaryBrackets);
  } else {
    // No income tax jurisdiction (e.g., TX, FL)
    ordinaryTaxableIncome = 0n;
  }

  // 7. Preliminary income tax + optional plugin adjustTax hook (e.g., NIIT, AMT, CA MHSA, NY recapture)
  const preliminaryIncomeTax = ordinaryTax.totalTax + ltcgTax.totalTax;
  const adjustedIncomeTax = plugin?.adjustTax
    ? plugin.adjustTax(preliminaryIncomeTax, ordinaryTaxableIncome + ltcgTaxableIncome, ctx)
    : preliminaryIncomeTax;
  const adjustmentTax = adjustedIncomeTax - preliminaryIncomeTax;

  // 8. Credits (exemption credits + defaultCredits + user credits)
  const allCredits: TaxCredit[] = [
    ...(exemptionCredit > 0n
      ? [{ id: 'exemption-credit', name: 'Exemption Credit', amount: exemptionCredit, refundable: false }]
      : []),
    ...resolveCreditsForJurisdiction(rule, ctx.input),
  ];

  let nonRefundableTotal = 0n;
  let refundableTotal = 0n;
  for (const credit of allCredits) {
    const effective = applyPhaseOut(credit.amount, baseIncome, credit.phaseOut);
    if (credit.refundable) {
      refundableTotal += effective;
    } else {
      nonRefundableTotal += effective;
    }
  }

  const positiveIncomeTax = adjustedIncomeTax > 0n ? adjustedIncomeTax : 0n;
  const appliedNonRefundable = nonRefundableTotal > positiveIncomeTax
    ? positiveIncomeTax
    : nonRefundableTotal;
  const incomeTaxAfterCredits = adjustedIncomeTax - appliedNonRefundable - refundableTotal;
  const creditsApplied = appliedNonRefundable + refundableTotal;

  const totalTax = incomeTaxAfterCredits + payrollTotalTax;
  const effectiveRate = ctx.grossIncome > 0n
    ? divideRound(totalTax * RATE_SCALE, ctx.grossIncome)
    : 0n;

  return {
    id: rule.id,
    name: rule.name,
    level: rule.level,
    baseIncome,
    deductionUsed,
    exemptionDeduction,
    ordinaryTaxableIncome,
    ltcgTaxableIncome,
    ordinaryTax,
    ltcgTax,
    payrollTaxes,
    payrollTotalTax,
    adjustmentTax,
    creditsApplied,
    totalTax,
    effectiveRate,
    marginalOrdinaryRate: ordinaryTax.marginalRate,
  };
}

function evaluateIncomeTaxCore(input: IncomeTaxInput): Omit<IncomeTaxResult, 'marginalRate'> {
  validateIncomeTaxInput(input);

  const { income, preTaxDeductions } = input;
  const wages = income.wages ?? 0n;
  const seIncome = income.selfEmploymentIncome ?? 0n;
  const unearned = income.unearnedOrdinaryIncome ?? 0n;
  const investOrd = income.investmentOrdinaryIncome ?? 0n;
  const ssBenefits = income.socialSecurityBenefits ?? 0n;
  const taxExempt = income.taxExemptIncome ?? 0n;

  // 1. Schedule D capital gain / loss netting
  const capitalGainLoss = computeCapitalGainLossNetting(income, input.filingStatus);

  // 2. Schedule SE self-employment tax (coordinated with federal payroll caps/thresholds)
  const federalRule: JurisdictionTaxRule = isTaxPlugin(input.federal)
    ? input.federal.getRule(input.filingStatus)
    : input.federal;
  const ficaExempt = preTaxDeductions?.ficaAndIncomeTax ?? 0n;
  const w2FicaWages = wages > ficaExempt ? wages - ficaExempt : 0n;

  let selfEmploymentTax = ZERO_SE_TAX;
  if (seIncome > 0n && federalRule.payrollRules?.length) {
    const oasdiRule = federalRule.payrollRules.find((r) => r.wageBaseCap !== undefined);
    const medRule = federalRule.payrollRules.find((r) => r.additionalThreshold !== undefined);
    const ssCap = oasdiRule?.wageBaseCap ?? 0n;
    const addlMedThreshold = medRule?.additionalThreshold ?? 0n;
    selfEmploymentTax = computeSelfEmploymentTax(seIncome, w2FicaWages, ssCap, addlMedThreshold);
  }

  // 3. Pre-Social-Security MAGI and IRS Pub 915 provisional income taxability
  const totalPreTax = (preTaxDeductions?.incomeTaxOnly ?? 0n) + ficaExempt;
  const rawOtherAgi =
    wages +
    seIncome -
    selfEmploymentTax.deductibleHalf +
    unearned +
    investOrd +
    capitalGainLoss.netShortTermGain +
    capitalGainLoss.netLongTermGain -
    capitalGainLoss.ordinaryLossDeduction -
    totalPreTax;
  const otherModifiedAgi = rawOtherAgi > 0n ? rawOtherAgi : 0n;

  const ssTaxability = computeTaxableSocialSecurity(
    ssBenefits,
    otherModifiedAgi,
    taxExempt,
    input.filingStatus
  );
  const taxableSocialSecurity = ssTaxability.taxableBenefits;

  const federalAGI = otherModifiedAgi + taxableSocialSecurity;
  const grossIncome =
    wages +
    seIncome +
    unearned +
    investOrd +
    ssBenefits +
    capitalGainLoss.netShortTermGain +
    capitalGainLoss.netLongTermGain +
    taxExempt;

  const fedCtx: JurisdictionEvalContext = {
    input,
    grossIncome,
    federalAGI,
    taxableSocialSecurity,
    capitalGainLoss,
    selfEmploymentTax,
  };
  const federal = computeJurisdictionTax(input.federal, fedCtx);

  const stateCtx: JurisdictionEvalContext = {
    ...fedCtx,
    federal,
  };
  const states = (input.states ?? []).map((s) => computeJurisdictionTax(s, stateCtx));

  const localCtx: JurisdictionEvalContext = {
    ...stateCtx,
    states,
  };
  const locals = (input.locals ?? []).map((l) => computeJurisdictionTax(l, localCtx));

  const totalTax = federal.totalTax +
    states.reduce((sum, s) => sum + s.totalTax, 0n) +
    locals.reduce((sum, l) => sum + l.totalTax, 0n);

  const netIncome = grossIncome - totalTax;
  const effectiveRate = grossIncome > 0n
    ? divideRound(totalTax * RATE_SCALE, grossIncome)
    : 0n;

  return {
    filingStatus: input.filingStatus,
    grossIncome,
    federalAGI,
    taxableSocialSecurity,
    capitalGainLoss,
    selfEmploymentTax,
    federal,
    states,
    locals,
    totalTax,
    netIncome,
    effectiveRate,
  };
}

/**
 * Computes the exact combined marginal tax delta and effective marginal rate across all
 * jurisdictions when adding `delta` (in cents) to a specific income bucket.
 * Accurately captures FICA/SE caps, Social Security tax torpedo, NIIT thresholds,
 * QBI/AMT phase-outs, and state/federal coupling.
 */
export function computeEffectiveMarginalRate(
  input: IncomeTaxInput,
  delta: bigint = DEFAULT_MARGINAL_DELTA,
  bucket: IncomeBucketKey = 'wages'
): MarginalTaxResult {
  if (delta <= 0n) {
    throw new InvalidTaxInputError('delta must be strictly positive.');
  }

  const base = evaluateIncomeTaxCore(input);
  const bumpedInput: IncomeTaxInput = {
    ...input,
    income: {
      ...input.income,
      [bucket]: (input.income[bucket] ?? 0n) + delta,
    },
  };
  const bumped = evaluateIncomeTaxCore(bumpedInput);
  const taxDelta = bumped.totalTax - base.totalTax;
  const effectiveMarginalRate = divideRound(taxDelta * RATE_SCALE, delta);

  return {
    taxDelta,
    effectiveMarginalRate,
  };
}

/**
 * Orchestrates the full multi-jurisdiction income tax calculation (Federal -> States -> Locals)
 * and computes combined effective and marginal tax rates.
 */
export function computeIncomeTax(input: IncomeTaxInput): IncomeTaxResult {
  const core = evaluateIncomeTaxCore(input);
  const delta = input.marginalDelta ?? DEFAULT_MARGINAL_DELTA;

  let marginalBucket: IncomeBucketKey = 'wages';
  if ((input.income.wages ?? 0n) === 0n) {
    if ((input.income.selfEmploymentIncome ?? 0n) > 0n) {
      marginalBucket = 'selfEmploymentIncome';
    } else if ((input.income.unearnedOrdinaryIncome ?? 0n) > 0n) {
      marginalBucket = 'unearnedOrdinaryIncome';
    }
  }

  const bumpedInput: IncomeTaxInput = {
    ...input,
    income: {
      ...input.income,
      [marginalBucket]: (input.income[marginalBucket] ?? 0n) + delta,
    },
  };
  const bumped = evaluateIncomeTaxCore(bumpedInput);
  const marginalRate = divideRound((bumped.totalTax - core.totalTax) * RATE_SCALE, delta);

  return {
    ...core,
    marginalRate,
  };
}

/**
 * Compares a candidate pre-tax contribution against a baseline (default 0n,
 * i.e. Traditional vs. Roth) across all configured jurisdictions, returning
 * exact tax savings, effective savings rate, and take-home cashflow deltas.
 */
export function computePreTaxDelta(
  input: IncomeTaxInput,
  options: PreTaxDeltaOptions
): PreTaxDeltaResult {
  const {
    candidateAmount,
    bucket = 'incomeTaxOnly',
    baselineAmount = 0n,
    postTaxDeductions = 0n,
  } = options;

  if (candidateAmount < 0n || baselineAmount < 0n || postTaxDeductions < 0n) {
    throw new InvalidTaxInputError(
      'candidateAmount, baselineAmount, and postTaxDeductions must be non-negative.'
    );
  }

  const otherBucket = bucket === 'incomeTaxOnly' ? 'ficaAndIncomeTax' : 'incomeTaxOnly';
  const otherAmount = input.preTaxDeductions?.[otherBucket] ?? 0n;

  const baselineInput: IncomeTaxInput = {
    ...input,
    preTaxDeductions: {
      ...input.preTaxDeductions,
      [bucket]: baselineAmount,
    },
  };
  const candidateInput: IncomeTaxInput = {
    ...input,
    preTaxDeductions: {
      ...input.preTaxDeductions,
      [bucket]: candidateAmount,
    },
  };

  const baselineTax = computeIncomeTax(baselineInput);
  const candidateTax = computeIncomeTax(candidateInput);

  const contributionDelta = candidateAmount - baselineAmount;
  const taxSavings = baselineTax.totalTax - candidateTax.totalTax;
  const absDelta = contributionDelta < 0n ? -contributionDelta : contributionDelta;
  const effectiveSavingsRate = absDelta > 0n
    ? divideRound(taxSavings * RATE_SCALE, absDelta)
    : 0n;

  const rawBaselineTakeHome =
    baselineTax.netIncome - baselineAmount - otherAmount - postTaxDeductions;
  const rawCandidateTakeHome =
    candidateTax.netIncome - candidateAmount - otherAmount - postTaxDeductions;
  const baselineTakeHome = rawBaselineTakeHome > 0n ? rawBaselineTakeHome : 0n;
  const candidateTakeHome = rawCandidateTakeHome > 0n ? rawCandidateTakeHome : 0n;

  return {
    baselineAmount,
    candidateAmount,
    contributionDelta,
    baselineTax,
    candidateTax,
    taxSavings,
    effectiveSavingsRate,
    baselineTakeHome,
    candidateTakeHome,
    takeHomeDelta: candidateTakeHome - baselineTakeHome,
  };
}

/**
 * Solves for the minimum non-negative gross income in `bucket` (default `'wages'`)
 * required so that full multi-jurisdiction `computeIncomeTax(...).netIncome >= targetNet`.
 */
export function solveIncomeTaxGrossUp(
  targetNet: bigint,
  baseInput: IncomeTaxGrossUpBaseInput,
  bucket: IncomeBucketKey = 'wages'
): IncomeTaxGrossUpResult {
  if (targetNet < 0n) {
    throw new InvalidTaxInputError('targetNet must be non-negative.');
  }

  const { baselineIncome, ...taxInputRest } = baseInput;

  const evalInput = (grossForBucket: bigint): IncomeTaxInput => ({
    ...taxInputRest,
    income: {
      ...(baselineIncome ?? {}),
      [bucket]: grossForBucket,
    },
  });

  if (targetNet === 0n) {
    return {
      targetNet,
      requiredGrossForBucket: 0n,
      result: computeIncomeTax(evalInput(0n)),
    };
  }

  const solved = solveGrossForNet(targetNet, (grossForBucket) => {
    const res = evaluateIncomeTaxCore(evalInput(grossForBucket));
    return grossForBucket - res.netIncome;
  });

  return {
    targetNet,
    requiredGrossForBucket: solved.grossIncome,
    result: computeIncomeTax(evalInput(solved.grossIncome)),
  };
}
