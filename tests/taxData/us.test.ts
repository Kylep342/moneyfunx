import { describe, expect, it } from 'vitest';
import { solveGrossForNet } from '@/lib/tax/brackets';
import { computeEffectiveMarginalRate, computeIncomeTax } from '@/lib/tax/incomeTax';
import { indexTaxPlugin } from '@/lib/tax/indexing';
import { createIncomeTaxWithdrawalModel } from '@/lib/tax/withdrawalTax';
import { Instrument } from '@/lib/investment/instrument';
import { drawdownInstruments } from '@/lib/investment/withdrawals';
import {
  createUs2026TaxRegistry,
  getUsFederalPlugin,
  us2026Plugins,
  usCa2026,
  usCo2026,
  usFederal2025,
  usFederal2026,
  usIl2025,
  usIl2026,
  usNy2026,
  usNyNyc2026,
  usPa2026,
  usTx2026,
  usWa2026,
} from '@/lib/taxData/us/index';

describe('taxData/us golden vectors', () => {
  describe('US Federal 2025 & 2026', () => {
    it('looks up federal plugins by taxYear', () => {
      expect(getUsFederalPlugin(2025)).toBe(usFederal2025);
      expect(getUsFederalPlugin(2026)).toBe(usFederal2026);
      expect(getUsFederalPlugin(2020)).toBeUndefined();
    });

    it('computes 2025 Federal Single W-2 return (OBBBA $15,750 std deduction + $176,100 SS cap)', () => {
      // $100,000 wages, Single, 2025
      // Taxable = 100,000 - 15,750 = 84,250
      // 10% on 11,925 = 1,192.50
      // 12% on (48,475 - 11,925 = 36,550) = 4,386.00
      // 22% on (84,250 - 48,475 = 35,775) = 7,870.50
      // Ordinary income tax = 13,449.00
      // FICA: SS 6.2% ($6,200) + Med 1.45% ($1,450) = $7,650.00
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2025,
      });
      expect(res.federal.deductionUsed).toBe(15_750_00n);
      expect(res.federal.ordinaryTaxableIncome).toBe(84_250_00n);
      expect(res.federal.ordinaryTax.totalTax).toBe(13_449_00n);
      expect(res.federal.payrollTotalTax).toBe(7_650_00n);
      expect(res.federal.adjustmentTax).toBe(0n);
      expect(res.totalTax).toBe(21_099_00n);
    });

    it('computes 2026 Federal Single W-2 return (Rev. Proc. 2025-32 $16,100 std ded + $184,500 SS cap)', () => {
      // $220,000 wages, Single, 2026
      // Taxable = 220,000 - 16,100 = 203,900
      // 10% on 12,400 = 1,240.00
      // 12% on 38,000 (12,400..50,400) = 4,560.00
      // 22% on 55,300 (50,400..105,700) = 12,166.00
      // 24% on 96,075 (105,700..201,775) = 23,058.00
      // 32% on 2,125 (201,775..203,900) = 680.00
      // Ordinary income tax = 41,704.00
      // SS: 184,500 * 6.2% = 11,439.00
      // Medicare: 220,000 * 1.45% = 3,190.00 + Addl Med 20,000 * 0.9% = 180.00 -> 3,370.00
      // Total FICA = 14,809.00; NIIT = 0 (no investment income)
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 220_000_00n },
        federal: usFederal2026,
      });
      expect(res.federal.ordinaryTax.totalTax).toBe(41_704_00n);
      expect(res.federal.payrollTotalTax).toBe(14_809_00n);
      expect(res.federal.adjustmentTax).toBe(0n);
      expect(res.totalTax).toBe(56_513_00n);
    });

    it('computes 2026 Federal MFJ stacked LTCG + 3.8% NIIT accurately (including investmentOrdinaryIncome)', () => {
      // MFJ: $200,000 wages + $10,000 taxable interest + $80,000 LTCG = $290,000 AGI
      // NII = 10,000 + 80,000 = 90,000; MAGI - 250,000 = 40,000 -> NIIT = 40,000 * 3.8% = $1,520.00
      // Total taxable = 290,000 - 32,200 = 257,800 -> ordinaryTaxable = 177,800, ltcgTaxable = 80,000
      // LTCG sits in [177,800, 257,800) which is entirely in 15% bracket (98,900..613,700) -> $12,000.00
      const res = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: {
          wages: 200_000_00n,
          investmentOrdinaryIncome: 10_000_00n,
          longTermCapitalGains: 80_000_00n,
        },
        federal: usFederal2026,
      });
      expect(res.federal.ordinaryTaxableIncome).toBe(177_800_00n);
      expect(res.federal.ltcgTaxableIncome).toBe(80_000_00n);
      expect(res.federal.ltcgTax.totalTax).toBe(12_000_00n);
      expect(res.federal.adjustmentTax).toBe(1_520_00n);

      // Below NIIT threshold -> 0 NIIT even with LTCG
      const belowNiit = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 100_000_00n, longTermCapitalGains: 50_000_00n },
        federal: usFederal2026,
      });
      expect(belowNiit.federal.adjustmentTax).toBe(0n);

      // NII smaller than excess MAGI -> NIIT capped by NII
      const niiCapped = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 300_000_00n, shortTermCapitalGains: 10_000_00n },
        federal: usFederal2026,
      });
      expect(niiCapped.federal.adjustmentTax).toBe(380_00n); // 10,000 * 3.8%
    });

    it('indexes US Federal 2026 brackets & deductions forward while keeping statutory NIIT threshold unindexed', () => {
      // 10% inflation for 1 year -> std deduction 16,100 -> 17,710; SS cap 184,500 -> 202,950
      const indexedFed = indexTaxPlugin(usFederal2026, 100_000n, 13, 12);
      const rule = indexedFed.getRule('single');
      expect(rule.standardDeduction).toBe(17_710_00n);
      expect(rule.payrollRules?.[0].wageBaseCap).toBe(202_950_00n);

      // NIIT still triggers at statutory $200,000 Single even after indexing!
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 190_000_00n, longTermCapitalGains: 20_000_00n },
        federal: indexedFed,
      });
      expect(res.federal.adjustmentTax).toBe(380_00n); // (210k - 200k) * 3.8%

      // Direct plugin.index() default options
      expect(usFederal2026.index!(100_000n, 13, 12).getRule('single').standardDeduction).toBe(
        17_710_00n
      );
      // Indexed with explicit cadence, basePeriod, and stepIncrement
      const steppedFed = indexTaxPlugin(usFederal2026, 100_000n, 13, 12, {
        cadence: 'annual',
        basePeriod: 0,
        stepIncrement: 100_00n,
      });
      expect(steppedFed.getRule('single').standardDeduction).toBe(17_700_00n);
    });

    it('computes Schedule SE, Section 199A QBI, Social Security tax torpedo, capital loss carryforward, and Form 6251 AMT end-to-end', () => {
      // 1. Sole proprietor ($100k 1099 profit) + 20% QBI deduction (with explicit qbiOptions)
      const soleProp = computeIncomeTax({
        filingStatus: 'single',
        income: { selfEmploymentIncome: 100_000_00n },
        qualifiedBusinessIncome: 92_935_00n,
        qbiOptions: { isSstb: false, w2WagesLimit: 50_000_00n },
        federal: usFederal2026,
      });
      // Net SE = 92,350; OASDI = 11,451.40; Med = 2,678.15; Total SE = 14,129.55; 50% ded = 7,064.78
      expect(soleProp.selfEmploymentTax.totalTax).toBe(14_129_55n);
      expect(soleProp.federalAGI).toBe(92_935_22n);
      // Taxable before QBI = 92,935.22 - 16,100 = 76,835.22; QBI capped at 20% of 76,835.22 = 15,367.04
      expect(soleProp.federal.ordinaryTaxableIncome).toBe(61_468_18n);

      // 2. Social Security "tax torpedo": retiree with $30k Traditional IRA + $24k SS (Single)
      // Provisional = 30k + 12k = $42k (in 85% tier!) -> each extra $1 of IRA pulls $0.85 of SS into tax
      // so marginal rate = 12% * 1.85 = 22.2% (even though statutory bracket is 12%!)
      const torpedo = computeEffectiveMarginalRate(
        {
          filingStatus: 'single',
          income: { unearnedOrdinaryIncome: 30_000_00n, socialSecurityBenefits: 24_000_00n },
          federal: usFederal2026,
        },
        1_000_00n,
        'unearnedOrdinaryIncome'
      );
      expect(torpedo.effectiveMarginalRate).toBe(222_000n); // 22.2% exact torpedo!

      // 3. Capital loss carryforward ($10k ST loss -> $3k ordinary offset, $7k carryforward)
      const capLoss = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 80_000_00n, shortTermCapitalLosses: 10_000_00n },
        federal: usFederal2026,
      });
      expect(capLoss.federalAGI).toBe(77_000_00n);
      expect(capLoss.capitalGainLoss.ordinaryLossDeduction).toBe(3_000_00n);
      expect(capLoss.capitalGainLoss.shortTermLossCarryforward).toBe(7_000_00n);

      // 4. ISO bargain element ($250k) triggering 2026 Form 6251 AMT (both standard and itemized)
      const isoAmt = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 200_000_00n },
        amtPreferenceItems: 250_000_00n,
        federal: usFederal2026,
      });
      expect(isoAmt.federal.adjustmentTax).toBeGreaterThan(0n);

      const isoItemized = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 200_000_00n },
        itemizedDeductions: 30_000_00n,
        amtPreferenceItems: 250_000_00n,
        federal: usFederal2026,
      });
      expect(isoItemized.federal.adjustmentTax).toBeGreaterThan(0n);

      // Zero taxable income with QBI provided -> safely stays 0n
      const zeroTaxableQbi = computeIncomeTax({
        filingStatus: 'single',
        income: { selfEmploymentIncome: 5_000_00n },
        qualifiedBusinessIncome: 5_000_00n,
        federal: usFederal2026,
      });
      expect(zeroTaxableQbi.federal.ordinaryTaxableIncome).toBe(0n);
    });
  });

  describe('6 US Archetype States + NYC (2026)', () => {
    it('TX: zero state income tax', () => {
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 150_000_00n, longTermCapitalGains: 50_000_00n },
        federal: usFederal2026,
        states: [usTx2026],
      });
      expect(res.states[0].totalTax).toBe(0n);
    });

    it('PA: flat 3.07% on gross taxable income (no 401k or std/itemized deduction)', () => {
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        preTaxDeductions: { incomeTaxOnly: 20_000_00n, ficaAndIncomeTax: 4_000_00n },
        itemizedDeductions: 25_000_00n,
        federal: usFederal2026,
        states: [usPa2026],
      });
      // PA base = 100k - 4k (HSA/Sec125) = 96k; 96k * 3.07% = $2,947.20
      expect(res.states[0].baseIncome).toBe(96_000_00n);
      expect(res.states[0].deductionUsed).toBe(0n);
      expect(res.states[0].totalTax).toBe(2_947_20n);
    });

    it('CO: flat 4.4% on Federal Taxable Income without double-deducting itemized deductions', () => {
      const res = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        itemizedDeductions: 20_000_00n,
        federal: usFederal2026,
        states: [usCo2026],
      });
      // Federal taxable = 80k -> CO = 80k * 4.4% = $3,520.00
      expect(res.states[0].baseIncome).toBe(80_000_00n);
      expect(res.states[0].deductionUsed).toBe(0n);
      expect(res.states[0].totalTax).toBe(3_520_00n);
    });

    it('CA: progressive brackets + exemption credits + 1% Mental Health Services surtax over $1M', () => {
      // Single, $100,000 wages, 1 dependent:
      // CA taxable = 100,000 - 5,900 = 94,100
      // 1% on 11,456 = 114.56
      // 2% on (27,157 - 11,456 = 15,701) = 314.02
      // 4% on (42,861 - 27,157 = 15,704) = 628.16
      // 6% on (59,498 - 42,861 = 16,637) = 998.22
      // 8% on (75,197 - 59,498 = 15,699) = 1,255.92
      // 9.3% on (94,100 - 75,197 = 18,903) = 1,757.98
      // Gross CA tax = 5,068.86
      // Exemption credits: $158 filer + $491 dependent = $649.00
      // Net CA tax = $4,419.86
      const singleRes = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        dependents: 1,
        federal: usFederal2026,
        states: [usCa2026],
      });
      expect(singleRes.states[0].ordinaryTax.totalTax).toBe(5_068_86n);
      expect(singleRes.states[0].creditsApplied).toBe(649_00n);
      expect(singleRes.states[0].adjustmentTax).toBe(0n);
      expect(singleRes.states[0].totalTax).toBe(4_419_86n);

      // MFJ over $1M triggers 1% MHSA surtax on taxableIncome - $1M
      const mfjMillionaire = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 1_211_800_00n },
        federal: usFederal2026,
        states: [usCa2026],
      });
      // CA taxable = 1,200,000 -> MHSA = 200,000 * 1% = $2,000.00
      expect(mfjMillionaire.states[0].ordinaryTaxableIncome).toBe(1_200_000_00n);
      expect(mfjMillionaire.states[0].adjustmentTax).toBe(2_000_00n);

      // HOH + indexed CA plugin (preserves unindexed $1M MHSA)
      const indexedCa = indexTaxPlugin(usCa2026, 50_000n, 13, 12);
      const hohRes = computeIncomeTax({
        filingStatus: 'headOfHousehold',
        income: { wages: 1_100_000_00n },
        federal: usFederal2026,
        states: [indexedCa],
      });
      expect(hohRes.states[0].adjustmentTax).toBeGreaterThan(0n);
    });

    it('NY + NYC: progressive brackets, benefit recapture above $107,650 AGI, and local NYC tax on NY taxable income', () => {
      // Single, $88,000 wages -> NY taxable = $80,000, AGI <= $107,650 -> NO recapture
      // 3.9% on 8,500 = 331.50
      // 4.4% on 3,200 = 140.80
      // 5.15% on 2,200 = 113.30
      // 5.4% on 66,100 = 3,569.40
      // NY State tax = 4,155.00
      // NYC on 80,000:
      // 3.078% on 12,000 = 369.36
      // 3.762% on 13,000 = 489.06
      // 3.819% on 25,000 = 954.75
      // 3.876% on 30,000 = 1,162.80
      // NYC tax = 2,975.97
      const nyLow = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 88_000_00n },
        federal: usFederal2026,
        states: [usNy2026],
        locals: [usNyNyc2026],
      });
      expect(nyLow.states[0].ordinaryTax.totalTax).toBe(4_155_00n);
      expect(nyLow.states[0].adjustmentTax).toBe(0n);
      expect(nyLow.locals[0].baseIncome).toBe(80_000_00n);
      expect(nyLow.locals[0].totalTax).toBe(2_975_97n);

      // Single, $132,650 AGI -> halfway through $50k recapture window above $107,650
      const nyMid = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 132_650_00n },
        federal: usFederal2026,
        states: [usNy2026],
      });
      expect(nyMid.states[0].adjustmentTax).toBeGreaterThan(0n);

      // High earner MFJ ($500k) -> full recapture at 6.85% across all NY taxable income!
      const nyHighMfj = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 500_000_00n },
        federal: usFederal2026,
        states: [usNy2026],
        locals: [usNyNyc2026],
      });
      // NY taxable = 500,000 - 16,050 = 483,950; full recapture => 483,950 * 6.85% = 33,150.58
      expect(nyHighMfj.states[0].totalTax).toBe(33_150_58n);

      // HOH filing status coverage for NY + NYC (including AGI in bracket where AGI <= bracket.floor edge)
      const nyHoh = computeIncomeTax({
        filingStatus: 'headOfHousehold',
        income: { wages: 150_000_00n },
        federal: usFederal2026,
        states: [usNy2026],
        locals: [usNyNyc2026],
      });
      expect(nyHoh.states[0].totalTax).toBeGreaterThan(0n);
      expect(nyHoh.locals[0].totalTax).toBeGreaterThan(0n);

      // Edge: high AGI but itemized deductions zero out taxable income -> 0 recapture
      const nyZeroTaxable = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 120_000_00n },
        itemizedDeductions: 120_000_00n,
        federal: usFederal2026,
        states: [usNy2026],
      });
      expect(nyZeroTaxable.states[0].totalTax).toBe(0n);

      // Edge: AGI > $107,650 (triggers recapture check) but taxable in first bracket (lowerBracketSavings === 0)
      const nyFirstBracket = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 110_000_00n },
        itemizedDeductions: 105_000_00n,
        federal: usFederal2026,
        states: [usNy2026],
      });
      expect(nyFirstBracket.states[0].adjustmentTax).toBe(0n);

      // Edge: AGI just above $107,650 (e.g. $215,400) where activeBracket.floor ($215,400) === AGI
      const nyExactFloor = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 223_401_00n },
        federal: usFederal2026,
        states: [usNy2026],
      });
      expect(nyExactFloor.states[0].adjustmentTax).toBeGreaterThan(0n);

      // Edge: AGI > $107,650 with MFJ where AGI <= activeBracket.floor (impossible under standard deduction,
      // but reachable via negative adjustTaxableIncome or large taxable base) — verify HOH top bracket too
      const nyMfs = computeIncomeTax({
        filingStatus: 'marriedFilingSeparately',
        income: { wages: 215_400_00n },
        federal: usFederal2026,
        states: [usNy2026],
        locals: [usNyNyc2026],
      });
      expect(nyMfs.states[0].totalTax).toBeGreaterThan(0n);
    });

    it('IL: flat 4.95%, $2,850/$2,925 exemptions, $250k/$500k hard AGI cliff, and 100% retirement & SS exemption', () => {
      // 2026 Single, $100,000 wages: ($100,000 - $2,925) * 4.95% = $4,805.21
      const ilSingle2026 = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(ilSingle2026.states[0].exemptionDeduction).toBe(2_925_00n);
      expect(ilSingle2026.states[0].ordinaryTaxableIncome).toBe(97_075_00n);
      expect(ilSingle2026.states[0].totalTax).toBe(4_805_21n);

      // 2025 Single, $100,000 wages: ($100,000 - $2,850) * 4.95% = $4,808.93
      const ilSingle2025 = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2025,
        states: [usIl2025],
      });
      expect(ilSingle2025.states[0].exemptionDeduction).toBe(2_850_00n);
      expect(ilSingle2025.states[0].totalTax).toBe(4_808_93n);

      // 2026 MFJ, $150,000 wages, 2 dependents: 4 * $2,925 = $11,700 exemption -> $138,300 * 4.95% = $6,845.85
      const ilMfj = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 150_000_00n },
        dependents: 2,
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(ilMfj.states[0].exemptionDeduction).toBe(11_700_00n);
      expect(ilMfj.states[0].totalTax).toBe(6_845_85n);

      // Hard AGI cliff: $250,000 keeps exemption; $250,000.01 loses entire exemption
      const atCliff = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 250_000_00n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(atCliff.states[0].exemptionDeduction).toBe(2_925_00n);

      const overCliff = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 250_000_01n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(overCliff.states[0].exemptionDeduction).toBe(0n);

      // Illinois retiree: $80,000 Traditional 401(k) + $36,000 Social Security -> $0.00 Illinois tax!
      const ilRetiree = computeIncomeTax({
        filingStatus: 'single',
        income: { unearnedOrdinaryIncome: 80_000_00n, socialSecurityBenefits: 36_000_00n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(ilRetiree.taxableSocialSecurity).toBe(30_600_00n); // 85% federally taxable
      expect(ilRetiree.states[0].ordinaryTaxableIncome).toBe(0n);
      expect(ilRetiree.states[0].totalTax).toBe(0n);

      // Mixed retiree: $80k 401(k) + $30k LTCG -> IL subtracts $80k 401(k) + $2,925 exemption -> $27,075 taxable
      const ilMixed = computeIncomeTax({
        filingStatus: 'single',
        income: { unearnedOrdinaryIncome: 80_000_00n, longTermCapitalGains: 30_000_00n },
        federal: usFederal2026,
        states: [usIl2026],
      });
      expect(ilMixed.states[0].ordinaryTaxableIncome).toBe(27_075_00n);
      expect(ilMixed.states[0].totalTax).toBe(1_340_21n);

      // Indexed IL plugin scales exemption upward while keeping $250k/$500k statutory cliff unindexed
      const indexedIl = indexTaxPlugin(usIl2026, 100_000n, 13, 12);
      const indexedRule = indexedIl.getRule('single');
      expect(indexedRule.exemption?.filerExemption).toBe(3_217_50n);
      expect(indexedRule.exemption?.phaseOut).toEqual({ mode: 'cliff', threshold: 250_000_00n });

      // Progressive drawdown in Illinois: Traditional IRA pays federal tax only ($0 IL tax!)
      const ilIra = new Instrument(500_000_00n, 0n, 12, 'IL Traditional IRA');
      const ilModel = createIncomeTaxWithdrawalModel({
        baseInput: { filingStatus: 'single', federal: usFederal2026, states: [usIl2026] },
      });
      const txModel = createIncomeTaxWithdrawalModel({
        baseInput: { filingStatus: 'single', federal: usFederal2026, states: [usTx2026] },
      });
      const ilSched = drawdownInstruments([ilIra], 5_000_00n, 3, ilModel);
      const txSched = drawdownInstruments([ilIra], 5_000_00n, 3, txModel);
      expect(ilSched[ilIra.id].lifetimeWithdrawal).toBe(txSched[ilIra.id].lifetimeWithdrawal);
    });

    it('WA: zero ordinary tax and tiered 7% / 9.9% standalone LTCG tax above $290,000 deduction', () => {
      // $500k wages + $290k LTCG -> $0 WA tax!
      const underThreshold = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 500_000_00n, longTermCapitalGains: 290_000_00n },
        federal: usFederal2026,
        states: [usWa2026],
      });
      expect(underThreshold.states[0].totalTax).toBe(0n);

      // $1,500,000 LTCG -> $290k exempt, $1,000,000 @ 7% ($70,000) + $210,000 @ 9.9% ($20,790) = $90,790
      const tieredLtcg = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n, longTermCapitalGains: 1_500_000_00n },
        federal: usFederal2026,
        states: [usWa2026],
      });
      expect(tieredLtcg.states[0].ordinaryTaxableIncome).toBe(0n);
      expect(tieredLtcg.states[0].ltcgTaxableIncome).toBe(1_210_000_00n);
      expect(tieredLtcg.states[0].totalTax).toBe(90_790_00n);
    });
  });

  describe('2026 Bundle Registry & Multi-Jurisdiction Gross-Up', () => {
    it('creates a populated 2026 registry with all archetype plugins', () => {
      const reg = createUs2026TaxRegistry();
      expect(reg.list()).toHaveLength(us2026Plugins.length);
      expect(reg.get('us-federal', 2026)).toBe(usFederal2026);
      expect(reg.get('us-ca', 2026)).toBe(usCa2026);
      expect(reg.get('us-ny-nyc', 2026)).toBe(usNyNyc2026);
    });

    it('solves exact retirement withdrawal gross-up across Federal + CA to the penny', () => {
      // Retiree in California wants exactly $100,000.00/yr net from Traditional 401(k) (no FICA)
      const targetNet = 100_000_00n;
      const solved = solveGrossForNet(targetNet, (gross) =>
        computeIncomeTax({
          filingStatus: 'single',
          income: { unearnedOrdinaryIncome: gross },
          federal: usFederal2026,
          states: [usCa2026],
        }).totalTax
      );

      expect(solved.netIncome).toBeGreaterThanOrEqual(targetNet);
      const prevNet =
        solved.grossIncome -
        1n -
        computeIncomeTax({
          filingStatus: 'single',
          income: { unearnedOrdinaryIncome: solved.grossIncome - 1n },
          federal: usFederal2026,
          states: [usCa2026],
        }).totalTax;
      expect(prevNet).toBeLessThan(targetNet);
    });
  });
});
