/**
 * Shared pure-BigInt helpers and factories for US state & DC tax jurisdiction plugins.
 */

import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { divideRound } from '../../../shared/primitives.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  ExemptionRule,
  FederalTaxDeductionRule,
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  LtcgMode,
  TaxBase,
  TaxBracket,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';
import { getUsFederalPlugin, usFederal2026 } from '../federal/index.js';

export type FilingStatusTable<T> = Readonly<Record<FilingStatus, T>>;

export interface StatePluginSpec {
  id: string;
  name: string;
  taxYear?: number;
  base?: TaxBase;
  brackets: FilingStatusTable<readonly TaxBracket[]>;
  standardDeduction?: FilingStatusTable<bigint> | 'federal';
  allowItemizedDeduction?: boolean;
  exemption?: (status: FilingStatus) => ExemptionRule;
  federalTaxDeduction?: (status: FilingStatus) => FederalTaxDeductionRule;
  ltcgMode?: LtcgMode;
  ltcgExclusionRate?: bigint;
  ltcgBrackets?: FilingStatusTable<readonly TaxBracket[]>;
  /** Defaults to true (most US states exempt Social Security benefits). */
  exemptSocialSecurity?: boolean;
  /** When true, exempts both retirement distributions (unearnedOrdinaryIncome) and Social Security. */
  exemptRetirement?: boolean;
  /** Optional custom taxable income adjustment; overrides default Social Security/retirement handling when set. */
  adjustTaxableIncome?: (taxableIncome: bigint, ctx: JurisdictionEvalContext) => bigint;
  adjustTax?: (
    preliminaryTax: bigint,
    taxableIncome: bigint,
    ctx: JurisdictionEvalContext
  ) => bigint;
}

export function uniformStatusTable<T>(value: T): FilingStatusTable<T> {
  return {
    single: value,
    marriedFilingJointly: value,
    marriedFilingSeparately: value,
    headOfHousehold: value,
  };
}

export function flatBrackets(rate: bigint): FilingStatusTable<readonly TaxBracket[]> {
  return uniformStatusTable(rate > 0n ? [{ floor: 0n, rate }] : []);
}

export function doubleBracketsForMfj(
  singleBrackets: readonly TaxBracket[]
): FilingStatusTable<readonly TaxBracket[]> {
  const mfj = singleBrackets.map((b) => ({ floor: b.floor * 2n, rate: b.rate }));
  const hoh = singleBrackets.map((b) => ({ floor: divideRound(b.floor * 7n, 5n), rate: b.rate }));
  return {
    single: singleBrackets,
    marriedFilingJointly: mfj,
    marriedFilingSeparately: singleBrackets,
    headOfHousehold: hoh,
  };
}

export function standardDeductionTable(
  single: bigint,
  mfj: bigint,
  hoh?: bigint
): FilingStatusTable<bigint> {
  return {
    single,
    marriedFilingJointly: mfj,
    marriedFilingSeparately: single,
    headOfHousehold: hoh ?? (single + mfj) / 2n,
  };
}

export function perPersonExemption(
  singleAmount: bigint,
  dependentAmount: bigint = singleAmount,
  kind: 'deduction' | 'credit' = 'deduction'
): (status: FilingStatus) => ExemptionRule {
  return (status: FilingStatus): ExemptionRule => ({
    kind,
    filerExemption: status === 'marriedFilingJointly' ? singleAmount * 2n : singleAmount,
    perDependent: dependentAmount,
  });
}

export function subtractSocialSecurity(
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  return taxableIncome > ctx.taxableSocialSecurity
    ? taxableIncome - ctx.taxableSocialSecurity
    : 0n;
}

export function subtractRetirementAndSocialSecurity(
  taxableIncome: bigint,
  ctx: JurisdictionEvalContext
): bigint {
  const exempt = (ctx.input.income.unearnedOrdinaryIncome ?? 0n) + ctx.taxableSocialSecurity;
  return taxableIncome > exempt ? taxableIncome - exempt : 0n;
}

export function createNoIncomeTaxStatePlugin(
  id: string,
  name: string,
  taxYear = 2026
): TaxJurisdictionPlugin {
  const fullName = `${name} (${taxYear})`;
  const plugin: TaxJurisdictionPlugin = {
    id,
    name: fullName,
    level: 'state',
    taxYear,
    getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
      id,
      name: fullName,
      level: 'state',
      taxYear,
      filingStatus,
      base: 'federalAGI',
      ordinaryBrackets: [],
      allowItemizedDeduction: false,
    }),
    index: (): TaxJurisdictionPlugin => plugin,
  };
  return plugin;
}

export function createStatePlugin(spec: StatePluginSpec): TaxJurisdictionPlugin {
  const taxYear = spec.taxYear ?? 2026;
  const fullName = `${spec.name} (${taxYear})`;

  const baseGetRule = (filingStatus: FilingStatus): JurisdictionTaxRule => {
    const standardDeduction =
      spec.standardDeduction === 'federal'
        ? (getUsFederalPlugin(taxYear) ?? usFederal2026).getRule(filingStatus).standardDeduction
        : spec.standardDeduction?.[filingStatus];

    return {
      id: spec.id,
      name: fullName,
      level: 'state',
      taxYear,
      filingStatus,
      base: spec.base ?? 'federalAGI',
      ordinaryBrackets: spec.brackets[filingStatus],
      standardDeduction,
      allowItemizedDeduction: spec.allowItemizedDeduction ?? false,
      exemption: spec.exemption?.(filingStatus),
      federalTaxDeduction: spec.federalTaxDeduction?.(filingStatus),
      ltcgMode: spec.ltcgMode ?? 'ordinary',
      ltcgExclusionRate: spec.ltcgExclusionRate,
      ltcgBrackets: spec.ltcgBrackets?.[filingStatus],
    };
  };

  const adjustTaxableIncome =
    spec.adjustTaxableIncome ??
    (spec.exemptRetirement
      ? subtractRetirementAndSocialSecurity
      : spec.exemptSocialSecurity !== false
        ? subtractSocialSecurity
        : undefined);

  const makePlugin = (
    ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule
  ): TaxJurisdictionPlugin => ({
    id: spec.id,
    name: fullName,
    level: 'state',
    taxYear,
    getRule: ruleResolver,
    ...(adjustTaxableIncome ? { adjustTaxableIncome } : {}),
    ...(spec.adjustTax ? { adjustTax: spec.adjustTax } : {}),
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      makePlugin((status) =>
        indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, options)
      ),
  });

  return makePlugin(baseGetRule);
}
