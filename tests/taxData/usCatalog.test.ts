import { describe, expect, it } from 'vitest';
import { computeIncomeTax } from '@/lib/tax/incomeTax';
import { indexTaxPlugin } from '@/lib/tax/indexing';
import type { FilingStatus, TaxJurisdictionPlugin } from '@/lib/tax/taxTypes';
import {
  createMirrorCodeTerritoryPlugin,
  createNoIncomeTaxStatePlugin,
  createStatePlugin,
  createUs2026TaxRegistry,
  flatBrackets,
  getUsJurisdictionMeta,
  resolveUsJurisdictions,
  standardDeductionTable,
  US_JURISDICTIONS,
  us2026Plugins,
  usAl2026,
  usAs2025,
  usAs2026,
  usAz2026,
  usCt2026,
  usDe2026,
  usFederal2025,
  usFederal2026,
  usGa2026,
  usGu2025,
  usGu2026,
  usIa2026,
  usId2026,
  usIl2025,
  usIl2026,
  usIn2026,
  usKy2026,
  usLa2026,
  usMa2026,
  usMi2026,
  usMn2026,
  usMo2026,
  usMp2025,
  usMp2026,
  usMs2026,
  usNc2026,
  usNj2026,
  usOr2026,
  usPr2025,
  usPr2026,
  usPrAct602026,
  usUt2026,
  usVi2025,
  usVi2026,
  usVt2026,
  type UsJurisdictionCode,
} from '@/lib/taxData/us/index';

const ALL_FILING_STATUSES: readonly FilingStatus[] = [
  'single',
  'marriedFilingJointly',
  'marriedFilingSeparately',
  'headOfHousehold',
];

const SWEEP_INCOMES: readonly bigint[] = [
  0n,
  50_000_00n,
  150_000_00n,
  500_000_00n,
  1_500_000_00n,
];

