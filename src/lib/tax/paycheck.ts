/**
 * Pure BigInt check-by-check YTD paycheck schedule simulator with cumulative
 * FICA delta reconciliation (zero rounding drift across OASDI cap and
 * Additional Medicare thresholds) and percent-mode 401(k) cap detection.
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxInputError } from '../errors.js';
import { divideRound, getPaymentStream } from '../shared/primitives.js';
import { computeIncomeTax } from './incomeTax.js';
import type {
  IncomeTaxInput,
  JurisdictionTaxRule,
  PaycheckMilestone,
  PaycheckPeriodRecord,
  PaycheckScheduleInput,
  PaycheckScheduleResult,
  TaxJurisdictionPlugin,
} from './taxTypes.js';

function isTaxPlugin(
  item: JurisdictionTaxRule | TaxJurisdictionPlugin
): item is TaxJurisdictionPlugin {
  return typeof (item as TaxJurisdictionPlugin).getRule === 'function';
}

function distributePeriodAmount(
  annualTotal: bigint,
  periodsPerYear: number,
  period: number
): bigint {
  const n = BigInt(periodsPerYear);
  const base = annualTotal / n;
  return period === periodsPerYear ? annualTotal - base * (n - 1n) : base;
}

/**
 * Distributes `annualTotal` proportionally to `weights`, placing any integer-division
 * remainder on the final positive-weight period for exact zero-drift reconciliation.
 * When all weights are equal, reduces identically to `distributePeriodAmount`.
 * When all weights are 0n, falls back to even distribution across all periods.
 */
function distributeByWeights(
  annualTotal: bigint,
  weights: readonly bigint[]
): bigint[] {
  const n = weights.length;
  let totalWeight = 0n;
  let lastPositiveIdx = -1;
  for (let i = 0; i < n; i++) {
    if (weights[i] > 0n) {
      totalWeight += weights[i];
      lastPositiveIdx = i;
    }
  }

  if (totalWeight === 0n) {
    const even: bigint[] = [];
    for (let p = 1; p <= n; p++) {
      even.push(distributePeriodAmount(annualTotal, n, p));
    }
    return even;
  }

  const result: bigint[] = [];
  let allocated = 0n;
  for (let i = 0; i < n; i++) {
    if (weights[i] === 0n) {
      result.push(0n);
    } else if (i === lastPositiveIdx) {
      result.push(annualTotal - allocated);
    } else {
      const share = (annualTotal * weights[i]) / totalWeight;
      allocated += share;
      result.push(share);
    }
  }
  return result;
}

function validatePaycheckInput(input: PaycheckScheduleInput): void {
  const {
    periodsPerYear,
    preTax401k,
    annualPostTaxDeductions,
    employerMatchRate,
    periodWageOverrides,
  } = input;

  if (!Number.isInteger(periodsPerYear) || periodsPerYear < 1) {
    throw new InvalidTaxInputError('periodsPerYear must be a positive integer.');
  }

  if (annualPostTaxDeductions !== undefined && annualPostTaxDeductions < 0n) {
    throw new InvalidTaxInputError('annualPostTaxDeductions must be non-negative.');
  }

  if (
    employerMatchRate !== undefined &&
    (employerMatchRate < 0n || employerMatchRate > RATE_SCALE)
  ) {
    throw new InvalidTaxInputError('employerMatchRate must be between 0n and RATE_SCALE.');
  }

  if (preTax401k) {
    if (preTax401k.mode === 'annual') {
      if (preTax401k.annualAmount < 0n) {
        throw new InvalidTaxInputError('preTax401k.annualAmount must be non-negative.');
      }
    } else {
      if (preTax401k.rate < 0n || preTax401k.rate > RATE_SCALE) {
        throw new InvalidTaxInputError('preTax401k.rate must be between 0n and RATE_SCALE.');
      }
      if (preTax401k.annualCap < 0n) {
        throw new InvalidTaxInputError('preTax401k.annualCap must be non-negative.');
      }
    }
  }

  if (periodWageOverrides) {
    for (const [periodKey, amount] of Object.entries(periodWageOverrides)) {
      const periodNum = Number(periodKey);
      if (!Number.isInteger(periodNum) || periodNum < 1 || periodNum > periodsPerYear) {
        throw new InvalidTaxInputError(
          `periodWageOverrides key "${periodKey}" must be an integer between 1 and ${periodsPerYear}.`
        );
      }
      if (amount < 0n) {
        throw new InvalidTaxInputError(
          `periodWageOverrides[${periodKey}] must be non-negative.`
        );
      }
    }
  }
}

