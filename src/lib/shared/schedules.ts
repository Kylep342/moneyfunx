/**
 * Pure BigInt step-function & ad-hoc cashflow schedule primitives.
 * Supports permanent step changes, bounded windows (e.g., sabbatical/layoff gaps),
 * recurring deltas, one-time lump sums, and composition with inflation schedules.
 */

import { InvalidScheduleEventError } from '../errors.js';
import {
  computePriceIndex,
  inflateAmount,
  stepPriceIndex,
  type InflationCadence,
  type InflationOptions,
  type InflationSchedule,
} from './inflation.js';
import { getPaymentStream, type PaymentScheduleInput, type RateSchedule } from './primitives.js';

export type ScheduleEventKind = 'set' | 'delta' | 'lumpSum';

export interface ScheduleEvent {
  /** 1-indexed period when this event takes effect (inclusive). Must be an integer >= 1. */
  startPeriod: number;
  /**
   * Optional 1-indexed inclusive end period for bounded windows (e.g., 18-month layoff:
   * startPeriod: 5, endPeriod: 22). Ignored for 'lumpSum' (applies only on startPeriod).
   * Omit for a permanent step change from startPeriod onward.
   */
  endPeriod?: number;
  /**
   * - 'set': overrides the periodic base amount while active (must be >= 0n).
   * - 'delta': adds or subtracts a recurring periodic adjustment while active (may be negative).
   * - 'lumpSum': adds (or subtracts) a one-time amount on `startPeriod` only.
   */
  kind: ScheduleEventKind;
  /** Amount in cents. Non-negative for 'set'; signed bigint allowed for 'delta' and 'lumpSum'. */
  amount: bigint;
  /** Optional human-readable label (e.g., "Inheritance", "May Raise", "18-Mo Sabbatical"). */
  label?: string;
}

export interface StepRateScheduleOptions {
  /** Minimum rate floor scaled by RATE_SCALE (defaults to `0n`). */
  minFloor?: bigint;
  /** Optional maximum rate cap scaled by RATE_SCALE (e.g., ARM lifetime cap `105_000n` = 10.5%). */
  maxCeiling?: bigint;
}

export interface ScheduleInflationConfig {
  inflation: InflationSchedule;
  periodsPerYear: number;
  cadence?: InflationCadence;
  basePeriod?: number;
}

export interface StepScheduleOptions {
  /** Initial 0-based period offset (first yielded period is `startPeriod + 1`). Defaults to `0`. */
  startPeriod?: number;
  /**
   * Lower bound clamp in cents applied to the resolved periodic amount.
   * Defaults to `0n` (prevents negative contributions/withdrawals; for debt plans callers
   * can pass `totalMinPayments` so a step-down never drops below required minimums).
   */
  minFloor?: bigint;
  /**
   * Optional inflation configuration for real-dollar ("today's dollars") event amounts.
   * When provided, event amounts are inflated by the cumulative price index at each period
   * before applying 'set', 'delta', and 'lumpSum' passes.
   */
  inflateEvents?: ScheduleInflationConfig;
}

/**
 * Validates an array of ScheduleEvent objects eagerly.
 * Throws InvalidScheduleEventError if any event has an invalid period range or negative 'set' amount.
 */
export function validateScheduleEvents(events: readonly ScheduleEvent[]): void {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!Number.isInteger(e.startPeriod) || e.startPeriod < 1) {
      throw new InvalidScheduleEventError(
        `ScheduleEvent[${i}].startPeriod must be an integer >= 1 (received ${e.startPeriod}).`
      );
    }
    if (
      e.endPeriod !== undefined &&
      (!Number.isInteger(e.endPeriod) || e.endPeriod < e.startPeriod)
    ) {
      throw new InvalidScheduleEventError(
        `ScheduleEvent[${i}].endPeriod must be an integer >= startPeriod (${e.startPeriod}) (received ${e.endPeriod}).`
      );
    }
    if (e.kind === 'set' && e.amount < 0n) {
      throw new InvalidScheduleEventError(
        `ScheduleEvent[${i}].amount must be non-negative for kind 'set' (received ${e.amount}).`
      );
    }
  }
}

function isRangeActive(event: ScheduleEvent, period: number): boolean {
  return (
    period >= event.startPeriod &&
    (event.endPeriod === undefined || period <= event.endPeriod)
  );
}

function evaluateWithOptionalIndex(
  baseAmount: bigint,
  events: readonly ScheduleEvent[],
  period: number,
  minFloor: bigint,
  priceIndex?: bigint
): bigint {
  const scale = (amt: bigint): bigint =>
    priceIndex !== undefined ? inflateAmount(amt, priceIndex) : amt;

  let resolved = baseAmount;

  // 1. 'set' pass (last active 'set' in declaration order wins)
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind === 'set' && isRangeActive(e, period)) {
      resolved = scale(e.amount);
    }
  }

  // 2. 'delta' pass (stacks all active recurring adjustments)
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind === 'delta' && isRangeActive(e, period)) {
      resolved += scale(e.amount);
    }
  }

  // 3. 'lumpSum' pass (applies on startPeriod only)
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind === 'lumpSum' && period === e.startPeriod) {
      resolved += scale(e.amount);
    }
  }

  return resolved < minFloor ? minFloor : resolved;
}

