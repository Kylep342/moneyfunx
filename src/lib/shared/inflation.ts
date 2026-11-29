/**
 * Pure BigInt inflation modeling primitives: cumulative price indices,
 * escalating cashflow/limit generators, and schedule deflators for
 * consistent nominal-to-real analysis across debt, savings, and retirement.
 */

import { INDEX_SCALE, RATE_SCALE } from '../constants.js';
import type {
  LoansPaymentSchedule,
  PaymentRecord,
  PaymentSchedule,
} from '../debt/paymentTypes.js';
import type {
  ContributionRecord,
  ContributionSchedule,
  InstrumentsContributionSchedule,
} from '../investment/contributionTypes.js';
import type {
  InstrumentsWithdrawalSchedule,
  WithdrawalRecord,
  WithdrawalSchedule,
} from '../investment/withdrawalTypes.js';
import { divideRound, type LimitSchedule } from './primitives.js';

/**
 * Annual inflation rate scaled by 10^6 (e.g., 30_000n = 3%), or a function
 * returning the annual inflation rate for a 1-based period.
 */
export type InflationSchedule = bigint | ((period: number) => bigint);

/**
 * Cadence at which inflation steps are applied.
 * - 'periodic': compounds every period by (1 + annualRate / periodsPerYear).
 * - 'annual': holds constant within each year and steps once per year boundary.
 */
export type InflationCadence = 'periodic' | 'annual';

export interface InflationOptions {
  /** Cadence for compounding inflation. Defaults to 'periodic'. */
  cadence?: InflationCadence;
  /** Base period representing 1.0x purchasing power ("today's dollars"). Defaults to 0. */
  basePeriod?: number;
}

export interface InflationStreamOptions extends InflationOptions {
  /** Starting period offset for the payment/contribution/withdrawal stream. Defaults to 0. */
  startPeriod?: number;
}

export interface InflationLimitOptions extends InflationOptions {
  /**
   * Optional rounding step increment in cents (e.g., 500_00n for IRS $500 steps).
   * When positive, inflated limits are rounded down to the nearest multiple of stepIncrement.
   */
  stepIncrement?: bigint;
}

/**
 * Evaluates the annual inflation rate (scaled by 10^6) at a specific 1-based period.
 */
export function getInflationRate(inflation: InflationSchedule, period: number): bigint {
  return typeof inflation === 'function' ? inflation(period) : inflation;
}

/**
 * Advances a cumulative price index by one period from (period - 1) to period.
 */
export function stepPriceIndex(
  previousIndex: bigint,
  period: number,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): bigint {
  const { cadence = 'periodic', basePeriod = 0 } = options;

  if (period <= basePeriod) {
    return computePriceIndex(period, inflation, periodsPerYear, options);
  }

  if (cadence === 'annual') {
    const offset = period - basePeriod;
    if (offset > 1 && (offset - 1) % periodsPerYear === 0) {
      const rate = getInflationRate(inflation, period - periodsPerYear);
      return divideRound(previousIndex * (RATE_SCALE + rate), RATE_SCALE);
    }
    return previousIndex;
  }

  const periodScale = RATE_SCALE * BigInt(periodsPerYear);
  const rate = getInflationRate(inflation, period);
  return divideRound(previousIndex * (periodScale + rate), periodScale);
}

/**
 * Computes the cumulative price index at `period` relative to `basePeriod`,
 * scaled by INDEX_SCALE (10^12). At `period === basePeriod`, returns INDEX_SCALE.
 */
export function computePriceIndex(
  period: number,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): bigint {
  const { cadence = 'periodic', basePeriod = 0 } = options;

  if (period === basePeriod) {
    return INDEX_SCALE;
  }

  let index = INDEX_SCALE;

  if (cadence === 'annual') {
    if (period > basePeriod) {
      const completedYears = Math.floor((period - basePeriod - 1) / periodsPerYear);
      for (let y = 0; y < completedYears; y++) {
        const rate = getInflationRate(inflation, basePeriod + y * periodsPerYear + 1);
        index = divideRound(index * (RATE_SCALE + rate), RATE_SCALE);
      }
      return index;
    }

    const yearsBack = Math.ceil((basePeriod - period) / periodsPerYear);
    for (let y = 0; y < yearsBack; y++) {
      const rate = getInflationRate(inflation, basePeriod - y * periodsPerYear);
      index = divideRound(index * RATE_SCALE, RATE_SCALE + rate);
    }
    return index;
  }

  const periodScale = RATE_SCALE * BigInt(periodsPerYear);
  if (period > basePeriod) {
    for (let p = basePeriod + 1; p <= period; p++) {
      const rate = getInflationRate(inflation, p);
      index = divideRound(index * (periodScale + rate), periodScale);
    }
    return index;
  }

  for (let p = basePeriod; p > period; p--) {
    const rate = getInflationRate(inflation, p);
    index = divideRound(index * periodScale, periodScale + rate);
  }
  return index;
}

