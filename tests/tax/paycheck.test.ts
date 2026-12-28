import { describe, expect, it } from 'vitest';
import { RATE_SCALE } from '@/lib/constants';
import { InvalidTaxInputError } from '@/lib/errors';
import { computeIncomeTax, computePreTaxDelta, solveIncomeTaxGrossUp } from '@/lib/tax/incomeTax';
import { computePaycheckSchedule } from '@/lib/tax/paycheck';
import type { IncomeTaxInput, JurisdictionTaxRule } from '@/lib/tax/taxTypes';
import {
  getUsContributionLimits,
  usContributionLimits2025,
  usContributionLimits2026,
  usFederal2026,
  usIl2026,
} from '@/lib/taxData/us/index';

const IL_2026_GOLDEN_INPUT: IncomeTaxInput = {
  filingStatus: 'single',
  income: { wages: 206_258_61n },
  preTaxDeductions: {
    incomeTaxOnly: 11_638_30n,
    ficaAndIncomeTax: 1_687_56n,
  },
  federal: usFederal2026,
  states: [usIl2026],
};

describe('tax/paycheck, preTaxDelta, solveIncomeTaxGrossUp, and US contribution limits', () => {
  describe('Golden Reference: Real 2026 Semi-Monthly IL Payslip', () => {
    it('reconciles every tax and deduction column to the exact penny with zero rounding drift', () => {
      const sched = computePaycheckSchedule({
        taxInput: IL_2026_GOLDEN_INPUT,
        periodsPerYear: 24,
      });

      expect(sched.periodsPerYear).toBe(24);
      expect(sched.records).toHaveLength(24);
      expect(sched.annualTaxResult.federalAGI).toBe(192_932_75n);

      const fedIncomeTaxAnnual =
        sched.annualTaxResult.federal.totalTax - sched.annualTaxResult.federal.payrollTotalTax;
      expect(fedIncomeTaxAnnual).toBe(35_037_86n);

      const sumCol = (fn: (r: (typeof sched.records)[number]) => bigint): bigint =>
        sched.records.reduce((acc, r) => acc + fn(r), 0n);

      expect(sumCol((r) => r.grossPay)).toBe(206_258_61n);
      expect(sumCol((r) => r.preTax401k)).toBe(11_638_30n);
      expect(sumCol((r) => r.preTaxFica)).toBe(1_687_56n);
      expect(sumCol((r) => r.federalIncomeTax)).toBe(35_037_86n);
      expect(sumCol((r) => r.oasdiTax)).toBe(11_439_00n);
      expect(sumCol((r) => r.medicareTax)).toBe(2_966_28n);
      expect(sumCol((r) => r.additionalMedicareTax)).toBe(41_14n);
      expect(sumCol((r) => r.selfEmploymentTax)).toBe(0n);
      expect(sumCol((r) => r.stateTax)).toBe(9_405_38n);
      expect(sumCol((r) => r.localTax)).toBe(0n);
      expect(sumCol((r) => r.totalTax)).toBe(sched.annualTaxResult.totalTax);
      expect(sched.annualNetDeposit).toBe(134_043_09n);
      expect(sumCol((r) => r.netDeposit)).toBe(134_043_09n);

      // Exact milestone checks: OASDI caps at check #22, zero on #23 and #24
      expect(sched.oasdiCapPeriod).toBe(22);
      expect(sched.records[21].milestones).toContain('oasdiCapHit');
      expect(sched.records[22].oasdiTax).toBe(0n);
      expect(sched.records[23].oasdiTax).toBe(0n);

      // Additional Medicare triggers on check #24 for exact $41.14
      expect(sched.additionalMedicarePeriod).toBe(24);
      expect(sched.records[23].additionalMedicareTax).toBe(41_14n);
      expect(sched.records[23].milestones).toContain('additionalMedicareStarted');

      expect(sched.preTax401kCapPeriod).toBeNull();
      expect(sched.firstCheckNet).toBe(sched.records[0].netDeposit);
      expect(sched.lastCheckNet).toBe(sched.records[23].netDeposit);
      expect(sched.lastCheckNet).toBeGreaterThan(sched.firstCheckNet);
    });

    it('supports percent-mode 401(k) front-loading with mid-year cap detection and zero subsequent deferrals', () => {
      const sched = computePaycheckSchedule({
        taxInput: IL_2026_GOLDEN_INPUT,
        periodsPerYear: 24,
        preTax401k: {
          mode: 'percent',
          rate: 200_000n, // 20% of W-2 wages
          annualCap: usContributionLimits2026.electiveDeferral401k, // $24,500
        },
        annualPostTaxDeductions: 2_400_00n,
        employerMatchRate: 40_000n, // 4% employer match
      });

      expect(sched.preTax401kCapPeriod).not.toBeNull();
      expect(sched.preTax401kCapPeriod!).toBeLessThan(24);
      const capIdx = sched.preTax401kCapPeriod! - 1;
      expect(sched.records[capIdx].milestones).toContain('preTax401kCapHit');

      // All subsequent checks have $0 preTax401k
      for (let i = capIdx + 1; i < 24; i++) {
        expect(sched.records[i].preTax401k).toBe(0n);
      }

      // Total 401(k) equals exact $24,500 cap
      const total401k = sched.records.reduce((s, r) => s + r.preTax401k, 0n);
      expect(total401k).toBe(24_500_00n);
      expect(sched.annualPostTaxDeductions).toBe(2_400_00n);
      expect(sched.annualEmployerMatch).toBeGreaterThan(0n);
    });

    it('supports annual-mode 401(k) override, periodWageOverrides (bonuses), non-plugin rules, and netDeposit clamping', () => {
      // Mid-year bonus in period 6 pulls OASDI cap earlier
      const withBonus = computePaycheckSchedule({
        taxInput: IL_2026_GOLDEN_INPUT,
        periodsPerYear: 24,
        preTax401k: { mode: 'annual', annualAmount: 24_500_00n },
        periodWageOverrides: { 6: 40_000_00n },
      });
      expect(withBonus.oasdiCapPeriod).toBeLessThan(22);
      expect(withBonus.annualTaxResult.grossIncome).toBe(246_258_61n);

      // Plain rule with no payrollRules + extreme post-tax deductions clamping netDeposit to 0n
      const plainFed: JurisdictionTaxRule = {
        id: 'plain-fed',
        name: 'Plain',
        level: 'federal',
        base: 'federalAGI',
        ordinaryBrackets: [{ floor: 0n, rate: 100_000n }],
      };
      const clamped = computePaycheckSchedule({
        taxInput: {
          filingStatus: 'single',
          income: { wages: 1_000_00n },
          preTaxDeductions: { ficaAndIncomeTax: 2_000_00n },
          federal: plainFed,
        },
        periodsPerYear: 2,
        preTax401k: { mode: 'percent', rate: RATE_SCALE, annualCap: 10_000_00n },
        annualPostTaxDeductions: 5_000_00n,
      });
      expect(clamped.records[0].oasdiTax).toBe(0n);
      expect(clamped.records[0].medicareTax).toBe(0n);
      expect(clamped.records[0].netDeposit).toBe(0n);
      expect(clamped.preTax401kCapPeriod).toBeNull();

      // Zero wages + percent-mode 401(k) with cap 0n
      const zeroWages = computePaycheckSchedule({
        taxInput: { filingStatus: 'single', income: {}, federal: plainFed },
        periodsPerYear: 1,
        preTax401k: { mode: 'percent', rate: 100_000n, annualCap: 0n },
      });
      expect(zeroWages.records[0].preTax401k).toBe(0n);

      // Percent-mode 401(k) where raw deferral would exceed w2? (rate <= RATE_SCALE so raw <= w2;
      // verify exact cap hit on final check leaves preTax401kCapPeriod === null)
      const capOnLastCheck = computePaycheckSchedule({
        taxInput: { filingStatus: 'single', income: { wages: 10_000_00n }, federal: plainFed },
        periodsPerYear: 2,
        preTax401k: { mode: 'percent', rate: 500_000n, annualCap: 5_000_00n },
      });
      expect(capOnLastCheck.preTax401kCapPeriod).toBeNull();
    });

    it('validates invalid paycheck schedule inputs', () => {
      expect(() =>
        computePaycheckSchedule({ taxInput: IL_2026_GOLDEN_INPUT, periodsPerYear: 0 })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({ taxInput: IL_2026_GOLDEN_INPUT, periodsPerYear: 12.5 })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          annualPostTaxDeductions: -1n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          employerMatchRate: RATE_SCALE + 1n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          preTax401k: { mode: 'annual', annualAmount: -1n },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          preTax401k: { mode: 'percent', rate: RATE_SCALE + 1n, annualCap: 100_00n },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          preTax401k: { mode: 'percent', rate: 100_000n, annualCap: -1n },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          periodWageOverrides: { 13: 1_000_00n },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computePaycheckSchedule({
          taxInput: IL_2026_GOLDEN_INPUT,
          periodsPerYear: 12,
          periodWageOverrides: { 6: -1n },
        })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('computePreTaxDelta', () => {
    it('computes exact 28.95% combined savings rate on the IL 2026 profile from $11,638.30 to $24,500', () => {
      const delta = computePreTaxDelta(IL_2026_GOLDEN_INPUT, {
        baselineAmount: 11_638_30n,
        candidateAmount: 24_500_00n,
      });

      expect(delta.contributionDelta).toBe(12_861_70n);
      // 24% Federal + 4.95% IL = 28.95% (289_500n)
      expect(delta.effectiveSavingsRate).toBe(289_500n);
      expect(delta.taxSavings).toBe(3_723_46n);
      expect(delta.baselineTakeHome).toBe(134_043_09n);
      expect(delta.takeHomeDelta).toBe(delta.taxSavings - delta.contributionDelta);
      expect(delta.takeHomeDelta).toBeLessThan(0n);
    });

    it('supports default baseline 0n, ficaAndIncomeTax bucket, decreasing contributions, zero delta, and takeHome clamp', () => {
      // HSA (ficaAndIncomeTax) saves federal + IL + Medicare + Additional Medicare
      const hsaDelta = computePreTaxDelta(IL_2026_GOLDEN_INPUT, {
        candidateAmount: 4_400_00n,
        bucket: 'ficaAndIncomeTax',
      });
      expect(hsaDelta.baselineAmount).toBe(0n);
      expect(hsaDelta.effectiveSavingsRate).toBeGreaterThan(289_500n);

      // Decreasing contribution (negative delta)
      const decrease = computePreTaxDelta(IL_2026_GOLDEN_INPUT, {
        baselineAmount: 20_000_00n,
        candidateAmount: 10_000_00n,
      });
      expect(decrease.contributionDelta).toBe(-10_000_00n);
      expect(decrease.taxSavings).toBeLessThan(0n);

      // Zero delta
      const zero = computePreTaxDelta(IL_2026_GOLDEN_INPUT, {
        baselineAmount: 10_000_00n,
        candidateAmount: 10_000_00n,
        postTaxDeductions: 500_000_00n, // clamps takeHome to 0n
      });
      expect(zero.effectiveSavingsRate).toBe(0n);
      expect(zero.baselineTakeHome).toBe(0n);
      expect(zero.candidateTakeHome).toBe(0n);

      // Input without preTaxDeductions defined at all
      const noPreTax = computePreTaxDelta(
        { filingStatus: 'single', income: { wages: 80_000_00n }, federal: usFederal2026 },
        { candidateAmount: 5_000_00n }
      );
      expect(noPreTax.taxSavings).toBeGreaterThan(0n);

      // Validation
      expect(() =>
        computePreTaxDelta(IL_2026_GOLDEN_INPUT, { candidateAmount: -1n })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('solveIncomeTaxGrossUp', () => {
    it('solves exact minimum W-2 gross needed to net $120,000 in IL 2026 to the exact cent', () => {
      const targetNet = 120_000_00n;
      const base = {
        filingStatus: 'single' as const,
        preTaxDeductions: IL_2026_GOLDEN_INPUT.preTaxDeductions,
        federal: usFederal2026,
        states: [usIl2026],
      };

      const solved = solveIncomeTaxGrossUp(targetNet, base);
      expect(solved.targetNet).toBe(targetNet);
      expect(solved.result.netIncome).toBeGreaterThanOrEqual(targetNet);

      const oneCentLess = computeIncomeTax({
        ...base,
        income: { wages: solved.requiredGrossForBucket - 1n },
      });
      expect(oneCentLess.netIncome).toBeLessThan(targetNet);
    });

    it('supports baselineIncome, alternate buckets, zero targetNet, and validates negative targetNet', () => {
      const zero = solveIncomeTaxGrossUp(0n, {
        filingStatus: 'single',
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(zero.requiredGrossForBucket).toBe(0n);
      expect(zero.result.totalTax).toBe(0n);

      const retiree = solveIncomeTaxGrossUp(
        80_000_00n,
        {
          filingStatus: 'single',
          federal: usFederal2026,
          states: [usIl2026],
          baselineIncome: { taxExemptIncome: 20_000_00n },
        },
        'unearnedOrdinaryIncome'
      );
      expect(retiree.result.netIncome).toBeGreaterThanOrEqual(80_000_00n);
      expect(retiree.result.states[0].totalTax).toBe(0n); // IL exempts 401(k)/IRA!

      expect(() =>
        solveIncomeTaxGrossUp(-1n, {
          filingStatus: 'single',
          federal: usFederal2026,
        })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('Statutory US Contribution Limits (2025 & 2026)', () => {
    it('exports verified 2025 and 2026 IRS retirement and HSA limits', () => {
      expect(getUsContributionLimits(2025)).toBe(usContributionLimits2025);
      expect(getUsContributionLimits(2026)).toBe(usContributionLimits2026);
      expect(getUsContributionLimits(2020)).toBeUndefined();

      expect(usContributionLimits2025).toEqual({
        taxYear: 2025,
        electiveDeferral401k: 23_500_00n,
        catchUp401k: 7_500_00n,
        superCatchUp401k: 11_250_00n,
        totalAnnual401kAdditions: 70_000_00n,
        ira: 7_000_00n,
        iraCatchUp: 1_000_00n,
        hsaSelfOnly: 4_300_00n,
        hsaFamily: 8_550_00n,
        hsaCatchUp: 1_000_00n,
      });

      expect(usContributionLimits2026).toEqual({
        taxYear: 2026,
        electiveDeferral401k: 24_500_00n,
        catchUp401k: 8_000_00n,
        superCatchUp401k: 11_250_00n,
        totalAnnual401kAdditions: 72_000_00n,
        ira: 7_500_00n,
        iraCatchUp: 1_100_00n,
        hsaSelfOnly: 4_400_00n,
        hsaFamily: 8_750_00n,
        hsaCatchUp: 1_000_00n,
      });
    });
  });
});
