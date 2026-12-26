import { describe, expect, it } from 'vitest';
import { InvalidTaxInputError } from '@/lib/errors';
import { applyPhaseOut, validatePhaseOut } from '@/lib/tax/phaseOut';
import type { PhaseOutRule } from '@/lib/tax/taxTypes';

describe('tax/phaseOut', () => {
  describe('validatePhaseOut', () => {
    it('rejects negative start, invalid linear end, non-positive stepSize, negative reductionPerStep', () => {
      expect(() =>
        validatePhaseOut({ mode: 'cliff', threshold: -1n })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        validatePhaseOut({ mode: 'linear', start: -1n, end: 100_00n })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        validatePhaseOut({ mode: 'linear', start: 100_00n, end: 100_00n })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        validatePhaseOut({
          mode: 'step',
          start: 100_00n,
          stepSize: 0n,
          reductionPerStep: 50_00n,
        })
      ).toThrow(InvalidTaxInputError);

      expect(() =>
        validatePhaseOut({
          mode: 'step',
          start: 100_00n,
          stepSize: 1_000_00n,
          reductionPerStep: -1n,
        })
      ).toThrow(InvalidTaxInputError);
    });
  });

  describe('applyPhaseOut', () => {
    it('rejects negative base amounts and returns 0n or unchanged when no rule', () => {
      expect(() => applyPhaseOut(-1n, 50_000_00n)).toThrow(InvalidTaxInputError);
      expect(applyPhaseOut(0n, 50_000_00n, { mode: 'linear', start: 0n, end: 10_00n })).toBe(0n);
      expect(applyPhaseOut(2_000_00n, 500_000_00n)).toBe(2_000_00n);
    });

    it('applies linear phase-outs across start, midpoint, and end bounds', () => {
      const rule: PhaseOutRule = {
        mode: 'linear',
        start: 100_000_00n,
        end: 200_000_00n,
      };
      expect(applyPhaseOut(1_000_00n, 90_000_00n, rule)).toBe(1_000_00n);
      expect(applyPhaseOut(1_000_00n, 100_000_00n, rule)).toBe(1_000_00n);
      expect(applyPhaseOut(1_000_00n, 150_000_00n, rule)).toBe(500_00n);
      expect(applyPhaseOut(1_000_00n, 200_000_00n, rule)).toBe(0n);
      expect(applyPhaseOut(1_000_00n, 250_000_00n, rule)).toBe(0n);
      // Rounding clamp: reduction rounds up to full amount before basisIncome reaches end
      expect(applyPhaseOut(1n, 1n, { mode: 'linear', start: 0n, end: 2n })).toBe(0n);
    });

    it('applies IRS-style step phase-outs with ceiling division and 0n floor', () => {
      // Child Tax Credit style: $50 per $1,000 or fraction thereof over $200,000
      const rule: PhaseOutRule = {
        mode: 'step',
        start: 200_000_00n,
        stepSize: 1_000_00n,
        reductionPerStep: 50_00n,
      };
      expect(applyPhaseOut(2_000_00n, 200_000_00n, rule)).toBe(2_000_00n);
      // $1 over triggers 1 full step (-$50)
      expect(applyPhaseOut(2_000_00n, 200_000_01n, rule)).toBe(1_950_00n);
      // Exactly $1,000 over is still 1 step (-$50)
      expect(applyPhaseOut(2_000_00n, 201_000_00n, rule)).toBe(1_950_00n);
      // $1,000.01 over is 2 steps (-$100)
      expect(applyPhaseOut(2_000_00n, 201_000_01n, rule)).toBe(1_900_00n);
      // Fully phased out
      expect(applyPhaseOut(2_000_00n, 250_000_00n, rule)).toBe(0n);
    });

    it('applies binary cliff phase-outs at and above threshold', () => {
      const cliff: PhaseOutRule = { mode: 'cliff', threshold: 250_000_00n };
      expect(applyPhaseOut(2_925_00n, 250_000_00n, cliff)).toBe(2_925_00n);
      expect(applyPhaseOut(2_925_00n, 250_000_01n, cliff)).toBe(0n);
    });
  });
});