/**
 * Converts a real (base-period) amount into nominal dollars using a price index scaled by INDEX_SCALE.
 */
export function inflateAmount(realAmount: bigint, priceIndex: bigint): bigint {
  return divideRound(realAmount * priceIndex, INDEX_SCALE);
}

/**
 * Converts a nominal amount into real (base-period) dollars using a price index scaled by INDEX_SCALE.
 */
export function deflateAmount(nominalAmount: bigint, priceIndex: bigint): bigint {
  return divideRound(nominalAmount * INDEX_SCALE, priceIndex);
}

/**
 * Creates a reusable PaymentScheduleInput generator factory that escalates a base-period
 * amount with inflation across periods.
 */
export function inflationAdjustedPayment(
  baseAmount: bigint,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationStreamOptions = {}
): () => Generator<bigint, void, { period: number; balance: bigint }> {
  const { startPeriod = 0, cadence = 'periodic', basePeriod = 0 } = options;
  const indexOptions: InflationOptions = { cadence, basePeriod };

  return function* () {
    let period = startPeriod + 1;
    let index = computePriceIndex(period, inflation, periodsPerYear, indexOptions);

    while (true) {
      const ctx: { period: number; balance: bigint } | undefined = yield inflateAmount(baseAmount, index);
      const nextPeriod = ctx?.period ?? (period + 1);
      index = nextPeriod === period + 1
        ? stepPriceIndex(index, nextPeriod, inflation, periodsPerYear, indexOptions)
        : computePriceIndex(nextPeriod, inflation, periodsPerYear, indexOptions);
      period = nextPeriod;
    }
  };
}

/**
 * Creates a LimitSchedule that indexes an annual contribution limit (e.g., 401(k)/IRA)
 * with inflation, defaulting to annual step-ups and optional IRS-style floor rounding.
 */
export function inflationAdjustedLimit(
  baseAnnualLimit: bigint,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationLimitOptions = {}
): LimitSchedule {
  const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options;
  const indexOptions: InflationOptions = { cadence, basePeriod };

  return (period: number): bigint => {
    const index = computePriceIndex(period, inflation, periodsPerYear, indexOptions);
    const inflated = inflateAmount(baseAnnualLimit, index);
    if (stepIncrement > 0n) {
      return (inflated / stepIncrement) * stepIncrement;
    }
    return inflated;
  };
}

/**
 * Deflates a debt PaymentSchedule from nominal dollars into real (base-period) dollars.
 * Lifetime principal and interest are the sums of the deflated periodic cashflows.
 */
export function deflatePaymentSchedule(
  schedule: PaymentSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): PaymentSchedule {
  const records = schedule.amortizationSchedule;
  if (records.length === 0) {
    return {
      lifetimeInterest: 0n,
      lifetimePrincipal: 0n,
      amortizationSchedule: [],
    };
  }

  let prevPeriod = records[0].period;
  let index = computePriceIndex(prevPeriod, inflation, periodsPerYear, options);
  let lifetimeInterest = 0n;
  let lifetimePrincipal = 0n;
  const realRecords: PaymentRecord[] = [];

  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    if (i > 0) {
      index = record.period === prevPeriod + 1
        ? stepPriceIndex(index, record.period, inflation, periodsPerYear, options)
        : computePriceIndex(record.period, inflation, periodsPerYear, options);
      prevPeriod = record.period;
    }

    const principal = deflateAmount(record.principal, index);
    const interest = deflateAmount(record.interest, index);
    const principalRemaining = deflateAmount(record.principalRemaining, index);

    lifetimePrincipal += principal;
    lifetimeInterest += interest;

    realRecords.push({
      period: record.period,
      principal,
      interest,
      principalRemaining,
    });
  }

  return {
    lifetimeInterest,
    lifetimePrincipal,
    amortizationSchedule: realRecords,
  };
}

/**
 * Deflates a multi-loan LoansPaymentSchedule (including totals) into real dollars.
 */
export function deflateLoansPaymentSchedule(
  schedules: LoansPaymentSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): LoansPaymentSchedule {
  const result: LoansPaymentSchedule = {};
  for (const key of Object.keys(schedules)) {
    result[key] = deflatePaymentSchedule(schedules[key], inflation, periodsPerYear, options);
  }
  return result;
}

/**
 * Deflates a ContributionSchedule from nominal dollars into real (base-period) dollars.
 * Real growth is computed from the real balance identity:
 *   realGrowth[t] = realBalance[t] - realBalance[t-1] - realContribution[t]
 * so inflation drag on the starting balance is accurately reflected.
 */
