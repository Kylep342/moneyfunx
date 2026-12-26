import type { Instrument } from './instrument.js';

export type WithdrawalRecord = {
  period: number;
  withdrawal: bigint;
  netAmount: bigint;
  growth: bigint;
  currentBalance: bigint;
};

export type WithdrawalSchedule = {
  lifetimeGrowth: bigint;
  lifetimeWithdrawal: bigint;
  amortizationSchedule: WithdrawalRecord[];
};

export type InstrumentsWithdrawalSchedule = Record<string, WithdrawalSchedule> & {
  totals: WithdrawalSchedule;
};

export type InstrumentBalances = Record<string, bigint>;

/**
 * Contextual state supplied to a ProgressiveWithdrawalTax model for each
 * instrument withdrawal step within a drawdown simulation.
 */
export interface WithdrawalTaxContext {
  /** 1-based global period index (startPeriod + elapsed + 1). */
  period: number;
  /** Accrual/distribution periods per year for the instrument (e.g., 12 for monthly). */
  periodsPerYear: number;
  /** The instrument currently being drawn down. */
  instrument: Instrument;
  /** Cumulative gross withdrawals already taken earlier in this period across prior instruments. */
  periodGrossSoFar: bigint;
  /** Cumulative tax already accrued earlier in this period across prior instruments. */
  periodTaxSoFar: bigint;
  /** Gross withdrawals already taken earlier in this period, keyed by instrument id. */
  periodWithdrawalsByInstrument: Readonly<Record<string, bigint>>;
  /** Cumulative gross withdrawals already taken earlier in the current tax year. */
  ytdGrossSoFar: bigint;
  /** Cumulative tax already accrued earlier in the current tax year. */
  ytdTaxSoFar: bigint;
  /** Gross withdrawals already taken earlier in the current tax year, keyed by instrument id. */
  ytdWithdrawalsByInstrument: Readonly<Record<string, bigint>>;
}

/**
 * Pure BigInt progressive tax model pluggable into withdrawal and drawdown simulations.
 */
export interface ProgressiveWithdrawalTax {
  /** Computes exact tax owed (in cents) on withdrawing `grossAmount` in the given context. */
  computeTax(grossAmount: bigint, ctx: WithdrawalTaxContext): bigint;
  /**
   * Optional custom gross-up solver returning minimum gross cents to net at least `targetNet`.
   * When omitted, `drawdownInstruments` uses `solveGrossForNet(targetNet, g => computeTax(g, ctx))`.
   */
  grossUp?(targetNet: bigint, ctx: WithdrawalTaxContext): bigint;
}

/**
 * Either a simplified flat float tax rate (e.g., 0.15 for 15%) or a pure-BigInt
 * ProgressiveWithdrawalTax model.
 */
export type WithdrawalTaxModel = number | ProgressiveWithdrawalTax;
