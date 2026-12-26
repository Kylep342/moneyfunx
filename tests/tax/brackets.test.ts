import { describe, expect, it } from 'vitest';
import { RATE_SCALE } from '@/lib/constants';
import {
  InvalidTaxBracketsError,
  InvalidTaxInputError,
  UnsolvableGrossUpError,
} from '@/lib/errors';
import {
  computeBracketTax,
  computeMarginalTax,
  computeStackedBracketTax,
  grossUpForNet,
  solveGrossForNet,
  validateBrackets,
} from '@/lib/tax/brackets';
import type { TaxBracket } from '@/lib/tax/taxTypes';

const SAMPLE_BRACKETS: TaxBracket[] = [
  { floor: 0n, rate: 100_000n }, // 10%
  { floor: 10_000_00n, rate: 200_000n }, // 20%
  { floor: 50_000_00n, rate: 300_000n }, // 30%
];

const LTCG_BRACKETS: TaxBracket[] = [
  { floor: 0n, rate: 0n }, // 0%
  { floor: 40_000_00n, rate: 150_000n }, // 15%
  { floor: 500_000_00n, rate: 200_000n }, // 20%
];

describe('tax/brackets', () => {
  describe('validateBrackets', () => {
    it('accepts valid contiguous ascending brackets', () => {
      expect(() => validateBrackets(SAMPLE_BRACKETS)).not.toThrow();
      expect(() => validateBrackets([{ floor: 0n, rate: 0n }])).not.toThrow();
      expect(() => validateBrackets([{ floor: 0n, rate: RATE_SCALE }])).not.toThrow();
    });

    it('throws InvalidTaxBracketsError on empty brackets', () => {
      expect(() => validateBrackets([])).toThrow(InvalidTaxBracketsError);
    });

    it('throws InvalidTaxBracketsError when first floor is not 0n', () => {
      expect(() => validateBrackets([{ floor: 1_00n, rate: 100_000n }])).toThrow(
        InvalidTaxBracketsError
      );
    });

    it('throws InvalidTaxBracketsError on non-strictly-increasing floors', () => {
      expect(() =>
        validateBrackets([
          { floor: 0n, rate: 100_000n },
          { floor: 0n, rate: 200_000n },
        ])
      ).toThrow(InvalidTaxBracketsError);

      expect(() =>
        validateBrackets([
          { floor: 0n, rate: 100_000n },
          { floor: 20_000_00n, rate: 200_000n },
          { floor: 10_000_00n, rate: 300_000n },
        ])
      ).toThrow(InvalidTaxBracketsError);
    });

    it('throws InvalidTaxBracketsError on out-of-range rates', () => {
      expect(() => validateBrackets([{ floor: 0n, rate: -1n }])).toThrow(
        InvalidTaxBracketsError
      );
      expect(() => validateBrackets([{ floor: 0n, rate: RATE_SCALE + 1n }])).toThrow(
        InvalidTaxBracketsError
      );
    });
  });

  describe('computeBracketTax', () => {
    it('handles zero and negative taxable income cleanly', () => {
      for (const income of [0n, -5_000_00n]) {
        const res = computeBracketTax(income, SAMPLE_BRACKETS);
        expect(res.taxableIncome).toBe(0n);
        expect(res.totalTax).toBe(0n);
        expect(res.netIncome).toBe(0n);
        expect(res.effectiveRate).toBe(0n);
        expect(res.marginalRate).toBe(100_000n);
        expect(res.slices).toHaveLength(3);
        expect(res.slices.every((s) => s.taxableInBracket === 0n && s.taxInBracket === 0n)).toBe(
          true
        );
      }
    });

    it('computes exact progressive tax across multiple brackets and preserves sum invariant', () => {
      // $60,000 taxable:
      // $10,000 @ 10% = $1,000
      // $40,000 @ 20% = $8,000
      // $10,000 @ 30% = $3,000
      // Total = $12,000 (20% effective, 30% marginal)
      const res = computeBracketTax(60_000_00n, SAMPLE_BRACKETS);
      expect(res.totalTax).toBe(12_000_00n);
      expect(res.netIncome).toBe(48_000_00n);
      expect(res.effectiveRate).toBe(200_000n);
      expect(res.marginalRate).toBe(300_000n);
      expect(res.slices[0]).toEqual({
        floor: 0n,
        ceiling: 10_000_00n,
        rate: 100_000n,
        taxableInBracket: 10_000_00n,
        taxInBracket: 1_000_00n,
      });
      expect(res.slices[2].ceiling).toBeNull();
      const sliceSum = res.slices.reduce((sum, s) => sum + s.taxInBracket, 0n);
      expect(sliceSum).toBe(res.totalTax);
    });

    it('reports next-bracket marginal rate when landing exactly on a bracket boundary', () => {
      const atBoundary = computeBracketTax(10_000_00n, SAMPLE_BRACKETS);
      expect(atBoundary.totalTax).toBe(1_000_00n);
      expect(atBoundary.marginalRate).toBe(200_000n);

      const belowBoundary = computeBracketTax(9_999_99n, SAMPLE_BRACKETS);
      expect(belowBoundary.marginalRate).toBe(100_000n);
    });
  });

  describe('computeStackedBracketTax', () => {
    it('matches computeBracketTax when baseIncome is 0n or negative', () => {
      const stackedZero = computeStackedBracketTax(0n, 75_000_00n, LTCG_BRACKETS);
      const direct = computeBracketTax(75_000_00n, LTCG_BRACKETS);
      expect(stackedZero).toEqual(direct);

      const stackedNeg = computeStackedBracketTax(-10_000_00n, 75_000_00n, LTCG_BRACKETS);
      expect(stackedNeg).toEqual(direct);
    });

    it('handles zero or negative stackedIncome', () => {
      const res = computeStackedBracketTax(30_000_00n, 0n, LTCG_BRACKETS);
      expect(res.taxableIncome).toBe(0n);
      expect(res.totalTax).toBe(0n);
      expect(res.effectiveRate).toBe(0n);
      expect(res.marginalRate).toBe(0n);

      const resNeg = computeStackedBracketTax(45_000_00n, -500_00n, LTCG_BRACKETS);
      expect(resNeg.totalTax).toBe(0n);
      expect(resNeg.marginalRate).toBe(150_000n);
    });

    it('stacks capital gains across 0%, 15%, and 20% brackets accurately', () => {
      // Base ordinary taxable = $30,000; LTCG = $500,000 -> total top = $530,000
      // [$30k, $40k) = $10,000 @ 0% = $0
      // [$40k, $500k) = $460,000 @ 15% = $69,000
      // [$500k, $530k) = $30,000 @ 20% = $6,000
      // Total LTCG tax = $75,000
      const res = computeStackedBracketTax(30_000_00n, 500_000_00n, LTCG_BRACKETS);
      expect(res.totalTax).toBe(75_000_00n);
      expect(res.netIncome).toBe(425_000_00n);
      expect(res.effectiveRate).toBe(150_000n);
      expect(res.marginalRate).toBe(200_000n);
    });
  });

  describe('computeMarginalTax', () => {
    it('returns 0n for zero delta', () => {
      expect(computeMarginalTax(25_000_00n, 0n, SAMPLE_BRACKETS)).toEqual({
        taxDelta: 0n,
        effectiveMarginalRate: 0n,
      });
    });

    it('computes positive addition spanning two brackets', () => {
      // Base $8,000 + $4,000 -> $2,000 @ 10% ($200) + $2,000 @ 20% ($400) = $600 (15% effective marginal)
      const res = computeMarginalTax(8_000_00n, 4_000_00n, SAMPLE_BRACKETS);
      expect(res.taxDelta).toBe(600_00n);
      expect(res.effectiveMarginalRate).toBe(150_000n);
    });

    it('computes negative delta (Traditional 401k deduction tax savings)', () => {
      // Base $55,000 - $10,000 -> $5,000 @ 30% ($1,500) + $5,000 @ 20% ($1,000) = -$2,500 (25% saved)
      const res = computeMarginalTax(55_000_00n, -10_000_00n, SAMPLE_BRACKETS);
      expect(res.taxDelta).toBe(-2_500_00n);
      expect(res.effectiveMarginalRate).toBe(250_000n);
    });
  });

  describe('grossUpForNet', () => {
    it('throws on negative targetNet or deduction', () => {
      expect(() => grossUpForNet(-1n, SAMPLE_BRACKETS)).toThrow(InvalidTaxInputError);
      expect(() => grossUpForNet(100_00n, SAMPLE_BRACKETS, -1n)).toThrow(InvalidTaxInputError);
    });

    it('handles zero targetNet and targetNet within deduction', () => {
      expect(grossUpForNet(0n, SAMPLE_BRACKETS, 15_000_00n).grossIncome).toBe(0n);
      const underDed = grossUpForNet(12_000_00n, SAMPLE_BRACKETS, 15_000_00n);
      expect(underDed.grossIncome).toBe(12_000_00n);
      expect(underDed.tax.totalTax).toBe(0n);
    });

    it('throws UnsolvableGrossUpError when a 100% bracket blocks reaching targetNet', () => {
      const confiscatory: TaxBracket[] = [
        { floor: 0n, rate: 100_000n },
        { floor: 10_000_00n, rate: RATE_SCALE },
      ];
      // Max net is $9,000; asking for $9,000.01 is unsolvable
      expect(() => grossUpForNet(9_000_01n, confiscatory)).toThrow(UnsolvableGrossUpError);
      // Exactly $9,000 is solvable
      expect(grossUpForNet(9_000_00n, confiscatory).grossIncome).toBe(10_000_00n);
    });

    it('satisfies exact minimum-cent round-trip invariant across brackets and rounding edges', () => {
      const quirkyBrackets: TaxBracket[] = [
        { floor: 0n, rate: 100_000n },
        { floor: 11_925_00n, rate: 120_000n },
        { floor: 48_475_00n, rate: 220_000n },
        { floor: 103_350_00n, rate: 243_333n }, // repeating-like rate to test rounding adjustments
        { floor: 197_300_00n, rate: 370_000n },
      ];
      const deduction = 16_100_00n;
      const targets = [
        1n,
        16_100_00n,
        16_100_01n,
        26_832_50n,
        59_000_03n,
        112_345_67n,
        250_000_00n,
        999_999_99n,
      ];

      // Downward 1-cent refinement: at 40% rate, targetNet=1n initially estimates gross=2n,
      // but gross=1n has 0.4c tax -> rounds to 0n -> net=1n, refining down to exact minimum 1n
      const downwardRefined = grossUpForNet(1n, [{ floor: 0n, rate: 400_000n }]);
      expect(downwardRefined.grossIncome).toBe(1n);
      expect(downwardRefined.tax.totalTax).toBe(0n);

      for (const targetNet of targets) {
        const res = grossUpForNet(targetNet, quirkyBrackets, deduction);
        const gross = res.grossIncome;
        const netAtGross = gross - res.tax.totalTax;
        expect(netAtGross).toBeGreaterThanOrEqual(targetNet);

        if (gross > 0n) {
          const prevGross = gross - 1n;
          const prevTaxable = prevGross > deduction ? prevGross - deduction : 0n;
          const netAtPrev = prevGross - computeBracketTax(prevTaxable, quirkyBrackets).totalTax;
          expect(netAtPrev).toBeLessThan(targetNet);
        }
      }
    });
  });

  describe('solveGrossForNet', () => {
    it('throws on negative targetNet', () => {
      expect(() => solveGrossForNet(-1n, () => 0n)).toThrow(InvalidTaxInputError);
    });

    it('handles zero targetNet and refundable credits covering targetNet at gross=0n', () => {
      const zero = solveGrossForNet(0n, () => 0n);
      expect(zero).toEqual({ grossIncome: 0n, totalTax: 0n, netIncome: 0n });

      const refundable = solveGrossForNet(500_00n, () => -1_000_00n);
      expect(refundable).toEqual({
        grossIncome: 0n,
        totalTax: -1_000_00n,
        netIncome: 1_000_00n,
      });
    });

    it('matches closed-form grossUpForNet to the exact cent', () => {
      const deduction = 16_100_00n;
      const closed = grossUpForNet(85_432_11n, SAMPLE_BRACKETS, deduction);
      const solved = solveGrossForNet(85_432_11n, (gross) => {
        const taxable = gross > deduction ? gross - deduction : 0n;
        return computeBracketTax(taxable, SAMPLE_BRACKETS).totalTax;
      });
      expect(solved.grossIncome).toBe(closed.grossIncome);
      expect(solved.totalTax).toBe(closed.tax.totalTax);
      expect(solved.netIncome).toBeGreaterThanOrEqual(85_432_11n);
    });

    it('throws UnsolvableGrossUpError when tax function prevents reaching targetNet', () => {
      expect(() => solveGrossForNet(10_000_00n, (g) => g)).toThrow(UnsolvableGrossUpError);
    });
  });
});
