import { describe, expect, it } from 'vitest';
import { RATE_SCALE } from '@/lib/constants';
import { InvalidTaxInputError } from '@/lib/errors';
import { computePayrollTax } from '@/lib/tax/payroll';
import type { PayrollTaxRule } from '@/lib/tax/taxTypes';

const FICA_RULES: PayrollTaxRule[] = [
  {
    id: 'social-security',
    name: 'Social Security (OASDI)',
    rate: 62_000n, // 6.2%
    wageBaseCap: 176_100_00n,
  },
  {
    id: 'medicare',
    name: 'Medicare (HI)',
    rate: 14_500n, // 1.45%
    additionalRate: 9_000n, // 0.9%
    additionalThreshold: 200_000_00n,
  },
];

describe('tax/payroll', () => {
  it('computes zero payroll tax on zero wages', () => {
    const res = computePayrollTax(0n, FICA_RULES);
    expect(res).toHaveLength(2);
    expect(res[0].totalTax).toBe(0n);
    expect(res[1].totalTax).toBe(0n);
  });

  it('applies Social Security cap and Additional Medicare surtax accurately', () => {
    const res = computePayrollTax(250_000_00n, FICA_RULES);
    // SS: 176,100 * 6.2% = $10,918.20
    expect(res[0].taxableWages).toBe(176_100_00n);
    expect(res[0].baseTax).toBe(10_918_20n);
    expect(res[0].additionalTax).toBe(0n);
    expect(res[0].totalTax).toBe(10_918_20n);

    // Medicare: 250,000 * 1.45% = $3,625.00; Additional: 50,000 * 0.9% = $450.00
    expect(res[1].taxableWages).toBe(250_000_00n);
    expect(res[1].baseTax).toBe(3_625_00n);
    expect(res[1].additionalTax).toBe(450_00n);
    expect(res[1].totalTax).toBe(4_075_00n);
  });

  it('validates negative wages and invalid rule fields', () => {
    expect(() => computePayrollTax(-1n, FICA_RULES)).toThrow(InvalidTaxInputError);
    expect(() =>
      computePayrollTax(100_00n, [{ id: 'bad', name: 'Bad', rate: -1n }])
    ).toThrow(InvalidTaxInputError);
    expect(() =>
      computePayrollTax(100_00n, [{ id: 'bad', name: 'Bad', rate: RATE_SCALE + 1n }])
    ).toThrow(InvalidTaxInputError);
    expect(() =>
      computePayrollTax(100_00n, [{ id: 'bad', name: 'Bad', rate: 10_000n, wageBaseCap: -1n }])
    ).toThrow(InvalidTaxInputError);
    expect(() =>
      computePayrollTax(100_00n, [
        { id: 'bad', name: 'Bad', rate: 10_000n, additionalRate: RATE_SCALE + 1n },
      ])
    ).toThrow(InvalidTaxInputError);
    expect(() =>
      computePayrollTax(100_00n, [
        {
          id: 'bad',
          name: 'Bad',
          rate: 10_000n,
          additionalRate: 9_000n,
          additionalThreshold: -1n,
        },
      ])
    ).toThrow(InvalidTaxInputError);
  });
});
