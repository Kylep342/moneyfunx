/**
 * Bridge adapters connecting the pure BigInt tax engine (`src/lib/tax/`) to
 * retirement withdrawal and drawdown simulations (`src/lib/investment/withdrawals.ts`).
 *
 * Supports:
 * - Single-schedule progressive withdrawals (`createScheduleWithdrawalTax`)
 * - Full multi-jurisdiction Federal + State + Local withdrawals with per-account
 *   tax treatments (Traditional ordinary, Taxable brokerage LTCG + cost basis, Roth tax-exempt)
 *   and optional annual inflation indexing (`createIncomeTaxWithdrawalModel`)
 * - Both 'annualized' (smooth monthly withholding) and 'ytd' (exact calendar-year bracket filling) modes
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxInputError } from '../errors.js';
import type {
  ProgressiveWithdrawalTax,
  WithdrawalTaxContext,
} from '../investment/withdrawalTypes.js';
import type { InflationLimitOptions, InflationSchedule } from '../shared/inflation.js';
import { divideRound } from '../shared/primitives.js';
import { computeBracketTax } from './brackets.js';
import { computeIncomeTax } from './incomeTax.js';
import { indexJurisdictionRule, indexTaxPlugin, indexTaxSchedule } from './indexing.js';
import type {
  IncomeBreakdownInput,
  IncomeTaxInput,
  JurisdictionTaxRule,
  TaxJurisdictionPlugin,
  TaxSchedule,
} from './taxTypes.js';

export type WithdrawalTaxAccountingMode = 'annualized' | 'ytd';

export interface ScheduleWithdrawalTaxOptions {
  /**
   * 'annualized' (default): projects period withdrawals to an annual rate for smooth monthly tax.
   * 'ytd': accumulates gross withdrawals across each tax year so 12 monthly taxes sum exactly to annual tax.
   */
  mode?: WithdrawalTaxAccountingMode;
  /** Optional annual inflation schedule to index brackets & standard deduction across multi-decade retirements. */
  inflation?: InflationSchedule;
  inflationOptions?: InflationLimitOptions;
}

export type AccountTaxTreatment =
  | { kind: 'ordinary' }
  | {
      kind: 'ltcg';
      /**
       * Fraction of each withdrawal representing taxable capital gains (scaled by RATE_SCALE).
       * Defaults to RATE_SCALE (100% gain); e.g., 600_000n means 60% gain / 40% tax-free cost basis.
       */
      gainRatio?: bigint;
    }
  | { kind: 'taxExempt' };

export interface IncomeTaxWithdrawalConfig {
  /** Base multi-jurisdiction tax input (filingStatus, federal, states, locals, deductions, other baseline income). */
  baseInput: Omit<IncomeTaxInput, 'income'> & {
    /** Optional baseline annual non-portfolio income (e.g., pension, Social Security, part-time wages). */
    baselineAnnualIncome?: IncomeBreakdownInput;
  };
  /**
   * Per-instrument tax treatment keyed by instrument id.
   * Instruments not listed default to `{ kind: 'ordinary' }` (Traditional 401k/IRA).
   */
  accountTreatments?: Record<string, AccountTaxTreatment>;
  /** Accounting mode: 'annualized' (default) or 'ytd'. */
  mode?: WithdrawalTaxAccountingMode;
  /** Optional inflation schedule for indexing federal/state/local rules across retirement years. */
  inflation?: InflationSchedule;
  inflationOptions?: InflationLimitOptions;
}

function isTaxPlugin(
  item: JurisdictionTaxRule | TaxJurisdictionPlugin
): item is TaxJurisdictionPlugin {
  return typeof (item as TaxJurisdictionPlugin).getRule === 'function';
}

function indexRuleOrPlugin(
  item: JurisdictionTaxRule | TaxJurisdictionPlugin,
  inflation: InflationSchedule,
  period: number,
  periodsPerYear: number,
  options?: InflationLimitOptions
): JurisdictionTaxRule | TaxJurisdictionPlugin {
  return isTaxPlugin(item)
    ? indexTaxPlugin(item, inflation, period, periodsPerYear, options)
    : indexJurisdictionRule(item, inflation, period, periodsPerYear, options);
}

function addAccountWithdrawalToIncome(
  target: IncomeBreakdownInput,
  amount: bigint,
  treatment: AccountTaxTreatment
): void {
  if (amount <= 0n) {
    return;
  }

  if (treatment.kind === 'taxExempt') {
    target.taxExemptIncome = (target.taxExemptIncome ?? 0n) + amount;
    return;
  }

  if (treatment.kind === 'ltcg') {
    const gainRatio = treatment.gainRatio ?? RATE_SCALE;
    if (gainRatio < 0n || gainRatio > RATE_SCALE) {
      throw new InvalidTaxInputError('Account gainRatio must be between 0n and RATE_SCALE.');
    }
    const gain = gainRatio === RATE_SCALE
      ? amount
      : divideRound(amount * gainRatio, RATE_SCALE);
    const basis = amount - gain;
    target.longTermCapitalGains = (target.longTermCapitalGains ?? 0n) + gain;
    target.taxExemptIncome = (target.taxExemptIncome ?? 0n) + basis;
    return;
  }

  target.unearnedOrdinaryIncome = (target.unearnedOrdinaryIncome ?? 0n) + amount;
}

/**
 * Creates a ProgressiveWithdrawalTax model backed by a single progressive TaxSchedule
 * (brackets + optional standardDeduction), with optional inflation indexing.
 */
