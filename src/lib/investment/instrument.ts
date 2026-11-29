/**
 * Represents a financial instrument for investments and drawdowns using pure BigInt math.
 */

import { INDEX_SCALE } from '../constants.js';
import * as errors from '../errors.js';
import {
  computePriceIndex,
  inflateAmount,
  stepPriceIndex,
  type InflationOptions,
  type InflationSchedule,
} from '../shared/inflation.js';
import { HasRateAndBalance } from '../shared/sorting.js';
import * as primitives from '../shared/primitives.js';

export interface IInstrument extends HasRateAndBalance {
  id: string;
  name: string;
  currentBalance: bigint;
  annualRate: bigint | primitives.RateSchedule;
  periodsPerYear: number;
  periodicRate: number; // Returns float for backward compatibility / info
  annualLimit: bigint | primitives.LimitSchedule;
  getPeriodicRate(period: number, balance?: bigint): bigint;
  getAnnualLimit(period?: number): bigint;
}

export class Instrument implements IInstrument {
  id: string;
  name: string;
  currentBalance: bigint;
  annualRate: bigint | primitives.RateSchedule;
  periodsPerYear: number;
  annualLimit: bigint | primitives.LimitSchedule;

  get periodicRate(): number {
    const rate = this.getPeriodicRate(1, this.currentBalance);
    return Number(rate) / 1_000_000 / this.periodsPerYear;
  }

  /**
   * @constructor
   * @param {bigint} currentBalance - Initial balance of the instrument (in cents).
   * @param {bigint | primitives.RateSchedule} annualRate - The yearly interest/growth rate (scaled by 10^6) or schedule function.
   * @param {number} periodsPerYear - Number of accrual periods per year.
   * @param {string} name - Name of the investment instrument.
   * @param {bigint | primitives.LimitSchedule} [annualLimit=0n] - Maximum allowable contribution per year (in cents) or schedule function.
   */
  constructor(
    currentBalance: bigint,
    annualRate: bigint | primitives.RateSchedule,
    periodsPerYear: number,
    name: string,
    annualLimit: bigint | primitives.LimitSchedule = 0n,
  ) {
    this.id = String(Math.floor(Math.random() * Date.now()));
    this.name = name;
    this.currentBalance = currentBalance;
    this.annualRate = annualRate;
    this.periodsPerYear = periodsPerYear;
    this.annualLimit = annualLimit;
  }

  /**
   * Evaluates the periodic return or interest rate at a specific period index.
   *
   * @param {number} period - The elapsed period index (1-based).
   * @param {bigint} [balance=this.currentBalance] - The balance at that period.
   * @returns {bigint} The periodic rate (scaled by 10^6).
   */
  getPeriodicRate(period: number, balance: bigint = this.currentBalance): bigint {
    return typeof this.annualRate === 'function'
      ? this.annualRate(period, balance)
      : this.annualRate;
  }

  /**
   * Evaluates the annual contribution limit at a specific period index.
   *
   * @param {number} [period=1] - The elapsed period index (1-based).
   * @returns {bigint} The annual contribution limit (in cents).
   */
  getAnnualLimit(period: number = 1): bigint {
    return typeof this.annualLimit === 'function'
      ? this.annualLimit(period)
      : this.annualLimit;
  }

  /**
   * Validates a contribution against limits and negative values.
   *
   * @param {bigint} contribution - Amount to contribute (in cents).
   * @param {bigint} yearToDateContribution - Current contributions for the calendar year (in cents).
   * @param {number} [period=1] - The current elapsed period index (1-based).
   * @throws {errors.NegativeContributionError} If contribution is less than zero.
   * @returns {bigint} The allowed contribution amount (in cents).
   */
  validateContribution(
    contribution: bigint,
    yearToDateContribution: bigint,
    period: number = 1
  ): bigint {
    if (contribution < 0n) {
      throw new errors.NegativeContributionError(
        `contribution of ${contribution} must be greater than/equal to zero`
      );
    }

    const limit = this.getAnnualLimit(period);
    if (limit > 0n) {
      const remainingAnnualCapacity: bigint = limit > yearToDateContribution
        ? limit - yearToDateContribution
        : 0n;
      let allowed = remainingAnnualCapacity;
      if (contribution < allowed) allowed = contribution;
      const periodLimit = this.periodicContribution(period);
      if (periodLimit < allowed) allowed = periodLimit;
      return allowed;
    }

    return contribution;
  }

