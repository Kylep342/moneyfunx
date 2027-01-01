import { describe, expect, it } from 'vitest';
import { TOTALS } from '@/lib/constants';
import { Loan } from '@/lib/debt/loan';
import { payLoans } from '@/lib/debt/payments';
import { InvalidScheduleEventError, InvalidTaxInputError } from '@/lib/errors';
import { contributeInstruments } from '@/lib/investment/contributions';
import { Instrument } from '@/lib/investment/instrument';
import { drawdownInstruments } from '@/lib/investment/withdrawals';
import { computePriceIndex, inflateAmount, inflationAdjustedPayment } from '@/lib/shared/inflation';
import {
  composePaymentSchedule,
  evaluateStepSchedule,
  stepPaymentSchedule,
  stepRateSchedule,
  sumScheduleOverHorizon,
  validateScheduleEvents,
  type ScheduleEvent,
} from '@/lib/shared/schedules';
import { computePaycheckSchedule } from '@/lib/tax/paycheck';
import { usFederal2026, usIl2026, usNy2026, usNyNyc2026 } from '@/lib/taxData/us/index';

describe('shared/schedules (step-function & ad-hoc cashflow schedules)', () => {
  describe('validateScheduleEvents', () => {
    it('accepts valid set, delta, and lumpSum events including negative delta/lumpSum', () => {
      expect(() =>
        validateScheduleEvents([
          { startPeriod: 1, kind: 'set', amount: 0n, label: 'Zero start' },
          { startPeriod: 5, endPeriod: 22, kind: 'set', amount: 2_000_00n },
          { startPeriod: 10, kind: 'delta', amount: -500_00n },
          { startPeriod: 6, kind: 'lumpSum', amount: 50_000_00n, label: 'Inheritance' },
          { startPeriod: 12, kind: 'lumpSum', amount: -1_000_00n },
        ])
      ).not.toThrow();
    });

    it('rejects invalid startPeriod, endPeriod, and negative set amounts', () => {
      expect(() =>
        validateScheduleEvents([{ startPeriod: 0, kind: 'set', amount: 100_00n }])
      ).toThrow(InvalidScheduleEventError);

      expect(() =>
        validateScheduleEvents([{ startPeriod: 1.5, kind: 'delta', amount: 100_00n }])
      ).toThrow(InvalidScheduleEventError);

      expect(() =>
        validateScheduleEvents([{ startPeriod: 5, endPeriod: 4, kind: 'set', amount: 100_00n }])
      ).toThrow(InvalidScheduleEventError);

      expect(() =>
        validateScheduleEvents([{ startPeriod: 5, endPeriod: 6.5, kind: 'set', amount: 100_00n }])
      ).toThrow(InvalidScheduleEventError);

      expect(() =>
        validateScheduleEvents([{ startPeriod: 1, kind: 'set', amount: -1n }])
      ).toThrow(InvalidScheduleEventError);
    });
  });

  describe('evaluateStepSchedule & stepPaymentSchedule', () => {
    it('models permanent step change (raise in Month 5)', () => {
      const events: ScheduleEvent[] = [
        { startPeriod: 5, kind: 'set', amount: 10_000_00n, label: 'May Raise' },
      ];
      const factory = stepPaymentSchedule(8_000_00n, events);
      const stream = factory();

      const results: bigint[] = [];
      for (let p = 1; p <= 8; p++) {
        results.push(stream.next({ period: p, balance: 0n }).value as bigint);
      }

      expect(results).toEqual([
        8_000_00n,
        8_000_00n,
        8_000_00n,
        8_000_00n,
        10_000_00n,
        10_000_00n,
        10_000_00n,
        10_000_00n,
      ]);
    });

    it('models bounded $0 sabbatical window (Months 5-22) resuming in Month 23', () => {
      const events: ScheduleEvent[] = [
        { startPeriod: 5, endPeriod: 22, kind: 'set', amount: 0n, label: '18-Mo Sabbatical' },
      ];
      expect(evaluateStepSchedule(2_000_00n, events, 4)).toBe(2_000_00n);
      expect(evaluateStepSchedule(2_000_00n, events, 5)).toBe(0n);
      expect(evaluateStepSchedule(2_000_00n, events, 22)).toBe(0n);
      expect(evaluateStepSchedule(2_000_00n, events, 23)).toBe(2_000_00n);
    });

    it('applies overlapping set (last wins), stacked deltas, single-period lumpSum, and minFloor clamp', () => {
      const events: ScheduleEvent[] = [
        { startPeriod: 3, kind: 'set', amount: 5_000_00n },
        { startPeriod: 4, endPeriod: 6, kind: 'set', amount: 3_000_00n },
        { startPeriod: 1, kind: 'delta', amount: 500_00n },
        { startPeriod: 4, endPeriod: 5, kind: 'delta', amount: -4_000_00n },
        { startPeriod: 5, kind: 'lumpSum', amount: 10_000_00n },
      ];

      // Period 2: base 1,000 + delta 500 = 1,500
      expect(evaluateStepSchedule(1_000_00n, events, 2)).toBe(1_500_00n);
      // Period 3: set 5,000 + delta 500 = 5,500
      expect(evaluateStepSchedule(1_000_00n, events, 3)).toBe(5_500_00n);
      // Period 4: set 3,000 (overrides 5,000) + 500 - 4,000 = -500 -> clamped to 0n (or minFloor 800_00n)
      expect(evaluateStepSchedule(1_000_00n, events, 4)).toBe(0n);
      expect(evaluateStepSchedule(1_000_00n, events, 4, 800_00n)).toBe(800_00n);
      // Period 5: set 3,000 + 500 - 4,000 + lumpSum 10,000 = 9,500
      expect(evaluateStepSchedule(1_000_00n, events, 5)).toBe(9_500_00n);
      // Period 6: set 3,000 + 500 (delta2 ended, lumpSum ended) = 3,500
      expect(evaluateStepSchedule(1_000_00n, events, 6)).toBe(3_500_00n);
      // Period 7: set 5,000 (set2 ended, set1 permanent) + 500 = 5,500
      expect(evaluateStepSchedule(1_000_00n, events, 7)).toBe(5_500_00n);
    });

    it('returns a reusable generator factory yielding independent streams and supports next() without args', () => {
      const factory = stepPaymentSchedule(1_000_00n, [
        { startPeriod: 2, kind: 'lumpSum', amount: 500_00n },
      ]);

      const s1 = factory();
      const s2 = factory();

      const seq1 = [s1.next().value, s1.next().value, s1.next().value];
      const seq2 = [s2.next().value, s2.next().value, s2.next().value];

      expect(seq1).toEqual([1_000_00n, 1_500_00n, 1_000_00n]);
      expect(seq2).toEqual(seq1);
    });
  });

  describe('composePaymentSchedule & sumScheduleOverHorizon', () => {
    it('composes nominal and real-dollar (inflateEvents) events on top of inflationAdjustedPayment', () => {
      const inflationRate = 100_000n; // 10%/yr for crisp verification
      const inflatedBase = inflationAdjustedPayment(1_000_00n, inflationRate, 12, {
        cadence: 'annual',
        basePeriod: 0,
      });

      // Nominal lump sum in Month 13 (Year 2 start: base inflates to $1,100, nominal lump sum stays $5,000)
      const nominalComposed = composePaymentSchedule(inflatedBase, [
        { startPeriod: 13, kind: 'lumpSum', amount: 5_000_00n },
      ]);
      const nomStream = nominalComposed();
      let p13Nom = 0n;
      for (let p = 1; p <= 13; p++) {
        p13Nom = nomStream.next({ period: p, balance: 0n }).value as bigint;
      }
      expect(p13Nom).toBe(6_100_00n); // $1,100 base + $5,000 nominal

      // Real-dollar (inflateEvents) lump sum in Month 13: $5,000 real -> $5,500 nominal in Year 2
      const realComposed = composePaymentSchedule(
        inflatedBase,
        [{ startPeriod: 13, kind: 'lumpSum', amount: 5_000_00n }],
        {
          inflateEvents: {
            inflation: inflationRate,
            periodsPerYear: 12,
            cadence: 'annual',
            basePeriod: 0,
          },
        }
      );
      const realStream = realComposed();
      let p13Real = 0n;
      for (let p = 1; p <= 13; p++) {
        p13Real = realStream.next({ period: p, balance: 0n }).value as bigint;
      }
      expect(p13Real).toBe(6_600_00n); // $1,100 base + $5,500 inflated lump sum

      // Default cadence/basePeriod + non-sequential period jump
      const periodicReal = composePaymentSchedule(
        1_000_00n,
        [{ startPeriod: 13, kind: 'set', amount: 2_000_00n }],
        { inflateEvents: { inflation: 120_000n, periodsPerYear: 12 } }
      )();
      expect(periodicReal.next({ period: 1, balance: 0n }).value).toBe(1_000_00n);
      const jumpedVal = periodicReal.next({ period: 13, balance: 0n }).value as bigint;
      const expectedIdx = computePriceIndex(13, 120_000n, 12);
      expect(jumpedVal).toBe(inflateAmount(2_000_00n, expectedIdx));
    });

    it('handles finite exhausted inner generators in composePaymentSchedule and sumScheduleOverHorizon', () => {
      function* finiteBase() {
        yield 100_00n;
      }
      const composed = composePaymentSchedule(finiteBase, [
        { startPeriod: 2, kind: 'delta', amount: 50_00n },
      ]);
      // Period 1: 100 + 0 = 100; Period 2: 0 (done) + 50 = 50; Period 3: 0 + 50 = 50
      expect(sumScheduleOverHorizon(composed, 3)).toBe(200_00n);
      expect(sumScheduleOverHorizon(finiteBase, 3)).toBe(100_00n);
      expect(sumScheduleOverHorizon(100_00n, 0)).toBe(0n);
      expect(sumScheduleOverHorizon(100_00n, 12)).toBe(1_200_00n);

      expect(() => sumScheduleOverHorizon(100_00n, -1)).toThrow(InvalidScheduleEventError);
      expect(() => sumScheduleOverHorizon(100_00n, 1.5)).toThrow(InvalidScheduleEventError);
    });
  });

  describe('Engine integrations (Debt, Investments, Retirement, Paycheck)', () => {
    it('Debt (payLoans): Month 6 +$50k lump sum wipes out 2 small loans + partial 3rd loan; minFloor prevents PaymentTooLowError during sabbatical', () => {
      const loan1 = new Loan(10_000_00n, 60_000n, 12, 5, 'Card A');
      const loan2 = new Loan(15_000_00n, 60_000n, 12, 5, 'Card B');
      const loan3 = new Loan(40_000_00n, 60_000n, 12, 5, 'Auto Loan');
      const totalMin = loan1.minPayment + loan2.minPayment + loan3.minPayment;

      // Month 6 lump sum of +$50k wipes out loan1 AND loan2
      // and cascades the remaining carryover onto loan3 in the same period!
      const windfallSchedule = stepPaymentSchedule(
        totalMin + 200_00n,
        [{ startPeriod: 6, kind: 'lumpSum', amount: 50_000_00n, label: 'Windfall' }],
        { minFloor: totalMin }
      );
      const res = payLoans([loan1, loan2, loan3], windfallSchedule);

      expect(res[loan1.id].amortizationSchedule).toHaveLength(6);
      expect(res[loan1.id].amortizationSchedule[5].principalRemaining).toBe(0n);
      expect(res[loan2.id].amortizationSchedule).toHaveLength(6);
      expect(res[loan2.id].amortizationSchedule[5].principalRemaining).toBe(0n);
      // Loan 3 received massive carryover in Month 6 (> $20k principal drop in a single month)
      expect(res[loan3.id].amortizationSchedule[5].principal).toBeGreaterThan(20_000_00n);
      expect(res[loan3.id].amortizationSchedule[5].principalRemaining).toBeGreaterThan(0n);

      // Sabbatical step-down clamped by minFloor never throws PaymentTooLowError
      const sabbaticalSchedule = stepPaymentSchedule(
        totalMin + 500_00n,
        [{ startPeriod: 5, endPeriod: 22, kind: 'set', amount: 0n, label: 'Sabbatical' }],
        { minFloor: totalMin }
      );
      const sabbaticalRes = payLoans([loan1, loan2, loan3], sabbaticalSchedule);
      expect(sabbaticalRes[TOTALS].amortizationSchedule.length).toBeGreaterThan(22);
    });

    it('Investments (contributeInstruments): Month 6 +$50k windfall spills to uncapped brokerage; Months 5-22 pause compounds without contributions and resumes Month 23', () => {
      const ira = new Instrument(10_000_00n, 60_000n, 12, 'IRA', 6_000_00n); // $500/mo cap
      const brokerage = new Instrument(20_000_00n, 60_000n, 12, 'Taxable Brokerage', 0n); // uncapped

      const windfallSchedule = stepPaymentSchedule(1_000_00n, [
        { startPeriod: 6, kind: 'lumpSum', amount: 50_000_00n, label: 'Windfall' },
      ]);
      const windfallRes = contributeInstruments([ira, brokerage], windfallSchedule, 12);

      // Month 6: IRA takes its $500 periodic cap, uncapped brokerage absorbs the remaining $50,500!
      expect(windfallRes[ira.id].amortizationSchedule[5].contribution).toBe(500_00n);
      expect(windfallRes[brokerage.id].amortizationSchedule[5].contribution).toBe(50_500_00n);
      expect(windfallRes[TOTALS].amortizationSchedule[5].contribution).toBe(51_000_00n);

      // Pause Months 5-22 ($0 contribution), resume Month 23
      const pauseSchedule = stepPaymentSchedule(1_000_00n, [
        { startPeriod: 5, endPeriod: 22, kind: 'set', amount: 0n, label: 'Contribution Pause' },
      ]);
      const pauseRes = contributeInstruments([ira, brokerage], pauseSchedule, 24);
      expect(pauseRes[TOTALS].amortizationSchedule[3].contribution).toBe(1_000_00n);
      for (let idx = 4; idx <= 21; idx++) {
        expect(pauseRes[TOTALS].amortizationSchedule[idx].contribution).toBe(0n);
        expect(pauseRes[TOTALS].amortizationSchedule[idx].growth).toBeGreaterThan(0n);
      }
      expect(pauseRes[TOTALS].amortizationSchedule[22].contribution).toBe(1_000_00n);
    });

    it('Retirement (drawdownInstruments): Year 10 -$2,000/mo Social Security offset + Year 5 +$30,000 one-time expense', () => {
      const portfolio = new Instrument(2_000_000_00n, 60_000n, 12, 'Portfolio');
      const spendingSchedule = stepPaymentSchedule(6_000_00n, [
        { startPeriod: 60, kind: 'lumpSum', amount: 30_000_00n, label: 'Roof / Car' },
        { startPeriod: 121, kind: 'delta', amount: -2_000_00n, label: 'Social Security Starts' },
      ]);

      const res = drawdownInstruments([portfolio], spendingSchedule, 132, 0);
      const sched = res[portfolio.id].amortizationSchedule;

      expect(sched[0].withdrawal).toBe(6_000_00n);
      expect(sched[59].withdrawal).toBe(36_000_00n); // Month 60: $6k + $30k lump sum
      expect(sched[119].withdrawal).toBe(6_000_00n); // Month 120: still $6k
      expect(sched[120].withdrawal).toBe(4_000_00n); // Month 121: $6k - $2k SS offset
      expect(sched[131].withdrawal).toBe(4_000_00n);
    });

    it('Paycheck (computePaycheckSchedule): mid-year raise shifts OASDI cap earlier and reconciles every column to annualTaxResult', () => {
      const raiseSchedule = stepPaymentSchedule(7_500_00n, [
        { startPeriod: 9, kind: 'set', amount: 10_000_00n, label: 'May Raise' },
      ]);
      const baselineSchedule = stepPaymentSchedule(7_500_00n, []);

      const raiseRes = computePaycheckSchedule({
        taxInput: {
          filingStatus: 'single',
          income: { wages: 0n },
          federal: usFederal2026,
          states: [usNy2026],
          locals: [usNyNyc2026],
        },
        periodsPerYear: 24,
        wageSchedule: raiseSchedule,
        periodWageOverrides: { 12: 5_000_00n },
      });

      const flatRes = computePaycheckSchedule({
        taxInput: {
          filingStatus: 'single',
          income: { wages: 180_000_00n },
          federal: usFederal2026,
          states: [usNy2026],
          locals: [usNyNyc2026],
        },
        periodsPerYear: 24,
        wageSchedule: baselineSchedule,
      });

      // 8 * $7,500 ($60k) + 16 * $10,000 ($160k) + $5k bonus = $225,000 exact
      expect(raiseRes.annualTaxResult.grossIncome).toBe(225_000_00n);
      expect(raiseRes.oasdiCapPeriod).not.toBeNull();
      expect(flatRes.oasdiCapPeriod).toBeNull(); // $180k < $184.5k 2026 OASDI cap

      // Post-raise checks carry higher federal, state, and local withholding than pre-raise checks
      expect(raiseRes.records[9].federalIncomeTax).toBeGreaterThan(
        raiseRes.records[0].federalIncomeTax
      );
      expect(raiseRes.records[9].stateTax).toBeGreaterThan(raiseRes.records[0].stateTax);
      expect(raiseRes.records[9].localTax).toBeGreaterThan(raiseRes.records[0].localTax);

      // Exact column reconciliation to annualTaxResult
      const sumCol = (fn: (r: (typeof raiseRes.records)[number]) => bigint): bigint =>
        raiseRes.records.reduce((acc, r) => acc + fn(r), 0n);

      expect(sumCol((r) => r.grossPay)).toBe(225_000_00n);
      expect(sumCol((r) => r.totalTax)).toBe(raiseRes.annualTaxResult.totalTax);
      expect(sumCol((r) => r.stateTax)).toBe(raiseRes.annualTaxResult.states[0].totalTax);
      expect(sumCol((r) => r.localTax)).toBe(raiseRes.annualTaxResult.locals[0].totalTax);
    });

    it('Paycheck (computePaycheckSchedule): mid-year layoff ($0 Checks 9-24) yields $0 gross/tax/deductions/net on unpaid checks and exact 8-check reconciliation', () => {
      const layoffSchedule = stepPaymentSchedule(7_500_00n, [
        { startPeriod: 9, kind: 'set', amount: 0n, label: 'Mid-Year Layoff' },
      ]);

      const layoffRes = computePaycheckSchedule({
        taxInput: {
          filingStatus: 'single',
          income: { wages: 0n },
          preTaxDeductions: {
            incomeTaxOnly: 8_000_00n,
            ficaAndIncomeTax: 1_600_00n,
          },
          federal: usFederal2026,
          states: [usIl2026],
        },
        periodsPerYear: 24,
        annualPostTaxDeductions: 800_00n,
        wageSchedule: layoffSchedule,
      });

      // 8 paid checks * $7,500 = $60,000 exact annual wages
      expect(layoffRes.annualTaxResult.grossIncome).toBe(60_000_00n);

      // Checks 9-24 must have $0 across gross, deductions, all taxes, and netDeposit
      for (let i = 8; i < 24; i++) {
        const rec = layoffRes.records[i];
        expect(rec.grossPay).toBe(0n);
        expect(rec.preTax401k).toBe(0n);
        expect(rec.preTaxFica).toBe(0n);
        expect(rec.postTaxDeductions).toBe(0n);
        expect(rec.federalIncomeTax).toBe(0n);
        expect(rec.oasdiTax).toBe(0n);
        expect(rec.medicareTax).toBe(0n);
        expect(rec.additionalMedicareTax).toBe(0n);
        expect(rec.stateTax).toBe(0n);
        expect(rec.localTax).toBe(0n);
        expect(rec.totalTax).toBe(0n);
        expect(rec.netDeposit).toBe(0n);
      }

      // Paid checks 1-8 reconcile to exact annual totals
      const sumCol = (fn: (r: (typeof layoffRes.records)[number]) => bigint): bigint =>
        layoffRes.records.reduce((acc, r) => acc + fn(r), 0n);

      expect(sumCol((r) => r.preTax401k)).toBe(8_000_00n);
      expect(sumCol((r) => r.preTaxFica)).toBe(1_600_00n);
      expect(sumCol((r) => r.postTaxDeductions)).toBe(800_00n);
      expect(sumCol((r) => r.totalTax)).toBe(layoffRes.annualTaxResult.totalTax);
    });

    it('Paycheck (computePaycheckSchedule): validates negative wageSchedule values and handles exhausted/zero-taxable schedules', () => {
      function* negativeWages() {
        yield -100_00n;
      }
      expect(() =>
        computePaycheckSchedule({
          taxInput: { filingStatus: 'single', income: {}, federal: usFederal2026 },
          periodsPerYear: 12,
          wageSchedule: negativeWages,
        })
      ).toThrow(InvalidTaxInputError);

      // Finite wageSchedule exhausted after 2 checks
      function* twoChecksOnly() {
        yield 5_000_00n;
        yield 5_000_00n;
      }
      const finiteRes = computePaycheckSchedule({
        taxInput: { filingStatus: 'single', income: {}, federal: usFederal2026 },
        periodsPerYear: 4,
        wageSchedule: twoChecksOnly,
      });
      expect(finiteRes.annualTaxResult.grossIncome).toBe(10_000_00n);
      expect(finiteRes.records[2].grossPay).toBe(0n);
      expect(finiteRes.records[3].grossPay).toBe(0n);

      // 100% pre-tax deduction leaves periodTaxableWeights === 0n -> falls back to periodGrossPay weights
      const fullyDeferred = computePaycheckSchedule({
        taxInput: { filingStatus: 'single', income: {}, federal: usFederal2026 },
        periodsPerYear: 2,
        preTax401k: { mode: 'annual', annualAmount: 10_000_00n },
        wageSchedule: stepPaymentSchedule(5_000_00n, []),
      });
      expect(fullyDeferred.annualTaxResult.grossIncome).toBe(10_000_00n);
      expect(fullyDeferred.records[0].preTax401k).toBe(5_000_00n);
    });

    it('Variable APR (stepRateSchedule): models 0% intro APR jump, capped ARM resets, and investment glidepaths', () => {
      // 0% intro APR for Months 1-12, jumping to 24% APR in Month 13+
      const introRate = stepRateSchedule(0n, [
        { startPeriod: 13, kind: 'set', amount: 240_000n, label: 'Post-Intro APR' },
      ]);
      const promoCard = new Loan(6_000_00n, introRate, 12, 3, '0% Promo Card');
      const zeroAprCard = new Loan(6_000_00n, 0n, 12, 3, 'True 0% Card');

      // calculateMinPayment must account for the Month 13+ 24% jump rather than short-circuiting on period 1's 0%
      expect(promoCard.minPayment).toBeGreaterThan(zeroAprCard.minPayment);

      const promoSched = payLoans([promoCard], promoCard.minPayment);
      const records = promoSched[promoCard.id].amortizationSchedule;
      expect(records[0].interest).toBe(0n); // Month 1: 0% intro APR
      expect(records[11].interest).toBe(0n); // Month 12: still 0%
      expect(records[12].interest).toBeGreaterThan(0n); // Month 13: 24% APR kicks in

      // ARM rate schedule with lifetime ceiling cap + floor
      const armRate = stepRateSchedule(
        55_000n,
        [
          { startPeriod: 13, kind: 'delta', amount: 30_000n }, // 8.5%
          { startPeriod: 25, kind: 'delta', amount: 40_000n }, // 12.5% -> capped at 10.5%
        ],
        { minFloor: 30_000n, maxCeiling: 105_000n }
      );
      expect(armRate(1, 0n)).toBe(55_000n);
      expect(armRate(13, 0n)).toBe(85_000n);
      expect(armRate(25, 0n)).toBe(105_000n);

      // Investment return glidepath (8% -> 5% at Month 13)
      const glidepath = stepRateSchedule(80_000n, [
        { startPeriod: 13, kind: 'set', amount: 50_000n, label: 'Conservative Glidepath' },
      ]);
      const fund = new Instrument(100_000_00n, glidepath, 12, 'Target Date Fund');
      const contribRes = contributeInstruments([fund], 0n, 14);
      expect(contribRes[fund.id].amortizationSchedule[0].growth).toBe(666_67n); // 8%/12 on $100k
      expect(contribRes[fund.id].amortizationSchedule[12].growth).toBeLessThan(500_00n); // drops to 5%/12

      // Invalid ceiling < floor throws InvalidScheduleEventError
      expect(() =>
        stepRateSchedule(50_000n, [], { minFloor: 60_000n, maxCeiling: 50_000n })
      ).toThrow(InvalidScheduleEventError);
    });
  });
});
