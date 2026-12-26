/**
 * This file contains functions for computing detailed information on drawing
 * down investment instruments during retirement distribution using pure BigInt math.
 */

import { TOTALS } from '../constants.js';
import * as errors from '../errors.js';
import { Instrument } from '../investment/instrument.js';
import {
  InstrumentBalances,
  InstrumentsWithdrawalSchedule,
  ProgressiveWithdrawalTax,
  WithdrawalRecord,
  WithdrawalTaxContext,
  WithdrawalTaxModel,
} from '../investment/withdrawalTypes.js';
import * as primitives from '../shared/primitives.js';
import { solveGrossForNet } from '../tax/brackets.js';

function isProgressiveTax(model: WithdrawalTaxModel): model is ProgressiveWithdrawalTax {
  return typeof model !== 'number';
}

function defaultTaxContext(instrument: Instrument, currentPeriod: number): WithdrawalTaxContext {
  return {
    period: currentPeriod,
    periodsPerYear: instrument.periodsPerYear,
    instrument,
    periodGrossSoFar: 0n,
    periodTaxSoFar: 0n,
    periodWithdrawalsByInstrument: {},
    ytdGrossSoFar: 0n,
    ytdTaxSoFar: 0n,
    ytdWithdrawalsByInstrument: {},
  };
}

function computeWithdrawalNet(
  actualWithdrawal: bigint,
  taxModel: WithdrawalTaxModel,
  ctx: WithdrawalTaxContext
): bigint {
  if (isProgressiveTax(taxModel)) {
    const tax = taxModel.computeTax(actualWithdrawal, ctx);
    return actualWithdrawal - tax;
  }
  return BigInt(Math.round(Number(actualWithdrawal) * (1 - taxModel)));
}

function solveWithdrawalGross(
  targetNet: bigint,
  taxModel: WithdrawalTaxModel,
  ctx: WithdrawalTaxContext
): bigint {
  if (targetNet <= 0n) {
    return 0n;
  }
  if (isProgressiveTax(taxModel)) {
    if (taxModel.grossUp) {
      return taxModel.grossUp(targetNet, ctx);
    }
    return solveGrossForNet(targetNet, (gross) => taxModel.computeTax(gross, ctx)).grossIncome;
  }
  return BigInt(Math.round(Number(targetNet) / (1 - taxModel)));
}

/**
 * Calculates a single period's withdrawal record.
 *
 * @param {Instrument} instrument - The instrument to withdraw from.
 * @param {bigint} currentInstrumentBalance - The balance at the start of the period (in cents).
 * @param {bigint} periodicWithdrawalAmount - The gross amount to take out (in cents).
 * @param {number} periodsElapsedOffset - Initial offset for period numbering.
 * @param {WithdrawalTaxModel} [applicableTaxRate=0] - Flat float tax rate or ProgressiveWithdrawalTax model.
 * @param {boolean} [accrueBeforeWithdrawal=true] - Ordering of interest vs withdrawal.
 * @param {WithdrawalTaxContext} [taxContext] - Optional contextual state for progressive tax models.
 * @returns {WithdrawalRecord} The resulting record for the period.
 */
export function calculateAmortizedWithdrawal(
  instrument: Instrument,
  currentInstrumentBalance: bigint,
  periodicWithdrawalAmount: bigint,
  periodsElapsedOffset: number = 0,
  applicableTaxRate: WithdrawalTaxModel = 0,
  accrueBeforeWithdrawal: boolean = true,
  taxContext?: WithdrawalTaxContext
): WithdrawalRecord {
  if (periodicWithdrawalAmount < 0n) {
    throw new errors.NegativeWithdrawalError(
      `withdrawal of ${periodicWithdrawalAmount} must be greater than/equal to zero`
    );
  }

  let interestThisPeriod: bigint;
  let remainingBalance: bigint;
  const currentPeriod = periodsElapsedOffset + 1;
  const ctx = taxContext ?? defaultTaxContext(instrument, currentPeriod);

  if (accrueBeforeWithdrawal) {
    interestThisPeriod = instrument.accrueInterest(currentInstrumentBalance, currentPeriod);
    const balanceAfterAccrual: bigint = currentInstrumentBalance + interestThisPeriod;
    const actualWithdrawal: bigint = periodicWithdrawalAmount < balanceAfterAccrual ? periodicWithdrawalAmount : balanceAfterAccrual;
    remainingBalance = balanceAfterAccrual - actualWithdrawal;
    const netAmount = computeWithdrawalNet(actualWithdrawal, applicableTaxRate, ctx);

    return {
      period: currentPeriod,
      withdrawal: actualWithdrawal,
      netAmount,
      growth: interestThisPeriod,
      currentBalance: remainingBalance,
    };
  }

  const actualWithdrawal: bigint = periodicWithdrawalAmount < currentInstrumentBalance ? periodicWithdrawalAmount : currentInstrumentBalance;
  const balanceAfterWithdrawal: bigint = currentInstrumentBalance - actualWithdrawal;
  interestThisPeriod = instrument.accrueInterest(balanceAfterWithdrawal, currentPeriod);
  remainingBalance = balanceAfterWithdrawal + interestThisPeriod;
  const netAmount = computeWithdrawalNet(actualWithdrawal, applicableTaxRate, ctx);

  return {
    period: currentPeriod,
    withdrawal: actualWithdrawal,
    netAmount,
    growth: interestThisPeriod,
    currentBalance: remainingBalance,
  };
}

