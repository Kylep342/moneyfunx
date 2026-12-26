/**
 * Pure BigInt phase-out primitives supporting linear range, IRS-style discrete step,
 * and binary cliff phase-outs.
 */

import { InvalidTaxInputError } from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import type { PhaseOutRule } from './taxTypes.js';

/**
 * Validates a phase-out rule's bounds and step parameters.
 */
export function validatePhaseOut(rule: PhaseOutRule): void {
  if (rule.mode === 'cliff') {
    if (rule.threshold < 0n) {
      throw new InvalidTaxInputError('Cliff phase-out threshold must be non-negative.');
    }
    return;
  }

  if (rule.start < 0n) {
    throw new InvalidTaxInputError('Phase-out start threshold must be non-negative.');
  }

  if (rule.mode === 'linear') {
    if (rule.end <= rule.start) {
      throw new InvalidTaxInputError('Linear phase-out end must be strictly greater than start.');
    }
    return;
  }

  if (rule.stepSize <= 0n) {
    throw new InvalidTaxInputError('Step phase-out stepSize must be strictly positive.');
  }
  if (rule.reductionPerStep < 0n) {
    throw new InvalidTaxInputError('Step phase-out reductionPerStep must be non-negative.');
  }
}

/**
 * Applies an optional linear, step-based, or cliff phase-out to a deduction, exemption,
 * or credit amount. Returns the remaining amount floored at 0n.
 */
export function applyPhaseOut(
  amount: bigint,
  basisIncome: bigint,
  rule?: PhaseOutRule
): bigint {
  if (amount < 0n) {
    throw new InvalidTaxInputError('Phase-out base amount must be non-negative.');
  }
  if (!rule || amount === 0n) {
    return amount;
  }

  validatePhaseOut(rule);

  if (rule.mode === 'cliff') {
    return basisIncome > rule.threshold ? 0n : amount;
  }

  if (basisIncome <= rule.start) {
    return amount;
  }

  if (rule.mode === 'linear') {
    if (basisIncome >= rule.end) {
      return 0n;
    }
    const excess = basisIncome - rule.start;
    const range = rule.end - rule.start;
    const reduction = divideRound(amount * excess, range);
    return reduction >= amount ? 0n : amount - reduction;
  }

  const excess = basisIncome - rule.start;
  const steps = (excess + rule.stepSize - 1n) / rule.stepSize;
  const reduction = steps * rule.reductionPerStep;
  return reduction >= amount ? 0n : amount - reduction;
}
