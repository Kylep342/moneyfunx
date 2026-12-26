import { describe, expect, it } from 'vitest';
import { RATE_SCALE } from '@/lib/constants';
import { InvalidTaxBracketsError, InvalidTaxInputError } from '@/lib/errors';
import {
  computeEffectiveMarginalRate,
  computeIncomeTax,
  computeJurisdictionTax,
} from '@/lib/tax/incomeTax';
import type {
  IncomeTaxInput,
  JurisdictionTaxRule,
  TaxJurisdictionPlugin,
} from '@/lib/tax/taxTypes';

const SIMPLE_FED: JurisdictionTaxRule = {
  id: 'us-federal',
  name: 'US Federal',
  level: 'federal',
  base: 'federalAGI',
  ordinaryBrackets: [
    { floor: 0n, rate: 100_000n },
    { floor: 10_000_00n, rate: 200_000n },
    { floor: 50_000_00n, rate: 300_000n },
  ],
  standardDeduction: 15_000_00n,
  ltcgMode: 'separate',
  ltcgBrackets: [
    { floor: 0n, rate: 0n },
    { floor: 40_000_00n, rate: 150_000n },
    { floor: 500_000_00n, rate: 200_000n },
  ],
  payrollRules: [
    { id: 'ss', name: 'Social Security', rate: 62_000n, wageBaseCap: 100_000_00n },
    { id: 'med', name: 'Medicare', rate: 14_500n },
  ],
};