/**
 * Deterministically evaluates a base amount with step/delta/lump-sum events for a single 1-indexed period.
 */
export function evaluateStepSchedule(
  baseAmount: bigint,
  events: readonly ScheduleEvent[],
  period: number,
  minFloor: bigint = 0n
): bigint {
  return evaluateWithOptionalIndex(baseAmount, events, period, minFloor);
}

/**
 * Composes step, delta, and lump-sum events on top of any existing PaymentScheduleInput
 * (e.g., `inflationAdjustedPayment(...)` or a constant `bigint`).
 * Returns a reusable generator factory yielding a fresh stream on each invocation.
 */
export function composePaymentSchedule(
  base: PaymentScheduleInput,
  events: readonly ScheduleEvent[],
  options: StepScheduleOptions = {}
): () => Generator<bigint, void, { period: number; balance: bigint }> {
  validateScheduleEvents(events);
  const { startPeriod = 0, minFloor = 0n, inflateEvents } = options;
  const baseFactory = getPaymentStream(base, 0n);
  const inflationOptions: InflationOptions | undefined = inflateEvents
    ? {
        cadence: inflateEvents.cadence ?? 'periodic',
        basePeriod: inflateEvents.basePeriod ?? 0,
      }
    : undefined;

  return function* () {
    const inner = baseFactory();
    let period = startPeriod + 1;
    let balance = 0n;
    let priceIndex = inflateEvents
      ? computePriceIndex(
          period,
          inflateEvents.inflation,
          inflateEvents.periodsPerYear,
          inflationOptions
        )
      : undefined;

    while (true) {
      const next = inner.next({ period, balance });
      const baseVal = next.done ? 0n : next.value;
      const amount = evaluateWithOptionalIndex(
        baseVal,
        events,
        period,
        minFloor,
        priceIndex
      );
      const ctx: { period: number; balance: bigint } | undefined = yield amount;
      const nextPeriod = ctx?.period ?? period + 1;
      balance = ctx?.balance ?? 0n;

      if (inflateEvents && priceIndex !== undefined) {
        priceIndex =
          nextPeriod === period + 1
            ? stepPriceIndex(
                priceIndex,
                nextPeriod,
                inflateEvents.inflation,
                inflateEvents.periodsPerYear,
                inflationOptions
              )
            : computePriceIndex(
                nextPeriod,
                inflateEvents.inflation,
                inflateEvents.periodsPerYear,
                inflationOptions
              );
      }

      period = nextPeriod;
    }
  };
}

/**
 * Creates a reusable PaymentScheduleInput generator factory from a constant base amount
 * and a list of step/delta/lump-sum schedule events.
 */
export function stepPaymentSchedule(
  baseAmount: bigint,
  events: readonly ScheduleEvent[],
  options: StepScheduleOptions = {}
): () => Generator<bigint, void, { period: number; balance: bigint }> {
  return composePaymentSchedule(baseAmount, events, options);
}

/**
 * Creates a declarative pure-BigInt `RateSchedule` from a base annual rate (scaled by RATE_SCALE)
 * and a list of step/delta schedule events (e.g., 0% intro APR -> 24.99%, ARM rate resets with
 * lifetime cap, refinance rate drops, or equity-to-bond retirement return glidepaths).
 */
export function stepRateSchedule(
  baseRate: bigint,
  events: readonly ScheduleEvent[],
  options: StepRateScheduleOptions = {}
): RateSchedule {
  validateScheduleEvents(events);
  const { minFloor = 0n, maxCeiling } = options;
  if (maxCeiling !== undefined && maxCeiling < minFloor) {
    throw new InvalidScheduleEventError(
      `maxCeiling (${maxCeiling}) must be >= minFloor (${minFloor}).`
    );
  }
  return (period: number): bigint => {
    const resolved = evaluateStepSchedule(baseRate, events, period, minFloor);
    return maxCeiling !== undefined && resolved > maxCeiling ? maxCeiling : resolved;
  };
}

/**
 * Runs a fresh stream from `schedule` across `numPeriods` periods
 * (`startPeriod + 1 .. startPeriod + numPeriods`) and returns the exact BigInt sum.
 * Note: if `schedule` is a stateful generator factory created with a custom `startPeriod`,
 * pass the matching `startPeriod` here so period numbering aligns.
 */
export function sumScheduleOverHorizon(
  schedule: PaymentScheduleInput,
  numPeriods: number,
  startPeriod: number = 0
): bigint {
  if (!Number.isInteger(numPeriods) || numPeriods < 0) {
    throw new InvalidScheduleEventError(
      `numPeriods must be a non-negative integer (received ${numPeriods}).`
    );
  }
  if (numPeriods === 0) {
    return 0n;
  }

  const stream = getPaymentStream(schedule, 0n)();
  let total = 0n;
  for (let i = 0; i < numPeriods; i++) {
    const period = startPeriod + i + 1;
    const next = stream.next({ period, balance: 0n });
    total += next.done ? 0n : next.value;
  }
  return total;
}
