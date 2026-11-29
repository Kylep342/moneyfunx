import { describe, expect, it } from 'vitest';

import { INDEX_SCALE, TOTALS } from '../../src/lib/constants';
import { Loan } from '../../src/lib/debt/loan';
import { payLoans } from '../../src/lib/debt/payments';
import { Instrument } from '../../src/lib/investment/instrument';
import {
  amortizeContributions,
  contributeInstruments,
  determineExtraContribution,
} from '../../src/lib/investment/contributions';
import { performWaterfallDrawdown } from '../../src/lib/investment/strategies';
import { drawdownInstruments } from '../../src/lib/investment/withdrawals';
import {
  computePriceIndex,
  deflateAmount,
  deflateContributionSchedule,
  deflateInstrumentsContributionSchedule,
  deflateInstrumentsWithdrawalSchedule,
  deflateLoansPaymentSchedule,
  deflatePaymentSchedule,
  deflateWithdrawalSchedule,
  getInflationRate,
  inflateAmount,
  inflationAdjustedLimit,
  inflationAdjustedPayment,
  stepPriceIndex,
} from '../../src/lib/shared/inflation';

describe('inflation module', () => {
  describe('price index and amount scaling primitives', () => {
    it('evaluates constant and variable inflation schedules', () => {
      expect(getInflationRate(30_000n, 1)).toBe(30_000n);
      const variable = (period: number) => (period <= 12 ? 20_000n : 40_000n);
      expect(getInflationRate(variable, 6)).toBe(20_000n);
      expect(getInflationRate(variable, 13)).toBe(40_000n);
    });

    it('returns INDEX_SCALE at basePeriod and under zero inflation', () => {
      expect(computePriceIndex(0, 30_000n, 12)).toBe(INDEX_SCALE);
      expect(computePriceIndex(24, 30_000n, 12, { basePeriod: 24 })).toBe(INDEX_SCALE);
      expect(computePriceIndex(120, 0n, 12)).toBe(INDEX_SCALE);
      expect(computePriceIndex(120, 0n, 12, { cadence: 'annual' })).toBe(INDEX_SCALE);
    });

    it('compounds periodic inflation and matches stepPriceIndex identically', () => {
      const rate = 30_000n; // 3%
      let incremental = computePriceIndex(0, rate, 12);
      for (let p = 1; p <= 36; p++) {
        incremental = stepPriceIndex(incremental, p, rate, 12);
        const direct = computePriceIndex(p, rate, 12);
        expect(incremental).toBe(direct);
      }

      // (1 + 0.03/12)^12 = 1.0025^12 = 1.0304159569135067... -> rounds to 1_030_415_956_914n
      const year1Index = computePriceIndex(12, rate, 12);
      expect(year1Index).toBe(1_030_415_956_914n);
    });

    it('steps annual inflation at year boundaries and matches stepPriceIndex identically', () => {
      const variable = (period: number) => (period <= 12 ? 30_000n : 50_000n);
      const opts = { cadence: 'annual' as const, basePeriod: 0 };

      let incremental = computePriceIndex(0, variable, 12, opts);
      for (let p = 1; p <= 36; p++) {
        incremental = stepPriceIndex(incremental, p, variable, 12, opts);
        const direct = computePriceIndex(p, variable, 12, opts);
        expect(incremental).toBe(direct);
      }

      // Year 1 (periods 1..12): 1.0x
      expect(computePriceIndex(1, variable, 12, opts)).toBe(INDEX_SCALE);
      expect(computePriceIndex(12, variable, 12, opts)).toBe(INDEX_SCALE);
      // Year 2 (periods 13..24): 1.03x
      expect(computePriceIndex(13, variable, 12, opts)).toBe(1_030_000_000_000n);
      expect(computePriceIndex(24, variable, 12, opts)).toBe(1_030_000_000_000n);
      // Year 3 (periods 25..36): 1.03 * 1.05 = 1.0815x
      expect(computePriceIndex(25, variable, 12, opts)).toBe(1_081_500_000_000n);
    });

    it('supports backward discounting (period < basePeriod) and deflation', () => {
      const periodicBack = computePriceIndex(0, 30_000n, 12, { basePeriod: 12 });
      expect(periodicBack).toBeLessThan(INDEX_SCALE);
      expect(stepPriceIndex(INDEX_SCALE, 10, 30_000n, 12, { basePeriod: 12 })).toBe(
        computePriceIndex(10, 30_000n, 12, { basePeriod: 12 })
      );

      const annualBack = computePriceIndex(1, 30_000n, 12, { cadence: 'annual', basePeriod: 12 });
      expect(annualBack).toBe(970_873_786_408n); // 1 / 1.03

      const deflatedIndex = computePriceIndex(12, -20_000n, 12);
      expect(deflatedIndex).toBeLessThan(INDEX_SCALE);
    });

    it('inflates and deflates amounts accurately including negative amounts', () => {
      const idx = 1_050_000_000_000n; // 1.05x
      expect(inflateAmount(100_00n, idx)).toBe(105_00n);
      expect(deflateAmount(105_00n, idx)).toBe(100_00n);
      expect(inflateAmount(-100_00n, idx)).toBe(-105_00n);
      expect(deflateAmount(-105_00n, idx)).toBe(-100_00n);
    });
  });

  describe('escalating streams and limits', () => {
    it('generates periodic and annual inflation-adjusted payments with startPeriod and jumps', () => {
      const periodicFactory = inflationAdjustedPayment(1000_00n, 30_000n, 12);
      const stream = periodicFactory();
      const p1 = stream.next({ period: 1, balance: 0n }).value;
      const p2 = stream.next({ period: 2, balance: 0n }).value;
      const p12 = stream.next({ period: 12, balance: 0n }).value; // non-consecutive jump
      expect(p1).toBe(1002_50n);
      expect(p2).toBe(1005_01n);
      expect(p12).toBe(1030_42n);

      // Calling next() without context increments period naturally
      const annualStream = inflationAdjustedPayment(1000_00n, 30_000n, 12, {
        cadence: 'annual',
        startPeriod: 11,
      })();
      expect(annualStream.next().value).toBe(1000_00n); // period 12 (end of year 1)
      expect(annualStream.next().value).toBe(1030_00n); // period 13 (start of year 2)
    });

    it('generates inflation-adjusted contribution limits with optional IRS step rounding', () => {
      const smoothLimit = inflationAdjustedLimit(7000_00n, 30_000n, 12);
      expect(smoothLimit(1)).toBe(7000_00n);
      expect(smoothLimit(13)).toBe(7210_00n);

      const steppedLimit = inflationAdjustedLimit(7000_00n, 30_000n, 12, {
        stepIncrement: 500_00n,
      });
      expect(steppedLimit(1)).toBe(7000_00n);
      expect(steppedLimit(13)).toBe(7000_00n); // 7210 floors to 7000
      expect(steppedLimit(37)).toBe(7500_00n); // 7000 * 1.03^3 = 7649.09 -> floors to 7500
    });
  });

  describe('Phase 1: debt paydown inflation analysis', () => {
    it('supports PaymentScheduleInput and startPeriod in payLoans and deflates schedules', () => {
      const loan1 = new Loan(20000_00n, 70000n, 12, 5, 'Car Loan');
      const loan2 = new Loan(10000_00n, 50000n, 12, 5, 'Personal Loan');

      const fixedNominal = payLoans([loan1, loan2], 1000_00n);
      const growingBudget = inflationAdjustedPayment(1000_00n, 30_000n, 12);
      const growingNominal = payLoans([loan1, loan2], growingBudget);

      // Escalating debt budget pays off faster with less nominal interest
      expect(growingNominal[TOTALS].amortizationSchedule.length).toBeLessThan(
        fixedNominal[TOTALS].amortizationSchedule.length
      );
      expect(growingNominal[TOTALS].lifetimeInterest).toBeLessThan(
        fixedNominal[TOTALS].lifetimeInterest
      );

      // Deflating shows real burden of fixed nominal debt is lower than nominal dollars
      const fixedReal = deflateLoansPaymentSchedule(fixedNominal, 30_000n, 12);
      expect(fixedReal[TOTALS].lifetimePrincipal).toBeLessThan(fixedNominal[TOTALS].lifetimePrincipal);
      expect(fixedReal[TOTALS].lifetimeInterest).toBeLessThan(fixedNominal[TOTALS].lifetimeInterest);

      // startPeriod shifts period numbers for mid-timeline debt
      const offsetSchedule = payLoans([loan2], 500_00n, false, 24);
      expect(offsetSchedule[loan2.id].amortizationSchedule[0].period).toBe(25);
      expect(offsetSchedule[TOTALS].amortizationSchedule[0].period).toBe(25);

      const offsetReal = deflateLoansPaymentSchedule(offsetSchedule, 30_000n, 12);
      expect(offsetReal[loan2.id].amortizationSchedule[0].period).toBe(25);
      expect(offsetReal[loan2.id].amortizationSchedule[0].principal).toBeLessThan(
        offsetSchedule[loan2.id].amortizationSchedule[0].principal
      );
    });

    it('handles empty schedules, non-consecutive periods, zero-balance loans, and exhausted streams', () => {
      const emptyReal = deflatePaymentSchedule(
        { lifetimeInterest: 0n, lifetimePrincipal: 0n, amortizationSchedule: [] },
        30_000n,
        12
      );
      expect(emptyReal).toEqual({
        lifetimeInterest: 0n,
        lifetimePrincipal: 0n,
        amortizationSchedule: [],
      });

      const sparseReal = deflatePaymentSchedule(
        {
          lifetimeInterest: 20_00n,
          lifetimePrincipal: 200_00n,
          amortizationSchedule: [
            { period: 1, principal: 100_00n, interest: 10_00n, principalRemaining: 100_00n },
            { period: 13, principal: 100_00n, interest: 10_00n, principalRemaining: 0n },
          ],
        },
        30_000n,
        12
      );
      expect(sparseReal.amortizationSchedule[1].principal).toBeLessThan(
        sparseReal.amortizationSchedule[0].principal
      );

      const paidOffLoan = new Loan(1000_00n, 50000n, 12, 1, 'Zero', 0n);
      const zeroSchedule = payLoans([paidOffLoan], 100_00n);
      expect(zeroSchedule[TOTALS].amortizationSchedule).toEqual([]);

      const activeLoan = new Loan(5000_00n, 50000n, 12, 2, 'Active');
      function* exhaustedStream() {
        yield 500_00n;
      }
      expect(() => payLoans([activeLoan], exhaustedStream)).toThrow();
    });
  });

  describe('Phase 2: career savings inflation analysis', () => {
    it('supports inflation-indexed annualLimit across Instrument and contribution functions', () => {
      const iraLimit = inflationAdjustedLimit(6000_00n, 50_000n, 12, { stepIncrement: 500_00n });
      const ira = new Instrument(0n, 70_000n, 12, 'Indexed IRA', iraLimit);

      expect(ira.getAnnualLimit(1)).toBe(6000_00n);
      expect(ira.getAnnualLimit(25)).toBe(6500_00n); // 6000 * 1.05^2 = 6615 -> 6500
      expect(determineExtraContribution([ira], 600_00n, 1)).toBe(100_00n);
      expect(determineExtraContribution([ira], 600_00n, 25)).toBe(58_33n);

      const singleSchedule = amortizeContributions(ira, 0n, 1000_00n, 36);
      // Year 1 capped at 6000/12 = 500_00n; Year 3 capped at 6500/12 = 541_67n
      expect(singleSchedule[0].contribution).toBe(500_00n);
      expect(singleSchedule[24].contribution).toBe(541_67n);

      const multiSchedule = contributeInstruments([ira], 1000_00n, 24, true, 12);
      expect(multiSchedule[ira.id].amortizationSchedule[0].period).toBe(13);
      expect(multiSchedule[ira.id].amortizationSchedule[12].period).toBe(25);
      expect(multiSchedule[ira.id].amortizationSchedule[12].contribution).toBe(541_67n);
    });

    it('preserves exact real balance accounting identity and reflects inflation drag on growth', () => {
      // Nominal return (6%) === inflation (6%) -> zero real growth (within 1-cent cumulative rounding over 12 months)
      const breakEven = new Instrument(10000_00n, 60_000n, 12, 'BreakEven');
      const nomBreakEven = contributeInstruments([breakEven], 0n, 12);
      const realBreakEven = deflateInstrumentsContributionSchedule(nomBreakEven, 60_000n, 12);
      expect(realBreakEven[breakEven.id].amortizationSchedule[0].growth).toBe(0n);
      expect(realBreakEven[breakEven.id].lifetimeGrowth >= -1n && realBreakEven[breakEven.id].lifetimeGrowth <= 1n).toBe(true);
      expect(
        10000_00n + realBreakEven[breakEven.id].lifetimeContribution + realBreakEven[breakEven.id].lifetimeGrowth
      ).toBe(realBreakEven[breakEven.id].amortizationSchedule[11].currentBalance);

      // Nominal return (2%) < inflation (6%) -> negative real growth
      const cashDrag = new Instrument(10000_00n, 20_000n, 12, 'Cash');
      const nomCash = contributeInstruments([cashDrag], 0n, 12);
      const realCash = deflateInstrumentsContributionSchedule(nomCash, 60_000n, 12);
      expect(realCash[cashDrag.id].lifetimeGrowth).toBeLessThan(0n);
      expect(
        10000_00n + realCash[cashDrag.id].lifetimeContribution + realCash[cashDrag.id].lifetimeGrowth
      ).toBe(realCash[cashDrag.id].amortizationSchedule[11].currentBalance);

      // Empty and non-consecutive contribution schedules
      const emptyReal = deflateContributionSchedule(
        { lifetimeGrowth: 0n, lifetimeContribution: 0n, amortizationSchedule: [] },
        30_000n,
        12
      );
      expect(emptyReal.amortizationSchedule).toEqual([]);

      const sparseReal = deflateContributionSchedule(
        {
          lifetimeGrowth: 100_00n,
          lifetimeContribution: 200_00n,
          amortizationSchedule: [
            { period: 1, contribution: 100_00n, growth: 50_00n, currentBalance: 10150_00n },
            { period: 13, contribution: 100_00n, growth: 50_00n, currentBalance: 10300_00n },
          ],
        },
        30_000n,
        12
      );
      expect(10000_00n + sparseReal.lifetimeContribution + sparseReal.lifetimeGrowth).toBe(
        sparseReal.amortizationSchedule[1].currentBalance
      );
    });
  });

  describe('Phase 3: retirement drawdown inflation analysis', () => {
    it('supports PaymentScheduleInput in numWithdrawalsToZero and inflation in calculateMaxWithdrawal', () => {
      const portfolio = new Instrument(100000_00n, 60_000n, 12, 'Retirement');

      const flatPeriods = portfolio.numWithdrawalsToZero(1000_00n);
      const risingStream = inflationAdjustedPayment(1000_00n, 40_000n, 12);
      const risingPeriods = portfolio.numWithdrawalsToZero(risingStream);
      expect(risingPeriods).toBeLessThan(flatPeriods);

      // Exhausted stream never depletes -> hits 1200 cap
      function* tinyStream() {
        yield 100_00n;
      }
      expect(portfolio.numWithdrawalsToZero(tinyStream)).toBe(1200);

      // Edge cases for calculateMaxWithdrawal
      expect(portfolio.calculateMaxWithdrawal(0)).toBe(0n);
      expect(portfolio.calculateMaxWithdrawal(120, 0n)).toBe(0n);

      // Inflation lowers maximum sustainable initial real withdrawal vs flat nominal
      const maxNominal = portfolio.calculateMaxWithdrawal(120);
      const maxRealPeriodic = portfolio.calculateMaxWithdrawal(120, portfolio.currentBalance, 0, 30_000n);
      const maxRealAnnual = portfolio.calculateMaxWithdrawal(
        120,
        portfolio.currentBalance,
        0,
        30_000n,
        { cadence: 'annual' }
      );
      expect(maxRealPeriodic).toBeLessThan(maxNominal);
      expect(maxRealAnnual).toBeLessThan(maxNominal);
      expect(maxRealAnnual).toBeGreaterThan(maxRealPeriodic);

      // Deflation raises maximum sustainable real withdrawal above flat nominal
      const maxDeflation = portfolio.calculateMaxWithdrawal(120, portfolio.currentBalance, 0, -20_000n);
      expect(maxDeflation).toBeGreaterThan(maxNominal);
    });

    it('round-trips calculateMaxWithdrawal -> drawdownInstruments -> deflateInstrumentsWithdrawalSchedule', () => {
      const inflation = 30_000n; // 3%
      const startPeriod = 360; // retiring after 30 years
      const retirementMonths = 360; // 30-year retirement
      const retirementPortfolio = new Instrument(2_500_000_00n, 60_000n, 12, 'Nest Egg');

      // Solve for max sustainable monthly withdrawal in period-0 ("today's") dollars
      const maxRealMonthly = retirementPortfolio.calculateMaxWithdrawal(
        retirementMonths,
        retirementPortfolio.currentBalance,
        startPeriod,
        inflation
      );
      expect(maxRealMonthly).toBeGreaterThan(0n);

      const spendingStream = inflationAdjustedPayment(maxRealMonthly, inflation, 12, {
        startPeriod,
      });
      const nominalDrawdown = drawdownInstruments(
        [retirementPortfolio],
        spendingStream,
        retirementMonths,
        0,
        true,
        startPeriod
      );
      const realDrawdown = deflateInstrumentsWithdrawalSchedule(nominalDrawdown, inflation, 12);

      const realRecords = realDrawdown[TOTALS].amortizationSchedule;
      expect(realRecords[0].period).toBe(361);
      expect(realRecords[retirementMonths - 1].period).toBe(720);

      // Every period's real purchasing-power withdrawal matches maxRealMonthly (within +/-1 cent rounding)
      for (const rec of realRecords) {
        const diff = rec.withdrawal - maxRealMonthly;
        expect(diff >= -1n && diff <= 1n).toBe(true);
      }

      // Real balance identity holds exactly across the entire 30-year retirement
      const initialRealBalance = deflateAmount(
        retirementPortfolio.currentBalance,
        computePriceIndex(startPeriod, inflation, 12)
      );
      expect(
        initialRealBalance + realDrawdown[TOTALS].lifetimeGrowth - realDrawdown[TOTALS].lifetimeWithdrawal
      ).toBe(realRecords[retirementMonths - 1].currentBalance);

      // Ending nominal balance is just barely positive (within one nominal withdrawal)
      const finalNominalRecord = nominalDrawdown[TOTALS].amortizationSchedule[retirementMonths - 1];
      expect(finalNominalRecord.currentBalance).toBeGreaterThanOrEqual(0n);
      expect(finalNominalRecord.currentBalance).toBeLessThan(finalNominalRecord.withdrawal);
    });

    it('handles empty and non-consecutive withdrawal schedules in deflator', () => {
      const emptyReal = deflateWithdrawalSchedule(
        { lifetimeGrowth: 0n, lifetimeWithdrawal: 0n, amortizationSchedule: [] },
        30_000n,
        12
      );
      expect(emptyReal.amortizationSchedule).toEqual([]);

      const sparseReal = deflateWithdrawalSchedule(
        {
          lifetimeGrowth: 100_00n,
          lifetimeWithdrawal: 400_00n,
          amortizationSchedule: [
            { period: 1, withdrawal: 200_00n, netAmount: 180_00n, growth: 50_00n, currentBalance: 9850_00n },
            { period: 13, withdrawal: 200_00n, netAmount: 180_00n, growth: 50_00n, currentBalance: 9700_00n },
          ],
        },
        30_000n,
        12
      );
      expect(10000_00n + sparseReal.lifetimeGrowth - sparseReal.lifetimeWithdrawal).toBe(
        sparseReal.amortizationSchedule[1].currentBalance
      );
    });
  });

  describe('End-to-end 3-phase lifecycle consistency (debt -> career savings -> retirement)', () => {
    it('maintains one consistent period-0 purchasing-power axis across all three phases', () => {
      const inflation = 30_000n; // 3% annual inflation

      // Phase 1 (Periods 1..N): Pay off student loan with fixed nominal payment
      const studentLoan = new Loan(25000_00n, 60_000n, 12, 10, 'Student Loan');
      const debtNominal = payLoans([studentLoan], 500_00n);
      const debtReal = deflateLoansPaymentSchedule(debtNominal, inflation, 12);
      const debtPayoffPeriod = debtNominal[TOTALS].amortizationSchedule.length;

      expect(debtReal[TOTALS].amortizationSchedule[0].period).toBe(1);
      expect(debtReal[TOTALS].lifetimePrincipal + debtReal[TOTALS].lifetimeInterest).toBeLessThan(
        debtNominal[TOTALS].lifetimePrincipal + debtNominal[TOTALS].lifetimeInterest
      );

      // Phase 2 (Periods debtPayoffPeriod+1 .. 360): Career savings with inflation-indexed limit and contributions
      const careerMonths = 360 - debtPayoffPeriod;
      const four01k = new Instrument(
        10000_00n,
        80_000n,
        12,
        '401(k)',
        inflationAdjustedLimit(23000_00n, inflation, 12, { stepIncrement: 500_00n })
      );
      const savingsStream = inflationAdjustedPayment(1500_00n, inflation, 12, {
        cadence: 'annual',
        startPeriod: debtPayoffPeriod,
      });
      const savingsNominal = contributeInstruments([four01k], savingsStream, careerMonths, true, debtPayoffPeriod);
      const savingsReal = deflateInstrumentsContributionSchedule(savingsNominal, inflation, 12);

      const finalSavingsNominal =
        savingsNominal[TOTALS].amortizationSchedule[careerMonths - 1];
      const finalSavingsReal =
        savingsReal[TOTALS].amortizationSchedule[careerMonths - 1];

      expect(savingsNominal[TOTALS].amortizationSchedule[0].period).toBe(debtPayoffPeriod + 1);
      expect(finalSavingsNominal.period).toBe(360);
      expect(finalSavingsReal.currentBalance).toBeLessThan(finalSavingsNominal.currentBalance);

      // Phase 3 (Periods 361..600): 20-year retirement drawdown using waterfall strategy
      const retiredAccount = new Instrument(finalSavingsNominal.currentBalance, 55_000n, 12, 'Retired 401(k)');
      const targetRealMonthlyIncome = 3000_00n; // $3,000/mo in period-0 dollars
      const retirementIncomeStream = inflationAdjustedPayment(targetRealMonthlyIncome, inflation, 12, {
        startPeriod: 360,
      });
      const retirementNominal = performWaterfallDrawdown(
        [retiredAccount],
        retirementIncomeStream,
        240,
        0.15,
        360
      );
      const retirementReal = deflateInstrumentsWithdrawalSchedule(retirementNominal, inflation, 12);

      expect(retirementNominal[TOTALS].amortizationSchedule[0].period).toBe(361);
      expect(retirementNominal[TOTALS].amortizationSchedule[239].period).toBe(600);

      // Real net income in retirement stays pinned to $3,000/mo in today's dollars
      const firstRetReal = retirementReal[TOTALS].amortizationSchedule[0];
      const lastRetReal = retirementReal[TOTALS].amortizationSchedule[239];
      expect(firstRetReal.netAmount >= 2999_99n && firstRetReal.netAmount <= 3000_01n).toBe(true);
      expect(lastRetReal.netAmount >= 2999_99n && lastRetReal.netAmount <= 3000_01n).toBe(true);

      // Continuity check: starting real balance of Phase 3 === ending real balance of Phase 2
      const phase3StartReal =
        lastRetReal.currentBalance -
        retirementReal[TOTALS].lifetimeGrowth +
        retirementReal[TOTALS].lifetimeWithdrawal;
      expect(phase3StartReal).toBe(finalSavingsReal.currentBalance);
    });
  });
});
