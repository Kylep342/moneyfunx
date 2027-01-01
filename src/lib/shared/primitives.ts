/**
 * This file contains core types and mathematical primitives for pure BigInt calculations.
 */

export type RateSchedule = (period: number, balanceCents: bigint) => bigint;

export type LimitSchedule = (period: number) => bigint;

export type PaymentScheduleInput = bigint | (() => Generator<bigint, void, { period: number; balance: bigint }>);

/**
 * Performs integer division with symmetric half-away-from-zero rounding (traditional financial rounding).
 *
 * @param {bigint} numerator
 * @param {bigint} denominator
 * @returns {bigint} The rounded quotient
 */
export function divideRound(numerator: bigint, denominator: bigint): bigint {
  let num = numerator;
  let den = denominator;
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const roundingOffset = den / 2n;
  if (num < 0n) {
    return (num - roundingOffset) / den;
  }
  return (num + roundingOffset) / den;
}

/**
 * Generator function that yields a constant payment/contribution amount.
 */
export function* regularPayment(amount: bigint): Generator<bigint, void, { period: number; balance: bigint }> {
  while (true) {
    yield amount;
  }
}

/**
 * Resolves a PaymentScheduleInput into a generator creator function.
 * Ensures that calling the returned function yields a fresh, unexhausted stream.
 */
export function getPaymentStream(
  input: PaymentScheduleInput | null,
  defaultAmount: bigint
): () => Generator<bigint, void, { period: number; balance: bigint }> {
  if (input === null) {
    return () => regularPayment(defaultAmount);
  }
  if (typeof input === 'bigint') {
    return () => regularPayment(input);
  }
  return input;
}

export {
  composePaymentSchedule,
  evaluateStepSchedule,
  stepPaymentSchedule,
  stepRateSchedule,
  sumScheduleOverHorizon,
  validateScheduleEvents,
  type ScheduleEvent,
  type ScheduleEventKind,
  type ScheduleInflationConfig,
  type StepRateScheduleOptions,
  type StepScheduleOptions,
} from './schedules.js';