describe('taxData/us catalog, 50 states + DC, and US territories', () => {
  describe('Catalog metadata, resolver, and full 58-jurisdiction invariants', () => {
    it('contains all 58 unique US jurisdictions with complete metadata and valid kinds', () => {
      expect(US_JURISDICTIONS).toHaveLength(58);
      const codes = new Set(US_JURISDICTIONS.map((m) => m.code));
      expect(codes.size).toBe(58);

      const byKind = {
        federal: US_JURISDICTIONS.filter((m) => m.kind === 'federal'),
        state: US_JURISDICTIONS.filter((m) => m.kind === 'state'),
        local: US_JURISDICTIONS.filter((m) => m.kind === 'local'),
        territory: US_JURISDICTIONS.filter((m) => m.kind === 'territory'),
      };
      expect(byKind.federal).toHaveLength(1);
      expect(byKind.state).toHaveLength(51);
      expect(byKind.local).toHaveLength(1);
      expect(byKind.territory).toHaveLength(5);

      for (const meta of US_JURISDICTIONS) {
        expect(getUsJurisdictionMeta(meta.code)).toBe(meta);
      }

      // Runtime fallback for unknown code defaults to NONE
      expect(getUsJurisdictionMeta('UNKNOWN' as UsJurisdictionCode).code).toBe('NONE');
    });

    it('resolves 2025, 2026, default, and unsupported tax years cleanly', () => {
      expect(resolveUsJurisdictions('NONE')).toEqual({
        federal: usFederal2026,
        states: [],
        locals: [],
      });
      expect(resolveUsJurisdictions('NONE', 2025).federal).toBe(usFederal2025);
      expect(resolveUsJurisdictions('NONE', 2020).federal).toBe(usFederal2026);

      expect(resolveUsJurisdictions('IL', 2025).states).toEqual([usIl2025]);
      expect(resolveUsJurisdictions('IL', 2026).states).toEqual([usIl2026]);

      const nyc = resolveUsJurisdictions('NYC', 2026);
      expect(nyc.states).toHaveLength(1);
      expect(nyc.locals).toHaveLength(1);
      expect(nyc.locals[0].id).toBe('us-ny-nyc');

      expect(resolveUsJurisdictions('PR', 2025).federal).toBe(usPr2025);
      expect(resolveUsJurisdictions('PR', 2026).federal).toBe(usPr2026);
      expect(resolveUsJurisdictions('GU', 2025).federal).toBe(usGu2025);
      expect(resolveUsJurisdictions('GU', 2026).federal).toBe(usGu2026);
      expect(resolveUsJurisdictions('VI', 2025).federal).toBe(usVi2025);
      expect(resolveUsJurisdictions('VI', 2026).federal).toBe(usVi2026);
      expect(resolveUsJurisdictions('MP', 2025).federal).toBe(usMp2025);
      expect(resolveUsJurisdictions('MP', 2026).federal).toBe(usMp2026);
      expect(resolveUsJurisdictions('AS', 2025).federal).toBe(usAs2025);
      expect(resolveUsJurisdictions('AS', 2026).federal).toBe(usAs2026);
    });

    it('populates createUs2026TaxRegistry with all 2026 plugins', () => {
      const reg = createUs2026TaxRegistry();
      expect(reg.list()).toHaveLength(us2026Plugins.length);
      expect(reg.get('us-pr', 2026)).toBe(usPr2026);
      expect(reg.get('us-pr-act60', 2026)).toBe(usPrAct602026);
      expect(reg.get('us-gu', 2026)).toBe(usGu2026);
      expect(reg.get('us-as', 2026)).toBe(usAs2026);
      expect(reg.get('us-ma', 2026)).toBe(usMa2026);
      expect(reg.get('us-dc', 2026)).toBeDefined();
    });

    it('maintains monotonicity, netIncome <= grossIncome, and indexability across all 58 jurisdictions and all 4 filing statuses', () => {
      for (const meta of US_JURISDICTIONS) {
        const resolved = resolveUsJurisdictions(meta.code, 2026);

        for (const status of ALL_FILING_STATUSES) {
          let prevTotalTax = 0n;
          for (const wages of SWEEP_INCOMES) {
            const res = computeIncomeTax({
              filingStatus: status,
              income: { wages },
              federal: resolved.federal,
              states: resolved.states,
              locals: resolved.locals,
            });
            expect(res.totalTax).toBeGreaterThanOrEqual(prevTotalTax);
            expect(res.netIncome).toBeLessThanOrEqual(res.grossIncome);
            prevTotalTax = res.totalTax;
          }
        }

        // Indexing every resolved plugin works without throwing
        const indexedFed = indexTaxPlugin(resolved.federal, 30_000n, 13, 12);
        const indexedStates = resolved.states.map((p) => indexTaxPlugin(p, 30_000n, 13, 12));
        const indexedLocals = resolved.locals.map((p) => indexTaxPlugin(p, 30_000n, 13, 12));
        const indexedRes = computeIncomeTax({
          filingStatus: 'single',
          income: { wages: 120_000_00n },
          federal: indexedFed,
          states: indexedStates,
          locals: indexedLocals,
        });
        expect(indexedRes.totalTax).toBeGreaterThan(0n);
      }
    });
  });

  describe('US Territories (GU, VI, MP, PR, AS)', () => {
    it('GU, VI, and MP match US Federal totalTax identically with zero state/local layers', () => {
      const mirrorCodes: readonly UsJurisdictionCode[] = ['GU', 'VI', 'MP'];
      const scenarios = [
        {
          filingStatus: 'single' as FilingStatus,
          income: { wages: 220_000_00n, longTermCapitalGains: 50_000_00n },
        },
        {
          filingStatus: 'marriedFilingJointly' as FilingStatus,
          income: {
            wages: 260_000_00n,
            investmentOrdinaryIncome: 25_000_00n,
            longTermCapitalGains: 100_000_00n,
          },
        },
      ];

      for (const year of [2025, 2026] as const) {
        const fedBaseline = resolveUsJurisdictions('NONE', year);
        for (const scenario of scenarios) {
          const fedRes = computeIncomeTax({ ...scenario, federal: fedBaseline.federal });
          for (const code of mirrorCodes) {
            const resolved = resolveUsJurisdictions(code, year);
            expect(resolved.states).toHaveLength(0);
            expect(resolved.locals).toHaveLength(0);
            const terrRes = computeIncomeTax({ ...scenario, federal: resolved.federal });
            expect(terrRes.totalTax).toBe(fedRes.totalTax);
            expect(terrRes.federal.payrollTotalTax).toBe(fedRes.federal.payrollTotalTax);
            expect(terrRes.federal.adjustmentTax).toBe(fedRes.federal.adjustmentTax);
          }
        }
      }

      // Mirror factory preserves behavior for minimal plugins without optional hooks
      const minimalBase: TaxJurisdictionPlugin = {
        id: 'base',
        name: 'Base',
        level: 'federal',
        taxYear: 2026,
        getRule: () => ({
          id: 'base',
          name: 'Base',
          level: 'federal',
          base: 'federalAGI',
          ordinaryBrackets: [{ floor: 0n, rate: 100_000n }],
        }),
      };
      const wrapped = createMirrorCodeTerritoryPlugin('us-test-terr', 'Test Territory', minimalBase);
      expect(wrapped.adjustTax).toBeUndefined();
      expect(wrapped.adjustTaxableIncome).toBeUndefined();
      expect(wrapped.getRule('single').id).toBe('us-test-terr');
      expect(indexTaxPlugin(wrapped, 50_000n, 13, 12).getRule('single').id).toBe('us-test-terr');
    });

    it('PR: computes PR Hacienda progressive tax, US FICA, 15% LTCG (0% Act 60), SS exemption, and 5% recapture above $500k', () => {
      // Single, $100,000 wages, 1 dependent:
      // PR exemptions: $3,500 filer + $2,500 dep = $6,000 -> taxable = $94,000
      // 0% on 9,000 = 0
      // 7% on 16,000 (9k..25k) = 1,120
      // 14% on 16,500 (25k..41.5k) = 2,310
      // 25% on 20,000 (41.5k..61.5k) = 5,000
      // 33% on 32,500 (61.5k..94k) = 10,725
      // Total PR ordinary income tax = $19,155.00
      // US FICA on $100k wages: 6.2% ($6,200) + 1.45% ($1,450) = $7,650.00
      const resolved = resolveUsJurisdictions('PR', 2026);
      expect(resolved.states).toHaveLength(0);
      expect(resolved.locals).toHaveLength(0);

      const prStd = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        dependents: 1,
        federal: resolved.federal,
      });
      expect(prStd.federal.exemptionDeduction).toBe(6_000_00n);
      expect(prStd.federal.ordinaryTaxableIncome).toBe(94_000_00n);
      expect(prStd.federal.ordinaryTax.totalTax).toBe(19_155_00n);
      expect(prStd.federal.payrollTotalTax).toBe(7_650_00n);
      expect(prStd.federal.adjustmentTax).toBe(0n);

      // PR FICA respects 2026 OASDI cap ($184,500) + 0.9% Additional Medicare over $200k
      const prFicaCap = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 220_000_00n },
        federal: usPr2026,
      });
      const fedFicaCap = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 220_000_00n },
        federal: usFederal2026,
      });
      expect(prFicaCap.federal.payrollTotalTax).toBe(fedFicaCap.federal.payrollTotalTax);

      // PR 15% flat LTCG vs Act 60 0% LTCG
      const prLtcg = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n, longTermCapitalGains: 50_000_00n },
        federal: usPr2026,
      });
      expect(prLtcg.federal.ltcgTax.totalTax).toBe(7_500_00n);

      const prAct60 = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n, longTermCapitalGains: 50_000_00n },
        federal: usPrAct602026,
      });
      expect(prAct60.federal.ltcgTax.totalTax).toBe(0n);

      // 5% gradual adjustment recapture above $500,000:
      // Single taxable = $603,500 - $3,500 = $600,000 -> 5% of $100,000 = $5,000 (below $12,195 cap)
      const prMidRecapture = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 603_500_00n },
        federal: usPr2026,
      });
      expect(prMidRecapture.federal.adjustmentTax).toBe(5_000_00n);

      // High-income Single capped at $12,195; MFJ capped at $13,350
      const prSingleCapped = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 1_000_000_00n },
        federal: usPr2026,
      });
      expect(prSingleCapped.federal.adjustmentTax).toBe(12_195_00n);

      const prMfjCapped = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 1_000_000_00n },
        federal: usPr2026,
      });
      expect(prMfjCapped.federal.adjustmentTax).toBe(13_350_00n);

      // Social Security is exempt from PR income tax
      const prSsOnly = computeIncomeTax({
        filingStatus: 'single',
        income: { socialSecurityBenefits: 40_000_00n },
        federal: usPr2026,
      });
      expect(prSsOnly.federal.ordinaryTaxableIncome).toBe(0n);
      expect(prSsOnly.totalTax).toBe(0n);
    });

    it('AS: applies American Samoa progressive brackets + US FICA with zero state layer', () => {
      const resolved = resolveUsJurisdictions('AS', 2026);
      expect(resolved.states).toHaveLength(0);
      expect(resolved.locals).toHaveLength(0);

      // Single, $50,000 wages:
      // AS std ded = $4,400 -> taxable = $45,600
      // 4% on 10,000 = 400
      // 10% on 16,250 (10k..26.25k) = 1,625
      // 15% on 19,350 (26.25k..45.6k) = 2,902.50
      // AS income tax = $4,927.50; US FICA = $3,825.00
      const asRes = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 50_000_00n },
        federal: resolved.federal,
      });
      expect(asRes.federal.deductionUsed).toBe(4_400_00n);
      expect(asRes.federal.ordinaryTax.totalTax).toBe(4_927_50n);
      expect(asRes.federal.payrollTotalTax).toBe(3_825_00n);
      expect(asRes.totalTax).toBe(8_752_50n);

      // Verify 2025 AS uses 2025 FICA wage cap ($176,100)
      const as2025Cap = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 200_000_00n },
        federal: usAs2025,
      });
      const fed2025Cap = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 200_000_00n },
        federal: usFederal2025,
      });
      expect(as2025Cap.federal.payrollTotalTax).toBe(fed2025Cap.federal.payrollTotalTax);
    });
  });

  describe('State archetypes spot checks', () => {
    it('No-tax states (AK, FL, NV, NH, SD, TN, TX, WY) produce zero state tax', () => {
      const noTaxCodes: readonly UsJurisdictionCode[] = [
        'AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WY',
      ];
      for (const code of noTaxCodes) {
        const resolved = resolveUsJurisdictions(code, 2026);
        const res = computeIncomeTax({
          filingStatus: 'single',
          income: { wages: 250_000_00n, longTermCapitalGains: 100_000_00n },
          federal: resolved.federal,
          states: resolved.states,
        });
        expect(res.states[0].totalTax).toBe(0n);
      }

      // Verify default taxYear on createNoIncomeTaxStatePlugin
      const defaultNoTax = createNoIncomeTaxStatePlugin('us-demo', 'Demo');
      expect(defaultNoTax.taxYear).toBe(2026);
      expect(defaultNoTax.index!(30_000n, 13, 12)).toBe(defaultNoTax);
    });

    it('Flat-rate states match hand-calculated liability, including IA retirement exemption and MA surtax/STCG', () => {
      // AZ: ($100,000 - $16,100 fed std ded) * 2.50% = $2,097.50
      const az = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usAz2026],
      });
      expect(az.states[0].totalTax).toBe(2_097_50n);

      // GA: ($100,000 - $12,000 std ded - $4,000 dep) * 5.19% = $4,359.60
      const ga = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        dependents: 1,
        federal: usFederal2026,
        states: [usGa2026],
      });
      expect(ga.states[0].totalTax).toBe(4_359_60n);

      // ID: ($100,000 - $16,100) * 5.30% = $4,446.70
      const id = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usId2026],
      });
      expect(id.states[0].totalTax).toBe(4_446_70n);

      // IN: ($100,000 - $1,000 filer - $1,500 dep) * 2.95% = $2,876.25
      const ind = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        dependents: 1,
        federal: usFederal2026,
        states: [usIn2026],
      });
      expect(ind.states[0].totalTax).toBe(2_876_25n);

      // IA: 3.80% flat; exempts 100% of retirement & Social Security
      const iaWages = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usIa2026],
      });
      expect(iaWages.states[0].totalTax).toBe(3_800_00n);

      const iaRetiree = computeIncomeTax({
        filingStatus: 'single',
        income: { unearnedOrdinaryIncome: 80_000_00n, socialSecurityBenefits: 30_000_00n },
        federal: usFederal2026,
        states: [usIa2026],
      });
      expect(iaRetiree.states[0].totalTax).toBe(0n);

      // KY: ($100,000 - $3,360) * 3.50% = $3,382.40
      const ky = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usKy2026],
      });
      expect(ky.states[0].totalTax).toBe(3_382_40n);

      // LA: ($100,000 - $12,500) * 3.00% = $2,625.00
      const la = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usLa2026],
      });
      expect(la.states[0].totalTax).toBe(2_625_00n);

      // MI: ($100,000 - $5,800) * 4.25% = $4,003.50
      const mi = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usMi2026],
      });
      expect(mi.states[0].totalTax).toBe(4_003_50n);

      // MS: ($100,000 - $2,300 std ded - $6,000 ex = $91,700; first $10k @ 0%, $81,700 @ 4%) = $3,268.00
      const ms = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usMs2026],
      });
      expect(ms.states[0].totalTax).toBe(3_268_00n);

      // NC: ($100,000 - $12,750) * 3.99% = $3,481.28
      const nc = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usNc2026],
      });
      expect(nc.states[0].totalTax).toBe(3_481_28n);

      // UT: ($100,000 - $16,100) * 4.50% = $3,775.50
      const ut = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usUt2026],
      });
      expect(ut.states[0].totalTax).toBe(3_775_50n);

      // MA: 5% flat + $4,400 Single exemption + 4% Fair Share surtax above $1,083,150
      const maBase = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        federal: usFederal2026,
        states: [usMa2026],
      });
      expect(maBase.states[0].totalTax).toBe(4_780_00n); // 95,600 * 5%

      const maSurtax = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 1_287_550_00n }, // taxable = 1,283,150 -> $200k above $1,083,150
        federal: usFederal2026,
        states: [usMa2026],
      });
      expect(maSurtax.states[0].adjustmentTax).toBe(8_000_00n); // $200k * 4%

      // MA 8.5% STCG rate (+3.5% differential on STCG, capped at taxableIncome)
      const maStcg = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n, shortTermCapitalGains: 20_000_00n },
        federal: usFederal2026,
        states: [usMa2026],
      });
      expect(maStcg.states[0].adjustmentTax).toBe(700_00n); // $20k * 3.5%

      // MA STCG-only where exemption reduces taxableIncome below netStcg
      const maStcgOnly = computeIncomeTax({
        filingStatus: 'single',
        income: { shortTermCapitalGains: 10_000_00n },
        federal: usFederal2026,
        states: [usMa2026],
      });
      // taxable = 5,600 -> 5% ($280) + 3.5% ($196) = $476 (8.5% of 5,600)
      expect(maStcgOnly.states[0].totalTax).toBe(476_00n);

      // MA indexing scales Fair Share surtax threshold (both default and stepped)
      const maIndexed = usMa2026.index!(100_000n, 13, 12); // +10% -> $1,191,465 threshold
      const maIndexedRes = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 1_150_000_00n }, // above 2026 threshold but below indexed threshold
        federal: usFederal2026,
        states: [maIndexed],
      });
      expect(maIndexedRes.states[0].adjustmentTax).toBe(0n);

      const maStepped = usMa2026.index!(100_000n, 13, 12, { stepIncrement: 1_000_00n });
      expect(maStepped.getRule('single').exemption?.filerExemption).toBe(4_000_00n);
    });

    it('Federal-tax-deduction states (AL, MO, OR) reduce state taxable income up to statutory cap', () => {
      const wages = 150_000_00n;
      const fedOnly = computeIncomeTax({
        filingStatus: 'single',
        income: { wages },
        federal: usFederal2026,
      });
      const fedIncomeTax =
        fedOnly.federal.ordinaryTax.totalTax +
        fedOnly.federal.ltcgTax.totalTax +
        fedOnly.federal.adjustmentTax;

      // AL: uncapped federal tax deduction ($3,000 std ded + full fed income tax)
      const al = computeIncomeTax({
        filingStatus: 'single',
        income: { wages },
        federal: usFederal2026,
        states: [usAl2026],
      });
      expect(al.states[0].deductionUsed).toBe(3_000_00n + fedIncomeTax);

      // MO: capped at $5,000 Single / $10,000 MFJ on top of federal standard deduction
      const moSingle = computeIncomeTax({
        filingStatus: 'single',
        income: { wages },
        federal: usFederal2026,
        states: [usMo2026],
      });
      expect(moSingle.states[0].deductionUsed).toBe(16_100_00n + 5_000_00n);

      const moMfj = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 250_000_00n },
        federal: usFederal2026,
        states: [usMo2026],
      });
      expect(moMfj.states[0].deductionUsed).toBe(32_200_00n + 10_000_00n);

      // OR: capped at $8,450 on top of $2,800 Single standard deduction + $256 exemption credit
      const orRes = computeIncomeTax({
        filingStatus: 'single',
        income: { wages },
        federal: usFederal2026,
        states: [usOr2026],
      });
      expect(orRes.states[0].deductionUsed).toBe(2_800_00n + 8_450_00n);
      expect(orRes.states[0].creditsApplied).toBe(256_00n);
    });

    it('LTCG-exclusion and separate-rate states (AR, HI, MT, NM, ND, SC, VT, WA, WI) tax LTCG below ordinary rates', () => {
      const ltcgStates: readonly UsJurisdictionCode[] = [
        'AR', 'HI', 'MT', 'NM', 'ND', 'SC', 'VT', 'WA', 'WI',
      ];
      for (const code of ltcgStates) {
        const resolved = resolveUsJurisdictions(code, 2026);
        const ordRes = computeIncomeTax({
          filingStatus: 'single',
          income: { wages: 200_000_00n },
          federal: resolved.federal,
          states: resolved.states,
        });
        const ltcgRes = computeIncomeTax({
          filingStatus: 'single',
          income: { wages: 100_000_00n, longTermCapitalGains: 100_000_00n },
          federal: resolved.federal,
          states: resolved.states,
        });
        if (code === 'WA') {
          // WA has $0 ordinary tax and $0 LTCG tax below $290k deduction; above $290k WA taxes LTCG
          expect(ordRes.states[0].totalTax).toBe(0n);
          expect(ltcgRes.states[0].totalTax).toBe(0n);
        } else {
          expect(ltcgRes.states[0].totalTax).toBeLessThan(ordRes.states[0].totalTax);
        }
      }

      // VT flat $5,000 LTCG exclusion edge cases (partial gain < $5k and taxable <= exclusion)
      const vtSmallGain = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 50_000_00n, longTermCapitalGains: 2_000_00n },
        federal: usFederal2026,
        states: [usVt2026],
      });
      const vtNoGain = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 50_000_00n },
        federal: usFederal2026,
        states: [usVt2026],
      });
      expect(vtSmallGain.states[0].ordinaryTaxableIncome).toBe(
        vtNoGain.states[0].ordinaryTaxableIncome
      );

      const vtFloor = computeIncomeTax({
        filingStatus: 'single',
        income: { longTermCapitalGains: 15_000_00n }, // taxable before excl = 15k - 7.4k - 5.1k = 2.5k < 5k
        federal: usFederal2026,
        states: [usVt2026],
      });
      expect(vtFloor.states[0].ordinaryTaxableIncome).toBe(0n);
    });

    it('covers special progressive state hooks (CT phase-out, DE credit, MN 1% NII surtax, NJ gross base)', () => {
      // CT linear exemption phase-out: below $30k keeps full $15k, above $45k loses it
      const ctLow = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 25_000_00n },
        federal: usFederal2026,
        states: [usCt2026],
      });
      expect(ctLow.states[0].exemptionDeduction).toBe(15_000_00n);

      const ctHigh = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 60_000_00n },
        federal: usFederal2026,
        states: [usCt2026],
      });
      expect(ctHigh.states[0].exemptionDeduction).toBe(0n);

      // DE $110 per-person credit
      const deRes = computeIncomeTax({
        filingStatus: 'marriedFilingJointly',
        income: { wages: 100_000_00n },
        dependents: 2,
        federal: usFederal2026,
        states: [usDe2026],
      });
      expect(deRes.states[0].creditsApplied).toBe(440_00n);

      // MN 1% net investment income surtax above $1,000,000
      const mnNoNii = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 1_500_000_00n },
        federal: usFederal2026,
        states: [usMn2026],
      });
      expect(mnNoNii.states[0].adjustmentTax).toBe(0n);

      const mnHighNii = computeIncomeTax({
        filingStatus: 'single',
        income: { investmentOrdinaryIncome: 200_000_00n, longTermCapitalGains: 1_000_000_00n },
        federal: usFederal2026,
        states: [usMn2026],
      });
      expect(mnHighNii.states[0].adjustmentTax).toBe(2_000_00n); // ($1.2M - $1.0M) * 1%

      // NJ uses gross base (traditional 401k does not reduce NJ gross taxable income)
      const njRes = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 100_000_00n },
        preTaxDeductions: { incomeTaxOnly: 20_000_00n },
        federal: usFederal2026,
        states: [usNj2026],
      });
      expect(njRes.states[0].baseIncome).toBe(100_000_00n);
      expect(njRes.states[0].exemptionDeduction).toBe(1_000_00n);

      // Shared helper edge cases: flatBrackets(0n), standardDeductionTable default HOH, fallback taxYear
      expect(flatBrackets(0n).single).toEqual([]);
      expect(standardDeductionTable(10_000_00n, 20_000_00n).headOfHousehold).toBe(15_000_00n);
      const fallbackYearPlugin = createStatePlugin({
        id: 'us-fallback-test',
        name: 'Fallback Test',
        taxYear: 2020,
        brackets: flatBrackets(50_000n),
        standardDeduction: 'federal',
      });
      expect(fallbackYearPlugin.getRule('single').standardDeduction).toBe(
        usFederal2026.getRule('single').standardDeduction
      );

      // Social Security subtraction clamps at 0n when taxableIncome <= taxableSocialSecurity
      const azSsClamp = computeIncomeTax({
        filingStatus: 'single',
        income: { socialSecurityBenefits: 30_000_00n },
        federal: usFederal2026,
        states: [usAz2026],
      });
      expect(azSsClamp.states[0].ordinaryTaxableIncome).toBe(0n);

      // Social Security subtraction reduces state taxable income when taxableIncome > taxableSocialSecurity
      const azWithSs = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 60_000_00n, socialSecurityBenefits: 30_000_00n },
        federal: usFederal2026,
        states: [usAz2026],
      });
      const azWithoutSs = computeIncomeTax({
        filingStatus: 'single',
        income: { wages: 60_000_00n },
        federal: usFederal2026,
        states: [usAz2026],
      });
      expect(azWithSs.states[0].totalTax).toBe(azWithoutSs.states[0].totalTax);
    });
  });
});