describe('tax/incomeTax', () => {
  it('separates earned wages (FICA-eligible) from unearned ordinary income (no FICA)', () => {
    // Retiree withdrawing $80,000 from Traditional 401(k): zero FICA!
    const retiree = computeIncomeTax({
      filingStatus: 'single',
      income: { unearnedOrdinaryIncome: 80_000_00n },
      federal: SIMPLE_FED,
    });
    expect(retiree.federal.payrollTotalTax).toBe(0n);
    expect(retiree.federal.ordinaryTaxableIncome).toBe(65_000_00n);
    // $10k @ 10% ($1k) + $40k @ 20% ($8k) + $15k @ 30% ($4.5k) = $13,500
    expect(retiree.totalTax).toBe(13_500_00n);
    expect(retiree.marginalRate).toBe(300_000n);

    // W-2 earner making $80,000 wages: pays FICA (7.65% = $6,120) + $13,500 income tax
    const worker = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 80_000_00n },
      federal: SIMPLE_FED,
    });
    expect(worker.federal.payrollTotalTax).toBe(6_120_00n);
    expect(worker.totalTax).toBe(19_620_00n);
    // Combined marginal rate = 30% federal + 7.65% FICA = 37.65%
    expect(worker.marginalRate).toBe(376_500n);
  });

  it('distinguishes incomeTaxOnly (401k) vs ficaAndIncomeTax (HSA/Sec 125) pre-tax deductions', () => {
    const res = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 100_000_00n, taxExemptIncome: 5_000_00n },
      preTaxDeductions: {
        incomeTaxOnly: 20_000_00n,
        ficaAndIncomeTax: 5_000_00n,
      },
      federal: SIMPLE_FED,
    });

    // Gross includes taxExemptIncome; AGI excludes both pre-tax deductions
    expect(res.grossIncome).toBe(105_000_00n);
    expect(res.federalAGI).toBe(75_000_00n);
    // FICA base = $100,000 - $5,000 = $95,000 (401k still pays FICA)
    expect(res.federal.payrollTaxes[0].taxableWages).toBe(95_000_00n);
    expect(res.federal.ordinaryTaxableIncome).toBe(60_000_00n);
  });

  it('mirrors IRS worksheet deduction spillover when ordinary income is below standard deduction', () => {
    // $5,000 wages + $50,000 LTCG; $15,000 std deduction -> totalTaxable = $40,000
    // All $40,000 is LTCG (ordinaryTaxable = 0n), sitting in 0% LTCG bracket!
    const res = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 5_000_00n, longTermCapitalGains: 50_000_00n },
      federal: SIMPLE_FED,
    });
    expect(res.federal.ordinaryTaxableIncome).toBe(0n);
    expect(res.federal.ltcgTaxableIncome).toBe(40_000_00n);
    expect(res.federal.ordinaryTax.totalTax).toBe(0n);
    expect(res.federal.ltcgTax.totalTax).toBe(0n);
  });

  it('prevents double-deduction on federalTaxableIncome states and supports stateItemizedDeductions', () => {
    const coLike: JurisdictionTaxRule = {
      id: 'us-co',
      name: 'Colorado',
      level: 'state',
      base: 'federalTaxableIncome',
      ordinaryBrackets: [{ floor: 0n, rate: 44_000n }],
    };
    const caLike: JurisdictionTaxRule = {
      id: 'us-ca',
      name: 'California',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
      standardDeduction: 5_000_00n,
    };

    const res = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 100_000_00n },
      itemizedDeductions: 25_000_00n,
      stateItemizedDeductions: { 'us-ca': 10_000_00n },
      federal: SIMPLE_FED,
      states: [coLike, caLike],
    });

    // Federal taxable = 100k - 25k = 75k
    expect(res.federal.ordinaryTaxableIncome).toBe(75_000_00n);
    // CO uses federalTaxableIncome (75k) and MUST NOT subtract 25k itemized again
    expect(res.states[0].deductionUsed).toBe(0n);
    expect(res.states[0].ordinaryTaxableIncome).toBe(75_000_00n);
    expect(res.states[0].totalTax).toBe(3_300_00n);
    // CA uses its stateItemizedDeductions override (10k instead of 25k)
    expect(res.states[1].deductionUsed).toBe(10_000_00n);
    expect(res.states[1].ordinaryTaxableIncome).toBe(90_000_00n);
  });

  it('supports gross base, stateTaxableIncome local base, federalTaxDeduction, exemptions, LTCG modes, credits, and hooks', () => {
    const grossState: JurisdictionTaxRule = {
      id: 'us-pa',
      name: 'PA',
      level: 'state',
      base: 'gross',
      ordinaryBrackets: [{ floor: 0n, rate: 30_700n }],
    };

    const partialLtcgState: JurisdictionTaxRule = {
      id: 'us-wi',
      name: 'WI-like',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
      standardDeduction: 10_000_00n,
      exemption: { kind: 'deduction', filerExemption: 1_000_00n, perDependent: 700_00n },
      federalTaxDeduction: { cap: 5_000_00n },
      ltcgExclusionRate: 300_000n, // 30% LTCG excluded
    };

    const excludedLtcgState: JurisdictionTaxRule = {
      id: 'us-excl',
      name: 'Excluded LTCG',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
      ltcgMode: 'excluded',
    };

    const noTaxState: JurisdictionTaxRule = {
      id: 'us-tx',
      name: 'TX',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: [],
    };

    const standaloneLtcgState: JurisdictionTaxRule = {
      id: 'us-wa',
      name: 'WA',
      level: 'state',
      base: 'federalAGI',
      ordinaryBrackets: [],
      ltcgMode: 'separate',
      ltcgStacked: false,
      standardDeduction: 10_000_00n,
      ltcgBrackets: [{ floor: 0n, rate: 70_000n }],
    };

    const localOnState: JurisdictionTaxRule = {
      id: 'us-local',
      name: 'Local City',
      level: 'local',
      base: 'stateTaxableIncome',
      stateId: 'us-wi',
      ordinaryBrackets: [{ floor: 0n, rate: 10_000n }],
    };

    const hookedPlugin: TaxJurisdictionPlugin = {
      id: 'us-hooked',
      name: 'Hooked State',
      level: 'state',
      taxYear: 2026,
      getRule: () => ({
        id: 'us-hooked',
        name: 'Hooked State',
        level: 'state',
        base: 'federalAGI',
        ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
        exemption: { kind: 'credit', filerExemption: 200_00n, perDependent: 300_00n },
      }),
      adjustTaxableIncome: (t) => t - 5_000_00n,
      adjustTax: (tax) => tax + 150_00n,
    };

    const res = computeIncomeTax({
      filingStatus: 'single',
      income: {
        wages: 80_000_00n,
        investmentOrdinaryIncome: 2_000_00n,
        shortTermCapitalGains: 3_000_00n,
        longTermCapitalGains: 20_000_00n,
      },
      preTaxDeductions: { incomeTaxOnly: 10_000_00n, ficaAndIncomeTax: 2_000_00n },
      dependents: 2,
      credits: {
        federal: [{ id: 'child', amount: 4_000_00n, refundable: false }],
        'us-pa': [{ id: 'rebate', amount: 100_00n, refundable: true }],
      },
      federal: SIMPLE_FED,
      states: [
        grossState,
        partialLtcgState,
        excludedLtcgState,
        noTaxState,
        standaloneLtcgState,
        hookedPlugin,
      ],
      locals: [localOnState],
    });

    // PA base = gross taxable (105k) - ficaExempt (2k) = 103k (401k not deductible on PA gross base)
    expect(res.states[0].baseIncome).toBe(103_000_00n);
    expect(res.states[0].creditsApplied).toBe(100_00n);

    // WI-like: AGI = 93k, 30% LTCG excluded = 6k, stdDed = 10k, fedTaxDed = 5k (capped), exemption = 1k + 1.4k = 2.4k
    // taxable = 93k - 6k - 15k - 2.4k = 69.6k
    expect(res.states[1].exemptionDeduction).toBe(2_400_00n);
    expect(res.states[1].ordinaryTaxableIncome).toBe(69_600_00n);

    // Excluded LTCG state: 93k - 20k = 73k
    expect(res.states[2].ordinaryTaxableIncome).toBe(73_000_00n);

    // TX: 0 tax
    expect(res.states[3].totalTax).toBe(0n);

    // WA standalone LTCG: (20k - 10k) * 7% = 700
    expect(res.states[4].ordinaryTaxableIncome).toBe(0n);
    expect(res.states[4].ltcgTaxableIncome).toBe(10_000_00n);
    expect(res.states[4].totalTax).toBe(700_00n);

    // Hooked plugin: taxable = 93k - 5k = 88k; 5% = 4,400; +150 hook = 4,550; -800 exemption credit = 3,750
    expect(res.states[5].adjustmentTax).toBe(150_00n);
    expect(res.states[5].creditsApplied).toBe(800_00n);
    expect(res.states[5].totalTax).toBe(3_750_00n);

    // Local targeting us-wi's taxable income (69.6k * 1% = 696)
    expect(res.locals[0].baseIncome).toBe(69_600_00n);
    expect(res.locals[0].totalTax).toBe(696_00n);

    // Non-refundable federal credit applied
    expect(res.federal.creditsApplied).toBe(4_000_00n);
  });

  it('handles edge cases: zero income, refundable credits producing negative tax, non-stacked LTCG with ordinary brackets, and fallback bases', () => {
    const resZero = computeIncomeTax({
      filingStatus: 'single',
      income: {},
      credits: { 'us-federal': [{ amount: 500_00n, refundable: true }] },
      federal: SIMPLE_FED,
    });
    expect(resZero.grossIncome).toBe(0n);
    expect(resZero.effectiveRate).toBe(0n);
    expect(resZero.totalTax).toBe(-500_00n);
    expect(resZero.netIncome).toBe(500_00n);

    // Non-refundable credit larger than tax floors income tax at 0n
    const nonRefCap = computeIncomeTax({
      filingStatus: 'single',
      income: { unearnedOrdinaryIncome: 20_000_00n },
      credits: { federal: [{ amount: 99_999_00n, refundable: false }] },
      federal: SIMPLE_FED,
    });
    expect(nonRefCap.federal.totalTax).toBe(0n);

    // Standalone computeJurisdictionTax fallback when federal/states omitted in context
    const ctx = {
      input: { filingStatus: 'single' as const, income: { wages: 10_000_00n }, federal: SIMPLE_FED },
      grossIncome: 10_000_00n,
      federalAGI: 10_000_00n,
      taxableSocialSecurity: 0n,
      capitalGainLoss: {
        netShortTermGain: 0n,
        netLongTermGain: 0n,
        ordinaryLossDeduction: 0n,
        shortTermLossCarryforward: 0n,
        longTermLossCarryforward: 0n,
        totalLossCarryforward: 0n,
      },
      selfEmploymentTax: {
        netEarningsFromSE: 0n,
        oasdiTax: 0n,
        medicareTax: 0n,
        additionalMedicareTax: 0n,
        totalTax: 0n,
        deductibleHalf: 0n,
      },
    };
    const fedBaseFallback = computeJurisdictionTax(
      { id: 'x', name: 'X', level: 'state', base: 'federalTaxableIncome', ordinaryBrackets: [{ floor: 0n, rate: 50_000n }] },
      ctx
    );
    expect(fedBaseFallback.baseIncome).toBe(10_000_00n);

    const stateBaseFallback = computeJurisdictionTax(
      { id: 'y', name: 'Y', level: 'local', base: 'stateTaxableIncome', ordinaryBrackets: [{ floor: 0n, rate: 10_000n }] },
      ctx
    );
    expect(stateBaseFallback.baseIncome).toBe(10_000_00n);

    // Non-stacked LTCG WITH ordinary brackets + adjustTaxableIncome clamping negative to 0n
    const clampPlugin: TaxJurisdictionPlugin = {
      id: 'clamp',
      name: 'Clamp',
      level: 'state',
      taxYear: 2026,
      getRule: () => ({
        id: 'clamp',
        name: 'Clamp',
        level: 'state',
        base: 'federalAGI',
        ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
        ltcgMode: 'separate',
        ltcgStacked: false,
        ltcgBrackets: [{ floor: 0n, rate: 100_000n }],
      }),
      adjustTaxableIncome: () => -500_00n,
      adjustTax: () => -100_00n,
    };
    const clamped = computeJurisdictionTax(clampPlugin, ctx);
    expect(clamped.ordinaryTaxableIncome).toBe(0n);
    expect(clamped.totalTax).toBe(-100_00n);

    // Gross base clamped at 0n when ficaAndIncomeTax > income
    const grossClamped = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 1_000_00n },
      preTaxDeductions: { ficaAndIncomeTax: 2_000_00n },
      federal: SIMPLE_FED,
      states: [{ id: 'g', name: 'G', level: 'state', base: 'gross', ordinaryBrackets: [{ floor: 0n, rate: 50_000n }] }],
    });
    expect(grossClamped.federalAGI).toBe(0n);
    expect(grossClamped.states[0].baseIncome).toBe(0n);

    // Standalone LTCG where deduction exceeds LTCG (clamps netLtcg to 0n)
    const waZero = computeIncomeTax({
      filingStatus: 'single',
      income: { longTermCapitalGains: 5_000_00n },
      federal: SIMPLE_FED,
      states: [
        {
          id: 'us-wa',
          name: 'WA',
          level: 'state',
          base: 'federalAGI',
          ordinaryBrackets: [],
          ltcgMode: 'separate',
          ltcgStacked: false,
          standardDeduction: 10_000_00n,
          ltcgBrackets: [{ floor: 0n, rate: 70_000n }],
        },
      ],
    });
    expect(waZero.states[0].ltcgTaxableIncome).toBe(0n);

    // Local targeting default first state when stateId omitted
    const localFirst = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 50_000_00n },
      federal: SIMPLE_FED,
      states: [
        {
          id: 'st1',
          name: 'State 1',
          level: 'state',
          base: 'federalAGI',
          ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
          standardDeduction: 10_000_00n,
          federalTaxDeduction: {}, // uncapped federal tax deduction
        },
      ],
      locals: [
        {
          id: 'loc1',
          name: 'Local 1',
          level: 'local',
          base: 'stateTaxableIncome',
          ordinaryBrackets: [{ floor: 0n, rate: 10_000n }],
        },
      ],
    });
    expect(localFirst.locals[0].baseIncome).toBe(localFirst.states[0].ordinaryTaxableIncome);

    // Federal rule with negative adjustTax (tests positiveFedTax clamp in federalTaxDeduction)
    const negFedPlugin: TaxJurisdictionPlugin = {
      id: 'federal',
      name: 'NegFed',
      level: 'federal',
      taxYear: 2026,
      getRule: () => ({
        id: 'federal',
        name: 'NegFed',
        level: 'federal',
        base: 'federalAGI',
        ordinaryBrackets: [],
        ltcgMode: 'separate',
        ltcgBrackets: [{ floor: 0n, rate: 0n }],
      }),
      adjustTax: () => -500_00n,
    };
    const negFedRes = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 20_000_00n },
      federal: negFedPlugin,
      states: [
        {
          id: 'st',
          name: 'St',
          level: 'state',
          base: 'federalAGI',
          ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
          federalTaxDeduction: {},
        },
      ],
    });
    expect(negFedRes.states[0].deductionUsed).toBe(0n);
  });

  it('computes effective marginal rate for arbitrary buckets and validates inputs', () => {
    const baseInput: IncomeTaxInput = {
      filingStatus: 'single',
      income: { wages: 60_000_00n, longTermCapitalGains: 10_000_00n },
      federal: SIMPLE_FED,
    };
    // Ordinary taxable = 45k (> 40k LTCG 15% threshold), so next $1,000 of LTCG is taxed at 15%
    const ltcgMarg = computeEffectiveMarginalRate(baseInput, 1_000_00n, 'longTermCapitalGains');
    expect(ltcgMarg.taxDelta).toBe(150_00n);
    expect(ltcgMarg.effectiveMarginalRate).toBe(150_000n);

    // Default arguments (100_00n, 'wages') and unset bucket ('shortTermCapitalGains')
    const defaultMarg = computeEffectiveMarginalRate(baseInput);
    expect(defaultMarg.effectiveMarginalRate).toBeGreaterThan(200_000n);
    const stcgMarg = computeEffectiveMarginalRate(baseInput, 100_00n, 'shortTermCapitalGains');
    expect(stcgMarg.effectiveMarginalRate).toBe(200_000n);

    // Gross base without preTaxDeductions + exemption without perDependent
    const noPreTaxGross = computeIncomeTax({
      filingStatus: 'single',
      income: { wages: 50_000_00n },
      federal: SIMPLE_FED,
      states: [
        {
          id: 'g-nopre',
          name: 'G',
          level: 'state',
          base: 'gross',
          ordinaryBrackets: [{ floor: 0n, rate: 50_000n }],
          exemption: { kind: 'deduction', filerExemption: 1_000_00n },
        },
      ],
    });
    expect(noPreTaxGross.states[0].baseIncome).toBe(50_000_00n);
    expect(noPreTaxGross.states[0].exemptionDeduction).toBe(1_000_00n);

    // Self-employment income marginal bucket + federal rule without additionalThreshold on payroll
    const seRes = computeIncomeTax({
      filingStatus: 'single',
      income: { selfEmploymentIncome: 80_000_00n },
      federal: SIMPLE_FED,
    });
    expect(seRes.selfEmploymentTax.totalTax).toBeGreaterThan(0n);
    expect(seRes.federalAGI).toBe(80_000_00n - seRes.selfEmploymentTax.deductibleHalf);
    expect(seRes.marginalRate).toBeGreaterThan(300_000n);

    // SE income on a rule with payroll rule lacking wageBaseCap
    const seNoCap = computeIncomeTax({
      filingStatus: 'single',
      income: { selfEmploymentIncome: 10_000_00n },
      federal: {
        ...SIMPLE_FED,
        payrollRules: [{ id: 'med', name: 'Med', rate: 14_500n }],
      },
    });
    expect(seNoCap.selfEmploymentTax.oasdiTax).toBe(0n);

    expect(() => computeEffectiveMarginalRate(baseInput, 0n)).toThrow(InvalidTaxInputError);
  });

  it('throws on invalid inputs and misconfigured separate LTCG rules', () => {
    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { wages: -1n },
        federal: SIMPLE_FED,
      })
    ).toThrow(InvalidTaxInputError);

    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 10_000_00n },
        stateItemizedDeductions: { 'us-ca': -1n },
        federal: SIMPLE_FED,
      })
    ).toThrow(InvalidTaxInputError);

    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 10_000_00n },
        dependents: -1,
        federal: SIMPLE_FED,
      })
    ).toThrow(InvalidTaxInputError);

    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 10_000_00n },
        marginalDelta: 0n,
        federal: SIMPLE_FED,
      })
    ).toThrow(InvalidTaxInputError);

    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { longTermCapitalGains: 10_000_00n },
        federal: {
          ...SIMPLE_FED,
          ltcgMode: 'separate',
          ltcgBrackets: [],
        },
      })
    ).toThrow(InvalidTaxBracketsError);

    expect(() =>
      computeIncomeTax({
        filingStatus: 'single',
        income: { longTermCapitalGains: 10_000_00n },
        federal: {
          ...SIMPLE_FED,
          ltcgMode: 'ordinary',
          ltcgExclusionRate: RATE_SCALE + 1n,
        },
      })
    ).toThrow(InvalidTaxInputError);
  });
});
