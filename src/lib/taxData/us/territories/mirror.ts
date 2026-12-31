/**
 * Shared factory for US Mirror-Code territories (Guam, U.S. Virgin Islands,
 * Northern Mariana Islands). Bona fide residents file a single territorial return
 * mirroring the US Internal Revenue Code (identical brackets, standard deduction,
 * LTCG brackets, FICA/SE payroll taxes, NIIT, and AMT) with no state layer on top.
 */

import type { InflationLimitOptions, InflationSchedule } from '../../../shared/inflation.js';
import { indexTaxPlugin } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionTaxRule,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';

export function createMirrorCodeTerritoryPlugin(
  id: string,
  name: string,
  baseFederalPlugin: TaxJurisdictionPlugin
): TaxJurisdictionPlugin {
  const wrap = (inner: TaxJurisdictionPlugin): TaxJurisdictionPlugin => ({
    id,
    name,
    level: 'federal',
    taxYear: inner.taxYear,
    getRule: (filingStatus: FilingStatus): JurisdictionTaxRule => ({
      ...inner.getRule(filingStatus),
      id,
      name,
    }),
    ...(inner.adjustTaxableIncome ? { adjustTaxableIncome: inner.adjustTaxableIncome } : {}),
    ...(inner.adjustTax ? { adjustTax: inner.adjustTax } : {}),
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options?: InflationLimitOptions
    ): TaxJurisdictionPlugin =>
      wrap(indexTaxPlugin(inner, inflation, period, periodsPerYear, options)),
  });

  return wrap(baseFederalPlugin);
}