/**
 * Simulates a check-by-check YTD paycheck schedule across `periodsPerYear` pay periods,
 * reconciling every tax and deduction column to exact annual `computeIncomeTax` totals
 * with zero rounding drift.
 */
export function computePaycheckSchedule(
  input: PaycheckScheduleInput
): PaycheckScheduleResult {
  validatePaycheckInput(input);

  const {
    taxInput,
    periodsPerYear,
    preTax401k,
    annualPostTaxDeductions = 0n,
    employerMatchRate = 0n,
    wageSchedule,
    periodWageOverrides,
  } = input;

  // 1. Resolve per-period W-2 wages (from wageSchedule if provided, otherwise evenly distributed + overrides)
  const baseAnnualWages = taxInput.income.wages ?? 0n;
  const periodW2Wages: bigint[] = [];
  let totalAnnualW2Wages = 0n;
  const wageStream = wageSchedule !== undefined ? getPaymentStream(wageSchedule, 0n)() : null;

  for (let p = 1; p <= periodsPerYear; p++) {
    let baseCheck: bigint;
    if (wageStream !== null) {
      const next = wageStream.next({ period: p, balance: 0n });
      baseCheck = next.done ? 0n : next.value;
      if (baseCheck < 0n) {
        throw new InvalidTaxInputError(
          `wageSchedule yielded negative wages (${baseCheck}) for period ${p}.`
        );
      }
    } else {
      baseCheck = distributePeriodAmount(baseAnnualWages, periodsPerYear, p);
    }
    const extraCheck = periodWageOverrides?.[p] ?? 0n;
    const checkWages = baseCheck + extraCheck;
    periodW2Wages.push(checkWages);
    totalAnnualW2Wages += checkWages;
  }

  // Paid-check indicator weights (1n on W-2 paid checks, 0n on $0 layoff/unpaid checks)
  const paidCheckWeights = periodW2Wages.map((w) => (w > 0n ? 1n : 0n));

  // 2. Resolve per-period pre-tax 401(k) deferrals (pre-pass for percent mode so annualTaxResult reflects exact total)
  let period401k: bigint[] = [];
  let effectiveIncomeTaxOnly = taxInput.preTaxDeductions?.incomeTaxOnly ?? 0n;
  let preTax401kCapPeriod: number | null = null;

  if (preTax401k) {
    if (preTax401k.mode === 'annual') {
      effectiveIncomeTaxOnly = preTax401k.annualAmount;
      period401k = distributeByWeights(preTax401k.annualAmount, paidCheckWeights);
    } else {
      let ytd401k = 0n;
      for (let p = 1; p <= periodsPerYear; p++) {
        const w2 = periodW2Wages[p - 1];
        const raw = divideRound(w2 * preTax401k.rate, RATE_SCALE);
        const room = preTax401k.annualCap > ytd401k ? preTax401k.annualCap - ytd401k : 0n;
        const deferral = raw < room ? raw : room;
        const prevYtd = ytd401k;
        ytd401k += deferral;
        period401k.push(deferral);

        if (
          preTax401k.annualCap > 0n &&
          preTax401kCapPeriod === null &&
          p < periodsPerYear &&
          prevYtd < preTax401k.annualCap &&
          ytd401k >= preTax401k.annualCap
        ) {
          preTax401kCapPeriod = p;
        }
      }
      effectiveIncomeTaxOnly = ytd401k;
    }
  } else {
    period401k = distributeByWeights(effectiveIncomeTaxOnly, paidCheckWeights);
  }

  // 3. Compute exact annual tax result using effective W-2 wages and pre-tax 401(k)
  const effectiveTaxInput: IncomeTaxInput = {
    ...taxInput,
    income: {
      ...taxInput.income,
      wages: totalAnnualW2Wages,
    },
    preTaxDeductions: {
      ...taxInput.preTaxDeductions,
      incomeTaxOnly: effectiveIncomeTaxOnly,
    },
  };
  const annualTaxResult = computeIncomeTax(effectiveTaxInput);

  // 4. Read payroll rule parameters from federal rule for cumulative FICA delta math
  const federalRule: JurisdictionTaxRule = isTaxPlugin(effectiveTaxInput.federal)
    ? effectiveTaxInput.federal.getRule(effectiveTaxInput.filingStatus)
    : effectiveTaxInput.federal;
  const payrollRules = federalRule.payrollRules ?? [];
  const oasdiRule = payrollRules.find((r) => r.wageBaseCap !== undefined);
  const medicareRule = payrollRules.find((r) => r !== oasdiRule);

  const oasdiRate = oasdiRule?.rate ?? 0n;
  const oasdiCap = oasdiRule?.wageBaseCap ?? 0n;
  const medicareRate = medicareRule?.rate ?? 0n;
  const addlMedicareRate = medicareRule?.additionalRate ?? 0n;
  const addlMedicareThreshold = medicareRule?.additionalThreshold ?? 0n;

  // Annual non-FICA tax totals to distribute with exact final-check reconciliation
  const annualFederalIncomeTax =
    annualTaxResult.federal.totalTax - annualTaxResult.federal.payrollTotalTax;
  const annualSelfEmploymentTax = annualTaxResult.selfEmploymentTax.totalTax;
  const annualStateTax = annualTaxResult.states.reduce((sum, s) => sum + s.totalTax, 0n);
  const annualLocalTax = annualTaxResult.locals.reduce((sum, l) => sum + l.totalTax, 0n);
  const annualPreTaxFica = effectiveTaxInput.preTaxDeductions?.ficaAndIncomeTax ?? 0n;
  const annualNonWageGross = annualTaxResult.grossIncome - totalAnnualW2Wages;

  // Fixed annual payroll deductions distribute across paid W-2 checks (0n on $0 unpaid periods)
  const periodPreTaxFica = distributeByWeights(annualPreTaxFica, paidCheckWeights);
  const periodPostTax = distributeByWeights(annualPostTaxDeductions, paidCheckWeights);
  const periodNonWageGross: bigint[] = [];
  const periodGrossPay: bigint[] = [];
  const periodTaxableWeights: bigint[] = [];

  for (let p = 1; p <= periodsPerYear; p++) {
    const nonWage = distributePeriodAmount(annualNonWageGross, periodsPerYear, p);
    const gross = periodW2Wages[p - 1] + nonWage;
    const preTax = period401k[p - 1] + periodPreTaxFica[p - 1];
    periodNonWageGross.push(nonWage);
    periodGrossPay.push(gross);
    periodTaxableWeights.push(gross > preTax ? gross - preTax : 0n);
  }

  // When wageSchedule is supplied, distribute income tax withholding proportionally to each
  // check's taxable wages (reduces identically to even distribution when checks are uniform,
  // and ensures $0 layoff periods carry $0 withholding while reconciling on the last paid check).
  const hasTaxableWeight = periodTaxableWeights.some((w) => w > 0n);
  const incomeTaxWeights = hasTaxableWeight ? periodTaxableWeights : periodGrossPay;
  const periodFederalIncomeTax =
    wageSchedule !== undefined
      ? distributeByWeights(annualFederalIncomeTax, incomeTaxWeights)
      : null;
  const periodStateTax =
    wageSchedule !== undefined
      ? distributeByWeights(annualStateTax, incomeTaxWeights)
      : null;
  const periodLocalTax =
    wageSchedule !== undefined
      ? distributeByWeights(annualLocalTax, incomeTaxWeights)
      : null;

  // 5. Simulate each pay period using cumulative FICA deltas
  const records: PaycheckPeriodRecord[] = [];
  let ytdGross = 0n;
  let ytdFicaWages = 0n;
  let ytdPreTax401k = 0n;
  let ytdNetDeposit = 0n;
  let ytdOasdi = 0n;
  let ytdMedicare = 0n;
  let ytdAddlMedicare = 0n;
  let annualEmployerMatch = 0n;
  let oasdiCapPeriod: number | null = null;
  let additionalMedicarePeriod: number | null = null;

  for (let p = 1; p <= periodsPerYear; p++) {
    const checkW2 = periodW2Wages[p - 1];
    const grossPay = periodGrossPay[p - 1];
    const preTax401kAmount = period401k[p - 1];
    const preTaxFica = periodPreTaxFica[p - 1];
    const postTaxDeductions = periodPostTax[p - 1];
    const employerMatch = employerMatchRate > 0n
      ? divideRound(checkW2 * employerMatchRate, RATE_SCALE)
      : 0n;
    annualEmployerMatch += employerMatch;

    const checkFicaWages = checkW2 > preTaxFica ? checkW2 - preTaxFica : 0n;
    const prevYtdFicaWages = ytdFicaWages;
    ytdFicaWages += checkFicaWages;

    const milestones: PaycheckMilestone[] = [];

    // Cumulative OASDI delta (guarantees 0n after cap and exact annual sum)
    const cappedYtd = oasdiCap > 0n && ytdFicaWages > oasdiCap ? oasdiCap : ytdFicaWages;
    const targetCumOasdi = oasdiRate > 0n && cappedYtd > 0n
      ? divideRound(cappedYtd * oasdiRate, RATE_SCALE)
      : 0n;
    const oasdiTax = targetCumOasdi > ytdOasdi ? targetCumOasdi - ytdOasdi : 0n;
    ytdOasdi += oasdiTax;

    if (
      oasdiCap > 0n &&
      oasdiCapPeriod === null &&
      prevYtdFicaWages < oasdiCap &&
      ytdFicaWages >= oasdiCap
    ) {
      oasdiCapPeriod = p;
      milestones.push('oasdiCapHit');
    }

    // Cumulative Base Medicare delta
    const targetCumMedicare = medicareRate > 0n && ytdFicaWages > 0n
      ? divideRound(ytdFicaWages * medicareRate, RATE_SCALE)
      : 0n;
    const medicareTax = targetCumMedicare > ytdMedicare ? targetCumMedicare - ytdMedicare : 0n;
    ytdMedicare += medicareTax;

    // Cumulative Additional Medicare (+0.9%) delta
    const ytdOverAddl =
      addlMedicareRate > 0n && addlMedicareThreshold > 0n && ytdFicaWages > addlMedicareThreshold
        ? ytdFicaWages - addlMedicareThreshold
        : 0n;
    const targetCumAddlMed = ytdOverAddl > 0n
      ? divideRound(ytdOverAddl * addlMedicareRate, RATE_SCALE)
      : 0n;
    const additionalMedicareTax = targetCumAddlMed > ytdAddlMedicare
      ? targetCumAddlMed - ytdAddlMedicare
      : 0n;
    ytdAddlMedicare += additionalMedicareTax;

    if (
      addlMedicareRate > 0n &&
      addlMedicareThreshold > 0n &&
      additionalMedicarePeriod === null &&
      prevYtdFicaWages <= addlMedicareThreshold &&
      ytdFicaWages > addlMedicareThreshold
    ) {
      additionalMedicarePeriod = p;
      milestones.push('additionalMedicareStarted');
    }

    if (preTax401kCapPeriod === p) {
      milestones.push('preTax401kCapHit');
    }

    const federalIncomeTax = periodFederalIncomeTax !== null
      ? periodFederalIncomeTax[p - 1]
      : distributePeriodAmount(annualFederalIncomeTax, periodsPerYear, p);
    const selfEmploymentTax = distributePeriodAmount(annualSelfEmploymentTax, periodsPerYear, p);
    const stateTax = periodStateTax !== null
      ? periodStateTax[p - 1]
      : distributePeriodAmount(annualStateTax, periodsPerYear, p);
    const localTax = periodLocalTax !== null
      ? periodLocalTax[p - 1]
      : distributePeriodAmount(annualLocalTax, periodsPerYear, p);

    const totalTax =
      federalIncomeTax +
      oasdiTax +
      medicareTax +
      additionalMedicareTax +
      selfEmploymentTax +
      stateTax +
      localTax;

    const rawNetDeposit = grossPay - preTax401kAmount - preTaxFica - postTaxDeductions - totalTax;
    const netDeposit = rawNetDeposit > 0n ? rawNetDeposit : 0n;

    ytdGross += grossPay;
    ytdPreTax401k += preTax401kAmount;
    ytdNetDeposit += netDeposit;

    records.push({
      period: p,
      grossPay,
      preTax401k: preTax401kAmount,
      preTaxFica,
      postTaxDeductions,
      employerMatch,
      federalIncomeTax,
      oasdiTax,
      medicareTax,
      additionalMedicareTax,
      selfEmploymentTax,
      stateTax,
      localTax,
      totalTax,
      netDeposit,
      ytdGross,
      ytdFicaWages,
      ytdPreTax401k,
      ytdNetDeposit,
      milestones,
    });
  }

  return {
    periodsPerYear,
    annualTaxResult,
    records,
    firstCheckNet: records[0].netDeposit,
    lastCheckNet: records[records.length - 1].netDeposit,
    oasdiCapPeriod,
    additionalMedicarePeriod,
    preTax401kCapPeriod,
    annualEmployerMatch,
    annualPostTaxDeductions,
    annualNetDeposit: ytdNetDeposit,
  };
}
