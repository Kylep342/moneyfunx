import { describe, expect, it } from 'vitest';
import {
  indexBrackets,
  indexJurisdictionRule,
  indexTaxPlugin,
  indexTaxSchedule,
} from '@/lib/tax/indexing';
import type {
  JurisdictionTaxRule,
  TaxBracket,
  TaxJurisdictionPlugin,
  TaxSchedule,
} from '@/lib/tax/taxTypes';

const BASE_BRACKETS: TaxBracket[] = [
  { floor: 0n, rate: 100_000n },
  { floor: 10_000_00n, rate: 220_000n },
  { floor: 50_000_00n, rate: 320_000n },
];

describe('tax/indexing', () => {
  it('indexes bracket floors forward with IRS-style stepIncrement floor rounding while keeping floor 0n and rates unchanged', () => {
    // 3% annual inflation, annual cadence, period 13 (start of year 2 -> 1 completed year = 1.03x)
    const exact = indexBrackets(BASE_BRACKETS, 30_000n, 13, 12);
    expect(exact).toEqual([
      { floor: 0n, rate: 100_000n },
      { floor: 10_300_00n, rate: 220_000n },
      { floor: 51_500_00n, rate: 320_000n },
    ]);

    // 3.3% inflation with $50 stepIncrement floor rounding: 10,000 * 1.033 = 10,330 -> floors to 10,300
    const stepped = indexBrackets(BASE_BRACKETS, 33_000n, 13, 12, {
      stepIncrement: 50_00n,
    });
    expect(stepped[1].floor).toBe(10_300_00n);
    expect(stepped[2].floor).toBe(51_650_00n);
  });

  it('indexes TaxSchedule with and without standardDeduction', () => {
    const withDed: TaxSchedule = {
      name: 'Test',
      brackets: BASE_BRACKETS,
      standardDeduction: 15_000_00n,
    };
    const indexed = indexTaxSchedule(withDed, 100_000n, 13, 12); // 10% -> 1.1x
    expect(indexed.standardDeduction).toBe(16_500_00n);
    expect(indexed.brackets[1].floor).toBe(11_000_00n);

    const noDed: TaxSchedule = { brackets: BASE_BRACKETS };
    const indexedNoDed = indexTaxSchedule(noDed, 100_000n, 13, 12);
    expect(indexedNoDed.standardDeduction).toBeUndefined();
  });

  it('indexes every dollar threshold on JurisdictionTaxRule (deductions, exemptions, FTD, LTCG, payroll, credits, phase-outs)', () => {
    const rule: JurisdictionTaxRule = {
      id: 'us-test',
      name: 'Test State',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: BASE_BRACKETS,
      standardDeduction: 10_000_00n,
      standardDeductionPhaseOut: { mode: 'linear', start: 100_000_00n, end: 150_000_00n },
      exemption: {
        kind: 'credit',
        filerExemption: 200_00n,
        perDependent: 500_00n,
        phaseOut: { mode: 'step', start: 200_000_00n, stepSize: 1_000_00n, reductionPerStep: 50_00n },
      },
      federalTaxDeduction: {
        cap: 5_000_00n,
        phaseOut: { mode: 'linear', start: 100_000_00n, end: 100_001_00n },
      },
      ltcgMode: 'separate',
      ltcgBrackets: [
        { floor: 0n, rate: 0n },
        { floor: 50_000_00n, rate: 150_000n },
      ],
      payrollRules: [
        { id: 'ss', name: 'SS', rate: 62_000n, wageBaseCap: 100_000_00n },
        { id: 'med', name: 'Med', rate: 14_500n, additionalRate: 9_000n, additionalThreshold: 200_000_00n },
      ],
      defaultCredits: [
        {
          id: 'c1',
          amount: 1_000_00n,
          phaseOut: { mode: 'linear', start: 50_000_00n, end: 60_000_00n },
        },
        { id: 'c2', amount: 0n },
      ],
    };

    // 10% inflation, 1 year -> 1.1x
    const indexed = indexJurisdictionRule(rule, 100_000n, 13, 12);
    expect(indexed.standardDeduction).toBe(11_000_00n);
    expect(indexed.standardDeductionPhaseOut).toEqual({
      mode: 'linear',
      start: 110_000_00n,
      end: 165_000_00n,
    });
    expect(indexed.exemption).toEqual({
      kind: 'credit',
      filerExemption: 220_00n,
      perDependent: 550_00n,
      phaseOut: { mode: 'step', start: 220_000_00n, stepSize: 1_000_00n, reductionPerStep: 50_00n },
    });
    expect(indexed.federalTaxDeduction?.cap).toBe(5_500_00n);
    expect(indexed.ltcgBrackets?.[1].floor).toBe(55_000_00n);
    expect(indexed.payrollRules?.[0].wageBaseCap).toBe(110_000_00n);
    // Additional Medicare statutory threshold stays unindexed
    expect(indexed.payrollRules?.[1].additionalThreshold).toBe(200_000_00n);
    expect(indexed.defaultCredits?.[0].amount).toBe(1_100_00n);
    expect(indexed.defaultCredits?.[1].amount).toBe(0n);

    // Ensure linear phase-out end remains strictly > start even under large stepIncrement rounding
    const coarse = indexJurisdictionRule(rule, 100_000n, 13, 12, { stepIncrement: 10_000_00n });
    expect(coarse.federalTaxDeduction?.phaseOut?.mode).toBe('linear');
    if (coarse.federalTaxDeduction?.phaseOut?.mode === 'linear') {
      expect(coarse.federalTaxDeduction.phaseOut.end).toBeGreaterThan(
        coarse.federalTaxDeduction.phaseOut.start
      );
    }

    // Ensure linear phase-out end remains strictly > start even under deflation with stepIncrement=0n
    const deflated = indexJurisdictionRule(
      {
        id: 'defl',
        name: 'Defl',
        level: 'state',
        base: 'federalAGI',
        ordinaryBrackets: BASE_BRACKETS,
        standardDeductionPhaseOut: { mode: 'linear', start: 1n, end: 2n },
      },
      -500_000n, // -50% deflation compresses 1n and 2n to equal floor
      13,
      12
    );
    expect(deflated.standardDeductionPhaseOut?.mode).toBe('linear');
    if (deflated.standardDeductionPhaseOut?.mode === 'linear') {
      expect(deflated.standardDeductionPhaseOut.end).toBeGreaterThan(
        deflated.standardDeductionPhaseOut.start
      );
    }

    // Minimal exemption / federalTaxDeduction without optional fields
    const minimalRule: JurisdictionTaxRule = {
      id: 'min',
      name: 'Min',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: BASE_BRACKETS,
      exemption: {
        kind: 'deduction',
        filerExemption: 1_000_00n,
        phaseOut: { mode: 'cliff', threshold: 250_000_00n },
      },
      federalTaxDeduction: {},
    };
    const indexedMinimal = indexJurisdictionRule(minimalRule, 100_000n, 13, 12);
    expect(indexedMinimal.exemption?.filerExemption).toBe(1_100_00n);
    expect(indexedMinimal.exemption?.phaseOut).toEqual({
      mode: 'cliff',
      threshold: 275_000_00n,
    });
    expect(indexedMinimal.exemption?.perDependent).toBeUndefined();
    expect(indexedMinimal.federalTaxDeduction).toEqual({});
  });

  it('indexes TaxJurisdictionPlugin while preserving hooks and honoring custom plugin.index', () => {
    const basePlugin: TaxJurisdictionPlugin = {
      id: 'us-custom',
      name: 'Custom',
      level: 'state',
      taxYear: 2026,
      getRule: () => ({
        id: 'us-custom',
        name: 'Custom',
        level: 'state',
        base: 'federalAGI',
        ordinaryBrackets: BASE_BRACKETS,
        standardDeduction: 10_000_00n,
      }),
      adjustTaxableIncome: (t) => t,
      adjustTax: (tax) => tax + 100_00n,
    };

    const wrapped = indexTaxPlugin(basePlugin, 100_000n, 13, 12);
    expect(wrapped.getRule('single').standardDeduction).toBe(11_000_00n);
    expect(wrapped.adjustTaxableIncome).toBe(basePlugin.adjustTaxableIncome);
    expect(wrapped.adjustTax).toBe(basePlugin.adjustTax);

    // Plugin without hooks
    const hookless: TaxJurisdictionPlugin = {
      id: 'us-hookless',
      name: 'Hookless',
      level: 'state',
      taxYear: 2026,
      getRule: basePlugin.getRule,
    };
    const wrappedHookless = indexTaxPlugin(hookless, 100_000n, 13, 12);
    expect(wrappedHookless.adjustTax).toBeUndefined();
    expect(wrappedHookless.adjustTaxableIncome).toBeUndefined();

    // Plugin with custom index() override
    const customIndexed = { ...hookless, name: 'CustomIndexed' };
    const withCustomIndex: TaxJurisdictionPlugin = {
      ...hookless,
      index: () => customIndexed,
    };
    expect(indexTaxPlugin(withCustomIndex, 100_000n, 13, 12)).toBe(customIndexed);
  });
});