export function createScheduleWithdrawalTax(
  schedule: TaxSchedule,
  options: ScheduleWithdrawalTaxOptions = {}
): ProgressiveWithdrawalTax {
  const { mode = 'annualized', inflation, inflationOptions } = options;

  const evalAnnualTax = (annualGross: bigint, ctx: WithdrawalTaxContext): bigint => {
    const activeSchedule = inflation
      ? indexTaxSchedule(schedule, inflation, ctx.period, ctx.periodsPerYear, inflationOptions)
      : schedule;
    const ded = activeSchedule.standardDeduction ?? 0n;
    const taxable = annualGross > ded ? annualGross - ded : 0n;
    return computeBracketTax(taxable, activeSchedule.brackets).totalTax;
  };

  return {
    computeTax(grossAmount: bigint, ctx: WithdrawalTaxContext): bigint {
      if (grossAmount <= 0n) {
        return 0n;
      }

      if (mode === 'ytd') {
        const totalYtdTax = evalAnnualTax(ctx.ytdGrossSoFar + grossAmount, ctx);
        const incremental = totalYtdTax - ctx.ytdTaxSoFar;
        return incremental > 0n ? incremental : 0n;
      }

      const ppy = BigInt(ctx.periodsPerYear);
      const totalPeriodAnnualGross = (ctx.periodGrossSoFar + grossAmount) * ppy;
      const totalPeriodTax = divideRound(evalAnnualTax(totalPeriodAnnualGross, ctx), ppy);
      const incremental = totalPeriodTax - ctx.periodTaxSoFar;
      return incremental > 0n ? incremental : 0n;
    },
  };
}

/**
 * Creates a ProgressiveWithdrawalTax model backed by the full multi-jurisdiction
 * `computeIncomeTax` engine (Federal + State + Local plugins, per-account Traditional /
 * Taxable LTCG / Roth treatments, baseline non-portfolio income, and optional inflation indexing).
 */
export function createIncomeTaxWithdrawalModel(
  config: IncomeTaxWithdrawalConfig
): ProgressiveWithdrawalTax {
  const {
    baseInput,
    accountTreatments = {},
    mode = 'annualized',
    inflation,
    inflationOptions,
  } = config;
  const { baselineAnnualIncome, ...taxInputRest } = baseInput;

  const getTreatment = (instrumentId: string): AccountTaxTreatment =>
    accountTreatments[instrumentId] ?? { kind: 'ordinary' };

  const evaluateAnnualTax = (
    withdrawalsByInstrument: Readonly<Record<string, bigint>>,
    addedInstrumentId: string,
    addedAnnualAmount: bigint,
    ctx: WithdrawalTaxContext,
    multiplier: bigint
  ): bigint => {
    const income: IncomeBreakdownInput = {
      ...(baselineAnnualIncome ?? {}),
    };

    for (const [id, amt] of Object.entries(withdrawalsByInstrument)) {
      addAccountWithdrawalToIncome(income, amt * multiplier, getTreatment(id));
    }
    addAccountWithdrawalToIncome(income, addedAnnualAmount, getTreatment(addedInstrumentId));

    const federal = inflation
      ? indexRuleOrPlugin(
          taxInputRest.federal,
          inflation,
          ctx.period,
          ctx.periodsPerYear,
          inflationOptions
        )
      : taxInputRest.federal;
    const states = inflation && taxInputRest.states
      ? taxInputRest.states.map((s) =>
          indexRuleOrPlugin(s, inflation, ctx.period, ctx.periodsPerYear, inflationOptions)
        )
      : taxInputRest.states;
    const locals = inflation && taxInputRest.locals
      ? taxInputRest.locals.map((l) =>
          indexRuleOrPlugin(l, inflation, ctx.period, ctx.periodsPerYear, inflationOptions)
        )
      : taxInputRest.locals;

    const fullInput: IncomeTaxInput = {
      ...taxInputRest,
      federal,
      states,
      locals,
      income,
    };

    return computeIncomeTax(fullInput).totalTax;
  };

  return {
    computeTax(grossAmount: bigint, ctx: WithdrawalTaxContext): bigint {
      if (grossAmount <= 0n) {
        return 0n;
      }

      if (mode === 'ytd') {
        const baselineTax = baselineAnnualIncome
          ? evaluateAnnualTax({}, ctx.instrument.id, 0n, ctx, 1n)
          : 0n;
        const totalAnnualTax = evaluateAnnualTax(
          ctx.ytdWithdrawalsByInstrument,
          ctx.instrument.id,
          grossAmount,
          ctx,
          1n
        );
        const withdrawalAttributedTax = totalAnnualTax - baselineTax;
        const incremental = withdrawalAttributedTax - ctx.ytdTaxSoFar;
        return incremental > 0n ? incremental : 0n;
      }

      const ppy = BigInt(ctx.periodsPerYear);
      const baselineTax = baselineAnnualIncome
        ? evaluateAnnualTax({}, ctx.instrument.id, 0n, ctx, ppy)
        : 0n;
      const totalAnnualTax = evaluateAnnualTax(
        ctx.periodWithdrawalsByInstrument,
        ctx.instrument.id,
        grossAmount * ppy,
        ctx,
        ppy
      );
      const periodTax = divideRound(totalAnnualTax - baselineTax, ppy);
      const incremental = periodTax - ctx.periodTaxSoFar;
      return incremental > 0n ? incremental : 0n;
    },
  };
}
