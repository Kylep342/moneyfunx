/**
 * This file contains high-level drawdown strategies for investment portfolios using pure BigInt math.
 */

import { Instrument } from '../investment/instrument.js';
import { drawdownInstruments } from '../investment/withdrawals.js';
import * as primitives from '../shared/primitives.js';
import type {
  InstrumentsWithdrawalSchedule,
  WithdrawalTaxModel,
} from '../investment/withdrawalTypes.js';

/**
 * Executes a 'Waterfall' drawdown strategy.
 * Funds are pulled from instruments in the order they appear in the array.
 * The next instrument is only touched if the previous one cannot fulfill the
 * remaining target net income.
 *
 * @param {Instrument[]} financialInstruments - Ordered list of accounts (e.g., Taxable -> Tax-Deferred).
 * @param {primitives.PaymentScheduleInput} targetNetPeriodicIncome - The take-home cash required for the period or generator (in cents).
 * @param {number} totalPeriodsToSimulate - Duration of the simulation.
 * @param {WithdrawalTaxModel} [effectiveTaxRate=0] - Flat float tax rate or ProgressiveWithdrawalTax model.
 * @param {number} [startPeriod=0] - Initial period offset for aligning across lifecycle phases.
 * @returns {InstrumentsWithdrawalSchedule} The full simulation results.
 */
export function performWaterfallDrawdown(
  financialInstruments: Instrument[],
  targetNetPeriodicIncome: primitives.PaymentScheduleInput,
  totalPeriodsToSimulate: number,
  effectiveTaxRate: WithdrawalTaxModel = 0,
  startPeriod: number = 0
): InstrumentsWithdrawalSchedule {
  return drawdownInstruments(
    financialInstruments,
    targetNetPeriodicIncome,
    totalPeriodsToSimulate,
    effectiveTaxRate,
    true,
    startPeriod
  );
}
