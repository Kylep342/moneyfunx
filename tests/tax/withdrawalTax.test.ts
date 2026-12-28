import { describe, expect, it } from 'vitest';
import { RATE_SCALE, TOTALS } from '@/lib/constants';
import { InvalidTaxInputError } from '@/lib/errors';
import { Instrument } from '@/lib/investment/instrument';
import { performWaterfallDrawdown } from '@/lib/investment/strategies';
import { calculateAmortizedWithdrawal, drawdownInstruments } from '@/lib/investment/withdrawals';
import type { ProgressiveWithdrawalTax } from '@/lib/investment/withdrawalTypes';
import { computeBracketTax } from '@/lib/tax/brackets';
import { computeIncomeTax } from '@/lib/tax/incomeTax';
import type { JurisdictionTaxRule, TaxSchedule } from '@/lib/tax/taxTypes';
import {
  createIncomeTaxWithdrawalModel,
  createScheduleWithdrawalTax,
} from '@/lib/tax/withdrawalTax';
import { usFederal2026 } from '@/lib/taxData/us/federal/2026';
import { usCa2026 } from '@/lib/taxData/us/states/ca';
import { usNy2026, usNyNyc2026 } from '@/lib/taxData/us/states/ny';

const SIMPLE_SCHEDULE: TaxSchedule = {
  name: 'Simple Progressive',
  standardDeduction: 12_000_00n,
  brackets: [
    { floor: 0n, rate: 100_000n }, // 10% up to $24k taxable
    { floor: 24_000_00n, rate: 200_000n }, // 20% above $24k taxable
  ],
};