  /**
   * Determines the number of periods remaining until the balance reaches zero during drawdown.
   *
   * @param {primitives.PaymentScheduleInput} periodicWithdrawalAmount - The amount withdrawn each period or generator (in cents).
   * @param {bigint} [targetBalance=this.currentBalance] - The balance to draw from (in cents).
   * @param {number} [startPeriod=0] - The starting period offset.
   * @returns {number} Number of periods to depletion.
   */
  numWithdrawalsToZero(
    periodicWithdrawalAmount: primitives.PaymentScheduleInput,
    targetBalance: bigint = this.currentBalance,
    startPeriod: number = 0
  ): number {
    const withdrawalStream = primitives.getPaymentStream(periodicWithdrawalAmount, 0n)();
    let balance = targetBalance;
    let period = 0;
    while (balance > 0n && period < 1200) {
      const currentPeriod = startPeriod + period + 1;
      const growth = this.accrueInterest(balance, currentPeriod);
      const nextWithdrawal = withdrawalStream.next({ period: currentPeriod, balance });
      const withdrawalVal = nextWithdrawal.done ? 0n : nextWithdrawal.value;
      balance = balance + growth - withdrawalVal;
      period++;
    }
    return period;
  }

  /**
   * Calculates the maximum sustainable periodic withdrawal for a set duration.
   * When an inflation schedule is supplied, solves for the maximum sustainable base-period
   * withdrawal whose inflation-escalated nominal stream lasts `totalDurationInPeriods`.
   *
   * @param {number} totalDurationInPeriods - The number of periods the balance must last.
   * @param {bigint} [targetBalance=this.currentBalance] - The starting balance (in cents).
   * @param {number} [startPeriod=0] - The starting period offset.
   * @param {InflationSchedule} [inflation] - Optional inflation schedule for escalating withdrawals.
   * @param {InflationOptions} [inflationOptions] - Optional cadence and basePeriod (defaults to periodic, basePeriod 0).
   * @returns {bigint} The calculated periodic withdrawal amount (in cents; in basePeriod dollars if inflation is provided).
   */
  calculateMaxWithdrawal(
    totalDurationInPeriods: number,
    targetBalance: bigint = this.currentBalance,
    startPeriod: number = 0,
    inflation?: InflationSchedule,
    inflationOptions?: InflationOptions
  ): bigint {
    if (totalDurationInPeriods <= 0 || targetBalance <= 0n) {
      return 0n;
    }

    let priceIndices: bigint[] | null = null;
    let minIndex = INDEX_SCALE;

    if (inflation !== undefined) {
      priceIndices = [];
      let index = computePriceIndex(startPeriod + 1, inflation, this.periodsPerYear, inflationOptions);
      priceIndices.push(index);
      if (index < minIndex) minIndex = index;
      for (let p = 1; p < totalDurationInPeriods; p++) {
        index = stepPriceIndex(index, startPeriod + p + 1, inflation, this.periodsPerYear, inflationOptions);
        priceIndices.push(index);
        if (index < minIndex) minIndex = index;
      }
    }

    let low = 0n;
    let high = minIndex < INDEX_SCALE
      ? primitives.divideRound(targetBalance * 2n * INDEX_SCALE, minIndex)
      : targetBalance * 2n;
    let result = 0n;

    while (low < high) {
      const mid = (low + high) / 2n;
      let balance = targetBalance;
      for (let p = 0; p < totalDurationInPeriods; p++) {
        const growth = this.accrueInterest(balance, startPeriod + p + 1);
        const withdrawal = priceIndices !== null ? inflateAmount(mid, priceIndices[p]) : mid;
        balance = balance + growth - withdrawal;
      }
      if (balance > 0n) {
        low = mid + 1n;
        result = mid;
      } else {
        high = mid;
      }
    }
    return result;
  }

  /**
   * Helper to calculate the maximum periodic contribution allowed by the annual limit.
   *
   * @param {number} [period=1] - The elapsed period index (1-based).
   * @returns {bigint} The amortized periodic limit (in cents).
   */
  periodicContribution(period: number = 1): bigint {
    const limit = this.getAnnualLimit(period);
    return limit > 0n ? primitives.divideRound(limit, BigInt(this.periodsPerYear)) : 0n;
  }

  /**
   * Calculates the growth/interest accrued in one period.
   *
   * @param {bigint} [targetBalance=this.currentBalance] - The balance to calculate growth on (in cents).
   * @param {number} [period=1] - The current elapsed period index.
   * @returns {bigint} The growth amount (in cents).
   */
  accrueInterest(targetBalance: bigint = this.currentBalance, period: number = 1): bigint {
    return primitives.divideRound(targetBalance * this.getPeriodicRate(period, targetBalance), 1_000_000n * BigInt(this.periodsPerYear));
  }
}
