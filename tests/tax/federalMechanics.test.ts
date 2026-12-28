import { describe, expect, it } from 'vitest';
import { InvalidTaxInputError } from '@/lib/errors';
import {
  computeAmt,
  computeCapitalGainLossNetting,
  computeQbiDeduction,
  computeSelfEmploymentTax,
  computeTaxableSocialSecurity,
} from '@/lib/tax/federalMechanics';
import type { TaxBracket } from '@/lib/tax/taxTypes';

const LTCG_BRACKETS: TaxBracket[] = [
  { floor: 0n, rate: 0n },
  { floor: 49_450_00n, rate: 150_000n },
  { floor: 545_500_00n, rate: 200_000n },
];

describe('tax/federalMechanics', () => {
  describe('computeSelfEmploymentTax (Schedule SE)', () => {
    it('returns zero SE tax below the $400 statutory threshold', () => {
      const zero = computeSelfEmploymentTax(0n, 0n, 184_500_00n, 200_000_00n);
      expect(zero.totalTax).toBe(0n);

      // $400 profit * 92.35% = $369.40 < $400 threshold -> $0 SE tax
      const under = computeSelfEmploymentTax(400_00n, 0n, 184_500_00n, 200_000_00n);
      expect(under.netEarningsFromSE).toBe(369_40n);
      expect(under.totalTax).toBe(0n);
    });

    it('computes pure 1099 SE tax, OASDI cap, Additional Medicare, and 50% AGI deduction (excluding 0.9% Addl Medicare)', () => {
      // $250,000 net SE profit, $0 W-2 wages, 2026 SS cap $184,500, Addl Med threshold $200,000
      // Net earnings = 250,000 * 0.9235 = $230,875.00
      // OASDI = 184,500 * 12.4% = $22,878.00
      // Medicare = 230,875 * 2.9% = $6,695.38
      // Additional Medicare = (230,875 - 200,000) * 0.9% = $277.88
      // Deductible half = (22,878.00 + 6,695.38) / 2 = $14,786.69 (excludes $277.88)
      const res = computeSelfEmploymentTax(250_000_00n, 0n, 184_500_00n, 200_000_00n);
      expect(res.netEarningsFromSE).toBe(230_875_00n);
      expect(res.oasdiTax).toBe(22_878_00n);
      expect(res.medicareTax).toBe(6_695_38n);
      expect(res.additionalMedicareTax).toBe(277_88n);
      expect(res.totalTax).toBe(29_851_26n);
      expect(res.deductibleHalf).toBe(14_786_69n);
    });

    it('coordinates OASDI cap and Additional Medicare threshold with W-2 wages', () => {
      // W-2 wages = $210,000 (already exceeds $184,500 SS cap AND $200,000 Addl Med threshold)
      // Side 1099 = $10,000 -> net SE = $9,235 -> $0 OASDI, 2.9% Medicare + 0.9% Addl Med on full $9,235
      const res = computeSelfEmploymentTax(10_000_00n, 210_000_00n, 184_500_00n, 200_000_00n);
      expect(res.oasdiTax).toBe(0n);
      expect(res.medicareTax).toBe(267_82n);
      expect(res.additionalMedicareTax).toBe(83_12n);
    });

    it('validates negative inputs', () => {
      expect(() => computeSelfEmploymentTax(-1n, 0n, 184_500_00n, 200_000_00n)).toThrow(
        InvalidTaxInputError
      );
      expect(() => computeSelfEmploymentTax(100_00n, -1n, 184_500_00n, 200_000_00n)).toThrow(
        InvalidTaxInputError
      );
      expect(() => computeSelfEmploymentTax(100_00n, 0n, -1n, 200_000_00n)).toThrow(
        InvalidTaxInputError
      );
    });
  });

  describe('computeTaxableSocialSecurity (IRS Pub 915)', () => {
    it('computes 0%, 50%, and 85% taxable tiers accurately across filing statuses', () => {
      // Zero benefits
      expect(computeTaxableSocialSecurity(0n, 50_000_00n, 0n, 'single').taxableBenefits).toBe(0n);
      expect(computeTaxableSocialSecurity(0n, -100_00n, 0n, 'single').provisionalIncome).toBe(0n);

      // Single: $20,000 SS + $10,000 other -> provisional = $20,000 <= $25,000 -> 0% taxable
      const tier0 = computeTaxableSocialSecurity(20_000_00n, 10_000_00n, 0n, 'single');
      expect(tier0.provisionalIncome).toBe(20_000_00n);
      expect(tier0.taxableBenefits).toBe(0n);

      // Single: $20,000 SS + $18,000 other + $2,000 muni interest -> provisional = $30,000 (in $25k..$34k)
      // 50% of ($30,000 - $25,000) = $2,500
      const tier50 = computeTaxableSocialSecurity(20_000_00n, 18_000_00n, 2_000_00n, 'single');
      expect(tier50.provisionalIncome).toBe(30_000_00n);
      expect(tier50.taxableBenefits).toBe(2_500_00n);

      // Single: small $2,000 SS + $29,000 other -> provisional = $30,000 -> capped at 50% of SS = $1,000
      const tier50Capped = computeTaxableSocialSecurity(2_000_00n, 29_000_00n, 0n, 'single');
      expect(tier50Capped.taxableBenefits).toBe(1_000_00n);

      // MFJ: $40,000 SS + $100,000 other -> provisional = $120,000 -> hits 85% cap ($34,000)
      const tier85Cap = computeTaxableSocialSecurity(40_000_00n, 100_000_00n, 0n, 'marriedFilingJointly');
      expect(tier85Cap.taxableBenefits).toBe(34_000_00n);
      expect(tier85Cap.taxableRatio).toBe(850_000n);

      // Single: $20,000 SS + $30,000 other -> provisional = $40,000 (> $34k)
      // tier1 = min(10k, 4.5k) = 4,500; tier2 = 85% of (40k - 34k) = 5,100 -> total = $9,600 (< $17k max)
      const tier85Mid = computeTaxableSocialSecurity(20_000_00n, 30_000_00n, 0n, 'single');
      expect(tier85Mid.taxableBenefits).toBe(9_600_00n);

      // Single: small $4,000 SS + $35,000 other -> provisional = $37,000 -> tier1 = min(2k, 4.5k) = 2k,
      // tier2 = 85% * 3k = 2,550 -> 4,550 capped at 85% * 4k = 3,400
      const tier85SmallSs = computeTaxableSocialSecurity(4_000_00n, 35_000_00n, 0n, 'single');
      expect(tier85SmallSs.taxableBenefits).toBe(3_400_00n);

      // MFS: base1=0, base2=0 -> 85% immediately
      const mfs = computeTaxableSocialSecurity(20_000_00n, 20_000_00n, 0n, 'marriedFilingSeparately');
      expect(mfs.taxableBenefits).toBe(17_000_00n);
    });

    it('rejects negative benefits or tax-exempt income', () => {
      expect(() => computeTaxableSocialSecurity(-1n, 0n, 0n, 'single')).toThrow(InvalidTaxInputError);
      expect(() => computeTaxableSocialSecurity(0n, 0n, -1n, 'single')).toThrow(InvalidTaxInputError);
    });
  });

  describe('computeCapitalGainLossNetting (Schedule D)', () => {
    it('nets ST/LT gains and losses, cross-nets opposite signs, and computes ordinary deduction & carryforwards', () => {
      // ST gain $5k, LT loss $8k -> cross-net leaves $3k LT loss -> $3k ordinary deduction, $0 carryforward
      const cross1 = computeCapitalGainLossNetting(
        { shortTermCapitalGains: 5_000_00n, longTermCapitalLosses: 8_000_00n },
        'single'
      );
      expect(cross1).toEqual({
        netShortTermGain: 0n,
        netLongTermGain: 0n,
        ordinaryLossDeduction: 3_000_00n,
        shortTermLossCarryforward: 0n,
        longTermLossCarryforward: 0n,
        totalLossCarryforward: 0n,
      });

      // ST gain $10k, LT loss $4k -> cross-net leaves $6k ST gain
      const cross2 = computeCapitalGainLossNetting(
        { shortTermCapitalGains: 10_000_00n, longTermCapitalLosses: 4_000_00n },
        'single'
      );
      expect(cross2.netShortTermGain).toBe(6_000_00n);
      expect(cross2.ordinaryLossDeduction).toBe(0n);

      // LT gain $10k, ST loss $4k -> cross-net leaves $6k LT gain
      const cross3 = computeCapitalGainLossNetting(
        { longTermCapitalGains: 10_000_00n, shortTermCapitalLosses: 4_000_00n },
        'single'
      );
      expect(cross3.netLongTermGain).toBe(6_000_00n);

      // LT gain $4k, ST loss $10k -> cross-net leaves $6k ST loss -> $3k ordinary ded + $3k ST carryforward
      const cross4 = computeCapitalGainLossNetting(
        { longTermCapitalGains: 4_000_00n, shortTermCapitalLosses: 10_000_00n },
        'single'
      );
      expect(cross4.ordinaryLossDeduction).toBe(3_000_00n);
      expect(cross4.shortTermLossCarryforward).toBe(3_000_00n);

      // Both ST loss ($2k) and LT loss ($5k) under Single: consumes $2k ST + $1k LT -> $0 ST, $4k LT carryforward
      const mixedLoss = computeCapitalGainLossNetting(
        { shortTermCapitalLosses: 2_000_00n, longTermCapitalLosses: 5_000_00n },
        'single'
      );
      expect(mixedLoss.ordinaryLossDeduction).toBe(3_000_00n);
      expect(mixedLoss.shortTermLossCarryforward).toBe(0n);
      expect(mixedLoss.longTermLossCarryforward).toBe(4_000_00n);
      expect(mixedLoss.totalLossCarryforward).toBe(4_000_00n);

      // MFS caps ordinary loss deduction at $1,500
      const mfsLoss = computeCapitalGainLossNetting(
        { longTermCapitalLosses: 5_000_00n },
        'marriedFilingSeparately'
      );
      expect(mfsLoss.ordinaryLossDeduction).toBe(1_500_00n);
      expect(mfsLoss.longTermLossCarryforward).toBe(3_500_00n);

      // Net loss smaller than $3,000 cap is fully deducted with $0 carryforward
      const smallLoss = computeCapitalGainLossNetting(
        { shortTermCapitalLosses: 1_200_00n },
        'single'
      );
      expect(smallLoss.ordinaryLossDeduction).toBe(1_200_00n);
      expect(smallLoss.totalLossCarryforward).toBe(0n);
    });

    it('rejects negative gain or loss buckets', () => {
      expect(() =>
        computeCapitalGainLossNetting({ shortTermCapitalLosses: -1n }, 'single')
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('computeQbiDeduction (Section 199A)', () => {
    it('computes 20% QBI, taxable-income cap, SSTB phase-out, and W-2 wage limit phase-in', () => {
      // Below threshold: 20% of $100k = $20k (taxable $120k, cap = $24k) -> $20k
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 120_000_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
        })
      ).toBe(20_000_00n);

      // Capped by 20% of (taxableIncome - netCapitalGains)
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 90_000_00n,
          netCapitalGains: 30_000_00n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
        })
      ).toBe(12_000_00n); // 20% of 60k

      // Zero QBI or zero ordinary taxable cap
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 0n,
          taxableIncomeBeforeQbi: 100_000_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
        })
      ).toBe(0n);
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 50_000_00n,
          taxableIncomeBeforeQbi: 50_000_00n,
          netCapitalGains: 60_000_00n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
        })
      ).toBe(0n);

      // SSTB halfway through $75k phase-out range -> 50% of $20k = $10k
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 239_250_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
          options: { isSstb: true },
        })
      ).toBe(10_000_00n);

      // Non-SSTB with W-2 wage limit ($10k) halfway through phase-out: $10k + 50% * ($20k - $10k) = $15k
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 239_250_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
          options: { w2WagesLimit: 10_000_00n },
        })
      ).toBe(15_000_00n);

      // Non-SSTB with W-2 wage limit higher than baseQbi -> no reduction
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 300_000_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
          options: { w2WagesLimit: 50_000_00n },
        })
      ).toBe(20_000_00n);

      // Non-SSTB above threshold with no w2WagesLimit specified -> keeps full baseQbi
      expect(
        computeQbiDeduction({
          qualifiedBusinessIncome: 100_000_00n,
          taxableIncomeBeforeQbi: 300_000_00n,
          netCapitalGains: 0n,
          threshold: 201_750_00n,
          phaseOutRange: 75_000_00n,
        })
      ).toBe(20_000_00n);
    });

    it('validates QBI inputs', () => {
      expect(() =>
        computeQbiDeduction({
          qualifiedBusinessIncome: -1n,
          taxableIncomeBeforeQbi: 100_000_00n,
          netCapitalGains: 0n,
          threshold: 200_000_00n,
          phaseOutRange: 50_000_00n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computeQbiDeduction({
          qualifiedBusinessIncome: 10_000_00n,
          taxableIncomeBeforeQbi: 100_000_00n,
          netCapitalGains: 0n,
          threshold: 200_000_00n,
          phaseOutRange: 0n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        computeQbiDeduction({
          qualifiedBusinessIncome: 10_000_00n,
          taxableIncomeBeforeQbi: 100_000_00n,
          netCapitalGains: 0n,
          threshold: 200_000_00n,
          phaseOutRange: 50_000_00n,
          options: { w2WagesLimit: -1n },
        })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('computeAmt (Form 6251)', () => {
    it('computes AMT exemption phase-out, 26%/28% tiers, and Part III LTCG preservation', () => {
      // Below exemption -> $0 AMT
      const low = computeAmt({
        regularTaxableIncome: 50_000_00n,
        regularIncomeTax: 6_000_00n,
        netLtcg: 0n,
        ltcgBrackets: LTCG_BRACKETS,
        amtPreferenceItems: 0n,
        exemption: 90_100_00n,
        phaseOutStart: 500_000_00n,
        phaseOutRate: 500_000n,
        rate28Breakpoint: 244_500_00n,
      });
      expect(low.amtOwed).toBe(0n);

      // Negative regularTaxableIncome clamped to 0n AMTI
      const negAm = computeAmt({
        regularTaxableIncome: -10_000_00n,
        regularIncomeTax: 0n,
        netLtcg: 0n,
        ltcgBrackets: [],
        amtPreferenceItems: 0n,
        exemption: 90_100_00n,
        phaseOutStart: 500_000_00n,
        phaseOutRate: 500_000n,
        rate28Breakpoint: 244_500_00n,
      });
      expect(negAm.amti).toBe(0n);

      // ISO exercise adding $300k preference on $150k regular taxable ($50k LTCG)
      // AMTI = $450,000 (< $500k phaseout) -> excess = $359,900 -> ordExcess = $309,900, ltcgExcess = $50,000
      // ord AMT = 244,500 * 26% ($63,570) + 65,400 * 28% ($18,312) = $81,882
      // ltcg AMT = 50,000 * 15% = $7,500 -> TMT = $89,382
      // Regular tax = $25,000 -> AMT owed = $64,382
      const iso = computeAmt({
        regularTaxableIncome: 150_000_00n,
        regularIncomeTax: 25_000_00n,
        netLtcg: 50_000_00n,
        ltcgBrackets: LTCG_BRACKETS,
        amtPreferenceItems: 300_000_00n,
        exemption: 90_100_00n,
        phaseOutStart: 500_000_00n,
        phaseOutRate: 500_000n,
        rate28Breakpoint: 244_500_00n,
      });
      expect(iso.tentativeMinimumTax).toBe(89_382_00n);
      expect(iso.amtOwed).toBe(64_382_00n);

      // Full exemption phase-out under 2026 OBBBA 50% rate (AMTI $700k > $680,200 -> exemption = 0n)
      const phased = computeAmt({
        regularTaxableIncome: 500_000_00n,
        regularIncomeTax: 140_000_00n,
        netLtcg: 800_000_00n, // larger than amtTaxableExcess -> amtOrdinaryExcess = 0n
        ltcgBrackets: LTCG_BRACKETS,
        amtPreferenceItems: 200_000_00n,
        exemption: 90_100_00n,
        phaseOutStart: 500_000_00n,
        phaseOutRate: 500_000n,
        rate28Breakpoint: 244_500_00n,
      });
      expect(phased.allowableExemption).toBe(0n);
      expect(phased.amtOwed).toBe(0n); // LTCG tax < $140k regular tax
    });

    it('validates AMT parameters', () => {
      expect(() =>
        computeAmt({
          regularTaxableIncome: 100_000_00n,
          regularIncomeTax: 10_000_00n,
          netLtcg: 0n,
          ltcgBrackets: [],
          amtPreferenceItems: -1n,
          exemption: 90_100_00n,
          phaseOutStart: 500_000_00n,
          phaseOutRate: 500_000n,
          rate28Breakpoint: 244_500_00n,
        })
      ).toThrow(InvalidTaxInputError);
    });
  });
});
