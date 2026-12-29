import { describe, expect, it } from 'vitest';
import { RATE_SCALE } from '@/lib/constants';
import { InvalidTaxInputError } from '@/lib/errors';
import { computeIncomeTax } from '@/lib/tax/incomeTax';
import {
  computeSupplementalWithholdingGap,
  evaluateWithholdingCheckup,
} from '@/lib/tax/withholding';
import {
  usFederal2026,
  usIl2026,
  usNy2026,
  usNyNyc2026,
  usWithholdingRules,
} from '@/lib/taxData/us/index';

describe('tax/withholding & usWithholdingRules', () => {
  describe('usWithholdingRules statutory defaults', () => {
    it('exports IRS Publication 15 and Form 2210 statutory constants', () => {
      expect(usWithholdingRules).toEqual({
        supplementalBaseRate: 220_000n,
        supplementalHighRate: 370_000n,
        supplementalHighThreshold: 100_000_000n,
        safeHarborMinOwed: 100_000n,
        safeHarborCurrentYearRate: 900_000n,
        safeHarborPriorYearBaseRate: 1_000_000n,
        safeHarborPriorYearHighRate: 1_100_000n,
        safeHarborPriorYearHighAgiThreshold: {
          single: 15_000_000n,
          marriedFilingJointly: 15_000_000n,
          marriedFilingSeparately: 7_500_000n,
          headOfHousehold: 15_000_000n,
        },
      });
    });
  });

  describe('computeSupplementalWithholdingGap', () => {
    it('computes $3,500 shortfall for $35k bonus in the 32% bracket and $0 shortfall in the 12% bracket', () => {
      // Single 2026: $250k wages -> taxable = $233,900 -> 32% bracket ($201,775..$256,225)
      const highEarner = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 250_000_00n },
        federal: usFederal2026,
      });
      const highGap = computeSupplementalWithholdingGap({
        supplementalIncome: 35_000_00n,
        taxResult: highEarner,
      });
      expect(highGap).toEqual({
        amount: 35_000_00n,
        effectiveFlatRate: 220_000n,
        federalMarginalRate: 320_000n,
        withheldAtFlatRate: 7_700_00n,
        estimatedFederalTax: 11_200_00n,
        shortfall: 3_500_00n,
      });

      // Single 2026: $50k wages -> taxable = $33,900 -> 12% bracket
      const lowEarner = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 50_000_00n },
        federal: usFederal2026,
      });
      const lowGap = computeSupplementalWithholdingGap({
        supplementalIncome: 35_000_00n,
        taxResult: lowEarner,
      });
      expect(lowGap.federalMarginalRate).toBe(120_000n);
      expect(lowGap.withheldAtFlatRate).toBe(7_700_00n);
      expect(lowGap.estimatedFederalTax).toBe(4_200_00n);
      expect(lowGap.shortfall).toBe(0n);
    });

    it('applies 22% up to $1M and 37% above $1M on $1.2M supplemental wages', () => {
      // Single 2026: $1.5M wages -> 37% top bracket
      const exec = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 1_500_000_00n },
        federal: usFederal2026,
      });
      const gap = computeSupplementalWithholdingGap({
        supplementalIncome: 1_200_000_00n,
        taxResult: exec,
        rules: usWithholdingRules,
      });
      // Withheld: $1M * 22% ($220k) + $200k * 37% ($74k) = $294,000 -> effective 24.5% (245_000n)
      // Estimated: $1.2M * 37% = $444,000 -> shortfall = $150,000
      expect(gap.withheldAtFlatRate).toBe(294_000_00n);
      expect(gap.estimatedFederalTax).toBe(444_000_00n);
      expect(gap.shortfall).toBe(150_000_00n);
      expect(gap.effectiveFlatRate).toBe(245_000n);
    });

    it('handles zero supplemental income, zero taxable income, and validates inputs', () => {
      const zeroTax = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 10_000_00n }, // below $16,100 std deduction
        federal: usFederal2026,
      });
      const zeroGap = computeSupplementalWithholdingGap({
        supplementalIncome: 0n,
        taxResult: zeroTax,
      });
      expect(zeroGap).toEqual({
        amount: 0n,
        effectiveFlatRate: 0n,
        federalMarginalRate: 0n,
        withheldAtFlatRate: 0n,
        estimatedFederalTax: 0n,
        shortfall: 0n,
      });

      expect(() =>
        computeSupplementalWithholdingGap({ supplementalIncome: -1n, taxResult: zeroTax })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computeSupplementalWithholdingGap({
          supplementalIncome: 1_000_00n,
          taxResult: zeroTax,
          rules: {
            supplementalBaseRate: RATE_SCALE + 1n,
            supplementalHighRate: 370_000n,
            supplementalHighThreshold: 100_000_000n,
          },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computeSupplementalWithholdingGap({
          supplementalIncome: 1_000_00n,
          taxResult: zeroTax,
          rules: {
            supplementalBaseRate: 220_000n,
            supplementalHighRate: -1n,
            supplementalHighThreshold: 100_000_000n,
          },
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computeSupplementalWithholdingGap({
          supplementalIncome: 1_000_00n,
          taxResult: zeroTax,
          rules: {
            supplementalBaseRate: 220_000n,
            supplementalHighRate: 370_000n,
            supplementalHighThreshold: -1n,
          },
        })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('evaluateWithholdingCheckup', () => {
    it('projects April refund / owed balances and solves ceiling Form W-4 Step 4(c) extra per check', () => {
      const taxResult = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 120_000_00n },
        federal: usFederal2026,
        states: [usNy2026],
        locals: [usNyNyc2026],
      });
      const expectedFed = taxResult.federal.totalTax - taxResult.federal.payrollTotalTax;
      const expectedStateLocal = taxResult.states[0].totalTax + taxResult.locals[0].totalTax;

      // Under-withheld on federal by $1,000.01 and state/local by $500.01 with 4 checks left
      // Ceiling division: ceil(100001 / 4) = 25001n ($250.01); ceil(50001 / 4) = 12501n ($125.01)
      const owed = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 20,
        ytdFederalWithheld: expectedFed - 1_000_01n,
        ytdStateWithheld: expectedStateLocal - 500_01n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        supplementalIncome: 20_000_00n,
      });

      expect(owed.checksCompleted).toBe(20);
      expect(owed.checksRemaining).toBe(4);
      expect(owed.expectedFederalLiability).toBe(expectedFed);
      expect(owed.expectedStateLocalLiability).toBe(expectedStateLocal);
      expect(owed.federalBalance).toBe(-1_000_01n);
      expect(owed.stateBalance).toBe(-500_01n);
      expect(owed.combinedBalance).toBe(-1_500_02n);
      expect(owed.extraFederalPerRemainingCheck).toBe(250_01n);
      expect(owed.extraStatePerRemainingCheck).toBe(125_01n);
      expect(owed.supplementalGap).not.toBeNull();

      // Over-withheld (refund projected) -> extra per check is 0n, safe harbor met
      const refund = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 12,
        ytdFederalWithheld: expectedFed,
        ytdStateWithheld: expectedStateLocal,
        currentPerCheckFederal: 100_00n,
        currentPerCheckState: 50_00n,
      });
      expect(refund.federalBalance).toBe(1_200_00n);
      expect(refund.stateBalance).toBe(600_00n);
      expect(refund.combinedBalance).toBe(1_800_00n);
      expect(refund.extraFederalPerRemainingCheck).toBe(0n);
      expect(refund.extraStatePerRemainingCheck).toBe(0n);
      expect(refund.meetsSafeHarbor).toBe(true);
      expect(refund.safeHarborShortfall).toBe(0n);
      expect(refund.supplementalGap).toBeNull();
    });

    it('includes Schedule SE tax in expectedFederalLiability while excluding W-2 FICA', () => {
      const hybrid = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n, selfEmploymentIncome: 40_000_00n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      const fedIncomeOnly = hybrid.federal.totalTax - hybrid.federal.payrollTotalTax;
      expect(hybrid.selfEmploymentTax.totalTax).toBeGreaterThan(0n);

      const checkup = evaluateWithholdingCheckup({
        taxResult: hybrid,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: fedIncomeOnly, // only covered income tax, missed SE tax
        ytdStateWithheld: hybrid.states[0].totalTax,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
      });

      expect(checkup.checksRemaining).toBe(0);
      expect(checkup.expectedFederalLiability).toBe(fedIncomeOnly + hybrid.selfEmploymentTax.totalTax);
      expect(checkup.federalBalance).toBe(-hybrid.selfEmploymentTax.totalTax);
      expect(checkup.extraFederalPerRemainingCheck).toBe(0n);
      expect(checkup.extraStatePerRemainingCheck).toBe(0n);
    });

    it('evaluates IRS Form 2210 safe harbor thresholds ($1,000 de minimis, 90% current year, 100%/110% prior year & MFS $75k)', () => {
      const taxResult = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 150_000_00n },
        federal: usFederal2026,
      });
      const expectedFed = taxResult.federal.totalTax - taxResult.federal.payrollTotalTax;

      // 1. Owed $999.99 (< $1,000 de minimis) -> safe harbor met even if coverage < 90%
      const lowTax = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 30_000_00n },
        federal: usFederal2026,
      });
      const lowExpected = lowTax.federal.totalTax - lowTax.federal.payrollTotalTax;
      const deMinimis = evaluateWithholdingCheckup({
        taxResult: lowTax,
        periodsPerYear: 12,
        checksCompleted: 12,
        ytdFederalWithheld: lowExpected - 999_99n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
      });
      expect(deMinimis.meetsSafeHarbor).toBe(true);
      expect(deMinimis.safeHarborShortfall).toBe(0n);

      // 2. Owed >= $1,000 at 88% coverage -> NOT met, exact shortfall to 90% ceiling
      const withheld88 = (expectedFed * 88n) / 100n;
      const target90 = (expectedFed * 900_000n + RATE_SCALE - 1n) / RATE_SCALE;
      const under90 = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 12,
        ytdFederalWithheld: withheld88,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
      });
      expect(under90.meetsSafeHarbor).toBe(false);
      expect(under90.safeHarborShortfall).toBe(target90 - withheld88);

      // 3. Exactly 90% coverage -> met
      const at90 = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: target90,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
      });
      expect(at90.meetsSafeHarbor).toBe(true);
      expect(at90.safeHarborShortfall).toBe(0n);

      // 4. Prior-year 100% rule (prior AGI < $150k -> $20,000 target < 90% of current)
      const prior100Met = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: 20_000_00n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        priorYearFederalTax: 20_000_00n,
        priorYearAgi: 140_000_00n,
      });
      expect(prior100Met.meetsSafeHarbor).toBe(true);

      // 5. Same prior tax, but prior AGI >= $150k -> 110% rule requires $22,000 -> $2,000 shortfall
      const prior110Short = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: 20_000_00n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        priorYearFederalTax: 20_000_00n,
        priorYearAgi: 150_000_00n,
      });
      expect(prior110Short.meetsSafeHarbor).toBe(false);
      expect(prior110Short.safeHarborShortfall).toBe(2_000_00n);

      // 6. MFS $75k prior-year AGI threshold triggers 110% rule at $80k AGI
      const mfsTax = computeIncomeTax({
        filingStatus: 'marriedFilingSeparately',
        income: { wages: 150_000_00n },
        federal: usFederal2026,
      });
      const mfsPrior110 = evaluateWithholdingCheckup({
        taxResult: mfsTax,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: 20_000_00n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        priorYearFederalTax: 20_000_00n,
        priorYearAgi: 80_000_00n,
      });
      expect(mfsPrior110.meetsSafeHarbor).toBe(false);
      expect(mfsPrior110.safeHarborShortfall).toBe(2_000_00n);

      // 7. Prior-year target higher than current-year 90% keeps lower current-year target; omitted priorYearAgi defaults to 0n (100%)
      const priorHigher = evaluateWithholdingCheckup({
        taxResult,
        periodsPerYear: 24,
        checksCompleted: 24,
        ytdFederalWithheld: target90 - 100_00n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        priorYearFederalTax: 100_000_00n,
      });
      expect(priorHigher.safeHarborShortfall).toBe(100_00n);
    });

    it('handles zero/negative federal liability, clamps checksCompleted, and validates inputs', () => {
      // Negative expected federal liability via refundable credit
      const negTax = computeIncomeTax({
        filingStatus: 'single',
        income: {},
        credits: { federal: [{ amount: 500_00n, refundable: true }] },
        federal: usFederal2026,
      });
      const res = evaluateWithholdingCheckup({
        taxResult: negTax,
        periodsPerYear: 12,
        checksCompleted: 99, // clamped to 12
        ytdFederalWithheld: 0n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
        supplementalIncome: 0n,
      });
      expect(res.checksCompleted).toBe(12);
      expect(res.checksRemaining).toBe(0);
      expect(res.federalCoverageRate).toBe(RATE_SCALE);
      expect(res.meetsSafeHarbor).toBe(true);
      expect(res.supplementalGap).toBeNull();

      // Negative checksCompleted clamps to 0
      const clampLow = evaluateWithholdingCheckup({
        taxResult: negTax,
        periodsPerYear: 12,
        checksCompleted: -5,
        ytdFederalWithheld: 0n,
        ytdStateWithheld: 0n,
        currentPerCheckFederal: 0n,
        currentPerCheckState: 0n,
      });
      expect(clampLow.checksCompleted).toBe(0);
      expect(clampLow.checksRemaining).toBe(12);

      // Validation errors
      expect(() =>
        evaluateWithholdingCheckup({
          taxResult: negTax,
          periodsPerYear: 0,
          checksCompleted: 0,
          ytdFederalWithheld: 0n,
          ytdStateWithheld: 0n,
          currentPerCheckFederal: 0n,
          currentPerCheckState: 0n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        evaluateWithholdingCheckup({
          taxResult: negTax,
          periodsPerYear: 12,
          checksCompleted: 0,
          ytdFederalWithheld: -1n,
          ytdStateWithheld: 0n,
          currentPerCheckFederal: 0n,
          currentPerCheckState: 0n,
        })
      ).toThrow(InvalidTaxInputError);
    });
  });
});