/**
 * Orchestrates drawing down a set of instruments to meet a target net income.
 *
 * @param {Instrument[]} instruments - Ordered list of accounts to draw from.
 * @param {primitives.PaymentScheduleInput} targetNetPeriodicIncome - The take-home cash required or generator (in cents).
 * @param {number} totalPeriodsToSimulate - How many periods to run the analysis.
 * @param {WithdrawalTaxModel} [effectiveTaxRate=0] - Flat float tax rate or ProgressiveWithdrawalTax model.
 * @param {boolean} [accrueBeforeWithdrawal=true] - Interest timing flag.
 * @param {number} [startPeriod=0] - Initial period offset for aligning across lifecycle phases.
 * @returns {InstrumentsWithdrawalSchedule} Comprehensive per-instrument and total stats.
 */
export function drawdownInstruments(
  instruments: Instrument[],
  targetNetPeriodicIncome: primitives.PaymentScheduleInput,
  totalPeriodsToSimulate: number,
  effectiveTaxRate: WithdrawalTaxModel = 0,
  accrueBeforeWithdrawal: boolean = true,
  startPeriod: number = 0
): InstrumentsWithdrawalSchedule {
  const withdrawalSchedules = {} as InstrumentsWithdrawalSchedule;
  const currentInstrumentBalances: InstrumentBalances = {};

  let totalLifetimeWithdrawal = 0n;
  let totalLifetimeGrowth = 0n;
  const totalAmortizationSchedule: WithdrawalRecord[] = [];
  const incomeStream = primitives.getPaymentStream(targetNetPeriodicIncome, 0n)();

  instruments.forEach((instrument) => {
    withdrawalSchedules[instrument.id] = {
      lifetimeGrowth: 0n,
      lifetimeWithdrawal: 0n,
      amortizationSchedule: [],
    };
    currentInstrumentBalances[instrument.id] = instrument.currentBalance;
  });

  const referencePeriodsPerYear = instruments[0]?.periodsPerYear ?? 12;
  let ytdGrossSoFar = 0n;
  let ytdTaxSoFar = 0n;
  let ytdWithdrawalsByInstrument: Record<string, bigint> = {};

  for (let period = 0; period < totalPeriodsToSimulate; period++) {
    // Reset YTD tax accumulators at each tax year boundary
    if (period > 0 && period % referencePeriodsPerYear === 0) {
      ytdGrossSoFar = 0n;
      ytdTaxSoFar = 0n;
      ytdWithdrawalsByInstrument = {};
    }

    const currentPeriod = startPeriod + period + 1;
    const nextIncome = incomeStream.next({ period: currentPeriod, balance: 0n });
    let remainingNetRequiredThisPeriod = nextIncome.done ? 0n : nextIncome.value;
    let periodTotalWithdrawal = 0n;
    let periodTotalNet = 0n;
    let periodTotalGrowth = 0n;
    let periodTotalBalance = 0n;
    let periodGrossSoFar = 0n;
    let periodTaxSoFar = 0n;
    const periodWithdrawalsByInstrument: Record<string, bigint> = {};

    for (const instrument of instruments) {
      const taxContext: WithdrawalTaxContext = {
        period: currentPeriod,
        periodsPerYear: instrument.periodsPerYear,
        instrument,
        periodGrossSoFar,
        periodTaxSoFar,
        periodWithdrawalsByInstrument: { ...periodWithdrawalsByInstrument },
        ytdGrossSoFar,
        ytdTaxSoFar,
        ytdWithdrawalsByInstrument: { ...ytdWithdrawalsByInstrument },
      };

      const grossNeededForRemainingNet = solveWithdrawalGross(
        remainingNetRequiredThisPeriod,
        effectiveTaxRate,
        taxContext
      );

      const record: WithdrawalRecord = calculateAmortizedWithdrawal(
        instrument,
        currentInstrumentBalances[instrument.id],
        grossNeededForRemainingNet,
        startPeriod + period,
        effectiveTaxRate,
        accrueBeforeWithdrawal,
        taxContext
      );

      withdrawalSchedules[instrument.id].amortizationSchedule.push(record);
      withdrawalSchedules[instrument.id].lifetimeWithdrawal += record.withdrawal;
      withdrawalSchedules[instrument.id].lifetimeGrowth += record.growth;

      currentInstrumentBalances[instrument.id] = record.currentBalance;
      remainingNetRequiredThisPeriod = record.netAmount >= remainingNetRequiredThisPeriod
        ? 0n
        : remainingNetRequiredThisPeriod - record.netAmount;

      const recordTax = record.withdrawal - record.netAmount;
      periodGrossSoFar += record.withdrawal;
      periodTaxSoFar += recordTax;
      periodWithdrawalsByInstrument[instrument.id] =
        (periodWithdrawalsByInstrument[instrument.id] ?? 0n) + record.withdrawal;
      ytdGrossSoFar += record.withdrawal;
      ytdTaxSoFar += recordTax;
      ytdWithdrawalsByInstrument[instrument.id] =
        (ytdWithdrawalsByInstrument[instrument.id] ?? 0n) + record.withdrawal;

      periodTotalWithdrawal += record.withdrawal;
      periodTotalNet += record.netAmount;
      periodTotalGrowth += record.growth;
      periodTotalBalance += record.currentBalance;
    }

    totalAmortizationSchedule.push({
      period: currentPeriod,
      withdrawal: periodTotalWithdrawal,
      netAmount: periodTotalNet,
      growth: periodTotalGrowth,
      currentBalance: periodTotalBalance,
    });

    totalLifetimeWithdrawal += periodTotalWithdrawal;
    totalLifetimeGrowth += periodTotalGrowth;
  }

  withdrawalSchedules[TOTALS] = {
    lifetimeWithdrawal: totalLifetimeWithdrawal,
    lifetimeGrowth: totalLifetimeGrowth,
    amortizationSchedule: totalAmortizationSchedule,
  };

  return withdrawalSchedules;
}
