/**
 * Massachusetts (MA) 2026 state income tax plugin.
 * Archetype: Flat 5.00% on Federal AGI + personal/dependent exemptions +
 * 4.00% Fair Share millionaire surtax above inflation-indexed $1,083,150 threshold +
 * 3.50% short-term capital gains differential (8.50% total STCG rate).
 */

import { RATE_SCALE } from '../../../constants.js';
import {
  computePriceIndex,
  inflateAmount,
  type InflationLimitOptions,
  type InflationSchedule,
} from '../../../shared/inflation.js';
import { divideRound } from '../../../shared/primitives.js';
import { indexJurisdictionRule } from '../../../tax/indexing.js';
import type {
  FilingStatus,
  JurisdictionEvalContext,
  JurisdictionTaxRule,
  TaxJurisdictionPlugin,
} from '../../../tax/taxTypes.js';
import { subtractSocialSecurity } from './shared.js';

const MA_FLAT_RATE = 50_000n; // 5.00%
const MA_SURTAX_THRESHOLD_2026 = 1_083_150_00n;
const MA_SURTAX_RATE = 40_000n; // 4.00% Fair Share millionaire surtax
const MA_STCG_DIFFERENTIAL_RATE = 35_000n; // +3.50% over 5.00% base = 8.50% STCG rate

function makeMaPlugin(
  ruleResolver: (filingStatus: FilingStatus) => JurisdictionTaxRule,
  surtaxThreshold: bigint
): TaxJurisdictionPlugin {
  return {
    id: 'us-ma',
    name: 'Massachusetts (2026)',
    level: 'state',
    taxYear: 2026,
    getRule: ruleResolver,
    adjustTaxableIncome: subtractSocialSecurity,
    adjustTax: (
      preliminaryTax: bigint,
      taxableIncome: bigint,
      ctx: JurisdictionEvalContext
    ): bigint => {
      let extraTax = 0n;

      if (taxableIncome > surtaxThreshold) {
        extraTax += divideRound((taxableIncome - surtaxThreshold) * MA_SURTAX_RATE, RATE_SCALE);
      }

      const netStcg = ctx.capitalGainLoss.netShortTermGain;
      if (netStcg > 0n && taxableIncome > 0n) {
        const taxableStcg = netStcg < taxableIncome ? netStcg : taxableIncome;
        extraTax += divideRound(taxableStcg * MA_STCG_DIFFERENTIAL_RATE, RATE_SCALE);
      }

      return preliminaryTax + extraTax;
    },
    index: (
      inflation: InflationSchedule,
      period: number,
      periodsPerYear: number,
      options: InflationLimitOptions = {}
    ): TaxJurisdictionPlugin => {
      const { cadence = 'annual', basePeriod = 0, stepIncrement = 0n } = options;
      const priceIndex = computePriceIndex(period, inflation, periodsPerYear, {
        cadence,
        basePeriod,
      });
      const rawThreshold = inflateAmount(surtaxThreshold, priceIndex);
      const nextThreshold =
        stepIncrement > 0n ? (rawThreshold / stepIncrement) * stepIncrement : rawThreshold;

      return makeMaPlugin(
        (status) =>
          indexJurisdictionRule(ruleResolver(status), inflation, period, periodsPerYear, options),
        nextThreshold
      );
    },
  };
}

export const usMa2026: TaxJurisdictionPlugin = makeMaPlugin(
  (filingStatus: FilingStatus): JurisdictionTaxRule => ({
    id: 'us-ma',
    name: 'Massachusetts (2026)',
    level: 'state',
    taxYear: 2026,
    filingStatus,
    base: 'federalAGI',
    ordinaryBrackets: [{ floor: 0n, rate: MA_FLAT_RATE }],
    allowItemizedDeduction: false,
    exemption: {
      kind: 'deduction',
      filerExemption:
        filingStatus === 'marriedFilingJointly'
          ? 8_800_00n
          : filingStatus === 'headOfHousehold'
            ? 6_800_00n
            : 4_400_00n,
      perDependent: 1_000_00n,
    },
    ltcgMode: 'ordinary',
  }),
  MA_SURTAX_THRESHOLD_2026
);

export default usMa2026;