export function deflateContributionSchedule(
  schedule: ContributionSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): ContributionSchedule {
  const records = schedule.amortizationSchedule;
  if (records.length === 0) {
    return {
      lifetimeGrowth: 0n,
      lifetimeContribution: 0n,
      amortizationSchedule: [],
    };
  }

  const first = records[0];
  const initialNominalBalance = first.currentBalance - first.contribution - first.growth;
  let prevPeriod = first.period - 1;
  let index = computePriceIndex(prevPeriod, inflation, periodsPerYear, options);
  let prevRealBalance = deflateAmount(initialNominalBalance, index);

  let lifetimeContribution = 0n;
  let lifetimeGrowth = 0n;
  const realRecords: ContributionRecord[] = [];

  for (const record of records) {
    index = record.period === prevPeriod + 1
      ? stepPriceIndex(index, record.period, inflation, periodsPerYear, options)
      : computePriceIndex(record.period, inflation, periodsPerYear, options);
    prevPeriod = record.period;

    const contribution = deflateAmount(record.contribution, index);
    const currentBalance = deflateAmount(record.currentBalance, index);
    const growth = currentBalance - prevRealBalance - contribution;

    prevRealBalance = currentBalance;
    lifetimeContribution += contribution;
    lifetimeGrowth += growth;

    realRecords.push({
      period: record.period,
      contribution,
      growth,
      currentBalance,
    });
  }

  return {
    lifetimeGrowth,
    lifetimeContribution,
    amortizationSchedule: realRecords,
  };
}

/**
 * Deflates a multi-instrument InstrumentsContributionSchedule (including totals) into real dollars.
 */
export function deflateInstrumentsContributionSchedule(
  schedules: InstrumentsContributionSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): InstrumentsContributionSchedule {
  const result: InstrumentsContributionSchedule = {};
  for (const key of Object.keys(schedules)) {
    result[key] = deflateContributionSchedule(schedules[key], inflation, periodsPerYear, options);
  }
  return result;
}

/**
 * Deflates a WithdrawalSchedule from nominal dollars into real (base-period) dollars.
 * Real growth is computed from the real balance identity:
 *   realGrowth[t] = realBalance[t] - realBalance[t-1] + realWithdrawal[t]
 * so inflation drag on the remaining portfolio is accurately reflected.
 */
export function deflateWithdrawalSchedule(
  schedule: WithdrawalSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): WithdrawalSchedule {
  const records = schedule.amortizationSchedule;
  if (records.length === 0) {
    return {
      lifetimeGrowth: 0n,
      lifetimeWithdrawal: 0n,
      amortizationSchedule: [],
    };
  }

  const first = records[0];
  const initialNominalBalance = first.currentBalance + first.withdrawal - first.growth;
  let prevPeriod = first.period - 1;
  let index = computePriceIndex(prevPeriod, inflation, periodsPerYear, options);
  let prevRealBalance = deflateAmount(initialNominalBalance, index);

  let lifetimeWithdrawal = 0n;
  let lifetimeGrowth = 0n;
  const realRecords: WithdrawalRecord[] = [];

  for (const record of records) {
    index = record.period === prevPeriod + 1
      ? stepPriceIndex(index, record.period, inflation, periodsPerYear, options)
      : computePriceIndex(record.period, inflation, periodsPerYear, options);
    prevPeriod = record.period;

    const withdrawal = deflateAmount(record.withdrawal, index);
    const netAmount = deflateAmount(record.netAmount, index);
    const currentBalance = deflateAmount(record.currentBalance, index);
    const growth = currentBalance - prevRealBalance + withdrawal;

    prevRealBalance = currentBalance;
    lifetimeWithdrawal += withdrawal;
    lifetimeGrowth += growth;

    realRecords.push({
      period: record.period,
      withdrawal,
      netAmount,
      growth,
      currentBalance,
    });
  }

  return {
    lifetimeGrowth,
    lifetimeWithdrawal,
    amortizationSchedule: realRecords,
  };
}

/**
 * Deflates a multi-instrument InstrumentsWithdrawalSchedule (including totals) into real dollars.
 */
export function deflateInstrumentsWithdrawalSchedule(
  schedules: InstrumentsWithdrawalSchedule,
  inflation: InflationSchedule,
  periodsPerYear: number,
  options: InflationOptions = {}
): InstrumentsWithdrawalSchedule {
  const result = {} as InstrumentsWithdrawalSchedule;
  for (const key of Object.keys(schedules)) {
    result[key] = deflateWithdrawalSchedule(schedules[key], inflation, periodsPerYear, options);
  }
  return result;
}