describe('progressive withdrawal tax bridge', () => {
  it('supports ProgressiveWithdrawalTax directly in calculateAmortizedWithdrawal and custom grossUp hooks', () => {
    const ira = new Instrument(100_000_00n, 60_000n, 12, 'Traditional IRA');
    const customModel: ProgressiveWithdrawalTax = {
      computeTax: (gross) => gross / 5n, // 20%
      grossUp: (targetNet) => (targetNet * 5n) / 4n,
    };

    const recAccrue = calculateAmortizedWithdrawal(ira, 100_000_00n, 5_000_00n, 0, customModel, true);
    expect(recAccrue.withdrawal).toBe(5_000_00n);
    expect(recAccrue.netAmount).toBe(4_000_00n);

    const recBefore = calculateAmortizedWithdrawal(ira, 100_000_00n, 5_000_00n, 0, customModel, false);
    expect(recBefore.netAmount).toBe(4_000_00n);

    const sched = drawdownInstruments([ira], 4_000_00n, 2, customModel);
    expect(sched[TOTALS].amortizationSchedule[0].withdrawal).toBe(5_000_00n);
    expect(sched[TOTALS].amortizationSchedule[0].netAmount).toBe(4_000_00n);

    // Empty instruments list edge case
    const empty = drawdownInstruments([], 4_000_00n, 2, customModel);
    expect(empty[TOTALS].lifetimeWithdrawal).toBe(0n);
  });

  describe('createScheduleWithdrawalTax', () => {
    it('computes smooth annualized monthly progressive withdrawals', () => {
      const ira = new Instrument(500_000_00n, 60_000n, 12, 'IRA');
      const model = createScheduleWithdrawalTax(SIMPLE_SCHEDULE, { mode: 'annualized' });

      // Target $4,000/mo net -> $48,000/yr net
      const sched = drawdownInstruments([ira], 4_000_00n, 12, model);
      const recs = sched[TOTALS].amortizationSchedule;

      expect(recs).toHaveLength(12);
      // Every month produces identical smooth gross and net
      for (const rec of recs) {
        expect(rec.netAmount).toBeGreaterThanOrEqual(4_000_00n);
        expect(rec.withdrawal).toBe(recs[0].withdrawal);
      }

      // Sanity check against annual schedule: gross * 12 should yield ~48k net after SIMPLE_SCHEDULE
      const annualGross = recs[0].withdrawal * 12n;
      const annualTax = computeBracketTax(
        annualGross - SIMPLE_SCHEDULE.standardDeduction!,
        SIMPLE_SCHEDULE.brackets
      ).totalTax;
      expect(annualGross - annualTax).toBeGreaterThanOrEqual(48_000_00n);
      expect(annualGross - annualTax).toBeLessThanOrEqual(48_000_12n);
    });

    it('reconciles YTD calendar-year monthly withdrawals to the exact penny of annual tax and resets in year 2', () => {
      const ira = new Instrument(500_000_00n, 60_000n, 12, 'IRA');
      const model = createScheduleWithdrawalTax(SIMPLE_SCHEDULE, { mode: 'ytd' });

      const sched = drawdownInstruments([ira], 4_000_00n, 24, model);
      const recs = sched[TOTALS].amortizationSchedule;

      // Months 1-3 ($12,000 YTD) fit entirely inside the $12,000 standard deduction -> $0 tax!
      expect(recs[0].withdrawal).toBe(4_000_00n);
      expect(recs[0].netAmount).toBe(4_000_00n);
      expect(recs[1].withdrawal).toBe(4_000_00n);
      expect(recs[2].withdrawal).toBe(4_000_00n);
      // Month 4 crosses into 10% bracket -> gross > $4,000
      expect(recs[3].withdrawal).toBeGreaterThan(4_000_00n);

      // Sum of Year 1 monthly taxes === exact annual tax on Year 1 total gross!
      const yr1Gross = recs.slice(0, 12).reduce((s, r) => s + r.withdrawal, 0n);
      const yr1Tax = recs.slice(0, 12).reduce((s, r) => s + (r.withdrawal - r.netAmount), 0n);
      const expectedYr1Tax = computeBracketTax(
        yr1Gross - SIMPLE_SCHEDULE.standardDeduction!,
        SIMPLE_SCHEDULE.brackets
      ).totalTax;
      expect(yr1Tax).toBe(expectedYr1Tax);

      // Month 13 resets YTD accumulators -> back to $0 tax under standard deduction!
      expect(recs[12].withdrawal).toBe(4_000_00n);
      expect(recs[12].netAmount).toBe(4_000_00n);
    });

    it('indexes brackets forward with inflation and handles zero-deduction / zero-gross edge cases', () => {
      const ira = new Instrument(500_000_00n, 60_000n, 12, 'IRA');
      const indexedModel = createScheduleWithdrawalTax(SIMPLE_SCHEDULE, {
        mode: 'annualized',
        inflation: 100_000n, // 10% annual inflation
        inflationOptions: { cadence: 'annual' },
      });

      const sched = drawdownInstruments([ira], 4_000_00n, 13, indexedModel);
      const recs = sched[TOTALS].amortizationSchedule;
      // Year 2 (month 13) has higher indexed deduction & brackets -> lower gross needed for same $4k nominal net!
      expect(recs[12].withdrawal).toBeLessThan(recs[0].withdrawal);

      // Zero-deduction schedule + zero gross amount
      const noDed = createScheduleWithdrawalTax({ brackets: SIMPLE_SCHEDULE.brackets });
      const recZero = calculateAmortizedWithdrawal(ira, 100_000_00n, 0n, 0, noDed);
      expect(recZero.withdrawal).toBe(0n);
      expect(recZero.netAmount).toBe(0n);
      const recNonZero = calculateAmortizedWithdrawal(ira, 100_000_00n, 1_000_00n, 0, noDed);
      expect(recNonZero.netAmount).toBe(900_00n);

      // Annualized withdrawal fully inside standard deduction yields 0n incremental tax
      const smallAnn = drawdownInstruments([ira], 500_00n, 1, indexedModel);
      expect(smallAnn[TOTALS].amortizationSchedule[0].withdrawal).toBe(500_00n);
      expect(smallAnn[TOTALS].amortizationSchedule[0].netAmount).toBe(500_00n);
    });
  });

  describe('createIncomeTaxWithdrawalModel', () => {
    it('orchestrates a Traditional -> Taxable Brokerage (LTCG + basis) -> Roth waterfall under Federal + CA 2026', () => {
      // Small Traditional IRA depletes in month 1, Taxable Brokerage covers mid-month + month 2, Roth covers month 3
      const tradIra = new Instrument(4_000_00n, 0n, 12, 'Traditional IRA');
      const brokerage = new Instrument(10_000_00n, 0n, 12, 'Taxable Brokerage');
      const rothIra = new Instrument(50_000_00n, 0n, 12, 'Roth IRA');

      const taxModel = createIncomeTaxWithdrawalModel({
        baseInput: {
          filingStatus: 'single',
          federal: usFederal2026,
          states: [usCa2026],
        },
        accountTreatments: {
          [tradIra.id]: { kind: 'ordinary' },
          [brokerage.id]: { kind: 'ltcg', gainRatio: 600_000n }, // 60% gain, 40% basis
          [rothIra.id]: { kind: 'taxExempt' },
        },
        mode: 'annualized',
      });

      const sched = performWaterfallDrawdown(
        [tradIra, brokerage, rothIra],
        6_000_00n, // $6,000/mo ($72k/yr net)
        4,
        taxModel
      );

      // Month 1: Traditional IRA depletes ($4,000 gross); Brokerage fills remaining net with lower LTCG tax
      const m1Trad = sched[tradIra.id].amortizationSchedule[0];
      const m1Brok = sched[brokerage.id].amortizationSchedule[0];
      const m1Total = sched[TOTALS].amortizationSchedule[0];
      expect(m1Trad.withdrawal).toBe(4_000_00n);
      expect(m1Trad.currentBalance).toBe(0n);
      expect(m1Brok.withdrawal).toBeGreaterThan(0n);
      expect(m1Total.netAmount).toBeGreaterThanOrEqual(6_000_00n);

      // Month 3: Brokerage finishes depleting and Roth fills the exact remainder 100% tax-free
      const m3Brok = sched[brokerage.id].amortizationSchedule[2];
      const m3Roth = sched[rothIra.id].amortizationSchedule[2];
      expect(m3Brok.currentBalance).toBe(0n);
      expect(m3Roth.withdrawal).toBe(m3Roth.netAmount);
      expect(m3Roth.withdrawal).toBeGreaterThan(0n);

      // Month 4: Only Roth IRA remains -> 100% tax-free ($6,000 gross === $6,000 net!)
      const m4Roth = sched[rothIra.id].amortizationSchedule[3];
      expect(m4Roth.withdrawal).toBe(6_000_00n);
      expect(m4Roth.netAmount).toBe(6_000_00n);
    });

    it('reconciles YTD multi-jurisdiction drawdown with baselineAnnualIncome to exact annual Form 1040 tax', () => {
      const tradIra = new Instrument(500_000_00n, 0n, 12, 'Traditional IRA');
      const baselinePension = 20_000_00n;

      const taxModel = createIncomeTaxWithdrawalModel({
        baseInput: {
          filingStatus: 'single',
          federal: usFederal2026,
          states: [usCa2026],
          baselineAnnualIncome: { unearnedOrdinaryIncome: baselinePension },
        },
        mode: 'ytd',
      });

      const sched = drawdownInstruments([tradIra], 5_000_00n, 12, taxModel);
      const recs = sched[TOTALS].amortizationSchedule;

      const annualGrossWithdrawn = recs.reduce((s, r) => s + r.withdrawal, 0n);
      const annualWithdrawalTax = recs.reduce((s, r) => s + (r.withdrawal - r.netAmount), 0n);

      const baselineOnlyTax = computeIncomeTax({
        filingStatus: 'single',
        income: { unearnedOrdinaryIncome: baselinePension },
        federal: usFederal2026,
        states: [usCa2026],
      }).totalTax;

      const combinedAnnualTax = computeIncomeTax({
        filingStatus: 'single',
        income: { unearnedOrdinaryIncome: baselinePension + annualGrossWithdrawn },
        federal: usFederal2026,
        states: [usCa2026],
      }).totalTax;

      expect(annualWithdrawalTax).toBe(combinedAnnualTax - baselineOnlyTax);
    });

    it('supports annualized baselineAnnualIncome, inflation indexing on plugins/rules/locals, default 100% LTCG gainRatio, and validates gainRatio', () => {
      const ira = new Instrument(500_000_00n, 0n, 12, 'IRA');
      const brok = new Instrument(500_000_00n, 0n, 12, 'Brokerage');

      // Test inflation indexing on federal plugin + NY plugin + NYC local plugin + annualized baselineAnnualIncome
      const indexedModel = createIncomeTaxWithdrawalModel({
        baseInput: {
          filingStatus: 'single',
          federal: usFederal2026,
          states: [usNy2026],
          locals: [usNyNyc2026],
          baselineAnnualIncome: { unearnedOrdinaryIncome: 20_000_00n },
        },
        accountTreatments: {
          [brok.id]: { kind: 'ltcg' }, // defaults to 100% gainRatio
        },
        mode: 'annualized',
        inflation: 50_000n, // 5%
        inflationOptions: { cadence: 'annual' },
      });

      const sched = drawdownInstruments([ira, brok], 6_000_00n, 13, indexedModel);
      // Year 2 indexed brackets reduce tax slightly vs year 1
      expect(sched[TOTALS].amortizationSchedule[12].withdrawal).toBeLessThan(
        sched[TOTALS].amortizationSchedule[0].withdrawal
      );

      // Plain declarative JurisdictionTaxRule (non-plugin) with inflation + YTD without baselineAnnualIncome
      const plainFed: JurisdictionTaxRule = {
        id: 'plain-fed',
        name: 'Plain Fed',
        level: 'federal',
        base: 'federalAGI',
        ordinaryBrackets: [{ floor: 0n, rate: 100_000n }],
        standardDeduction: 10_000_00n,
      };
      const plainModel = createIncomeTaxWithdrawalModel({
        baseInput: { filingStatus: 'single', federal: plainFed },
        accountTreatments: { [brok.id]: { kind: 'ltcg' } },
        mode: 'ytd',
        inflation: 30_000n,
      });
      const plainSched = drawdownInstruments([brok], 2_000_00n, 2, plainModel);
      expect(plainSched[TOTALS].amortizationSchedule[0].withdrawal).toBe(2_000_00n);
      // Zero gross returns 0n tax
      const zeroRec = calculateAmortizedWithdrawal(brok, 100_00n, 0n, 0, plainModel);
      expect(zeroRec.netAmount).toBe(0n);

      // Invalid gainRatio throws InvalidTaxInputError
      const badModel = createIncomeTaxWithdrawalModel({
        baseInput: { filingStatus: 'single', federal: plainFed },
        accountTreatments: { [brok.id]: { kind: 'ltcg', gainRatio: RATE_SCALE + 1n } },
      });
      expect(() =>
        calculateAmortizedWithdrawal(brok, 100_000_00n, 1_000_00n, 0, badModel)
      ).toThrow(InvalidTaxInputError);
    });
  });
});
