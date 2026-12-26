/**
 * Pure BigInt progressive tax bracket primitives: validation, single & stacked
 * bracket taxation, marginal deltas, closed-form single-schedule gross-up, and
 * general multi-jurisdiction gross-up solver.
 */

import { RATE_SCALE } from '../constants.js';
import {
  InvalidTaxBracketsError,
  InvalidTaxInputError,
  UnsolvableGrossUpError,
} from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import type {
  BracketSlice,
  BracketTaxResult,
  GrossUpResult,
  MarginalTaxResult,
  SolvedGrossUpResult,
  TaxBracket,
} from './taxTypes.js';

/**
 * Validates that a bracket table is non-empty, starts at floor 0n, has strictly
 * increasing floors, and contains rates within [0n, RATE_SCALE].
 */
export function validateBrackets(brackets: readonly TaxBracket[]): void {
  if (brackets.length === 0) {
    throw new InvalidTaxBracketsError('Tax bracket table must contain at least one bracket.');
  }

  if (brackets[0].floor !== 0n) {
    throw new InvalidTaxBracketsError('First tax bracket must start at floor 0n.');
  }

  for (let i = 0; i < brackets.length; i++) {
    const { floor, rate } = brackets[i];
    if (i > 0 && floor <= brackets[i - 1].floor) {
      throw new InvalidTaxBracketsError(
        `Tax bracket floors must be strictly increasing (index ${i}: ${floor} <= ${brackets[i - 1].floor}).`
      );
    }
    if (rate < 0n || rate > RATE_SCALE) {
      throw new InvalidTaxBracketsError(
        `Tax bracket rate must be between 0n and RATE_SCALE (${RATE_SCALE}), got ${rate}.`
      );
    }
  }
}

/**
 * Finds the statutory marginal rate on the next cent of taxable income above `income`.
 */
function findMarginalRate(income: bigint, brackets: readonly TaxBracket[]): bigint {
  if (income <= 0n) {
    return brackets[0].rate;
  }
  let rate = brackets[0].rate;
  for (let i = 0; i < brackets.length; i++) {
    if (income >= brackets[i].floor) {
      rate = brackets[i].rate;
    } else {
      break;
    }
  }
  return rate;
}

/**
 * Computes exact progressive tax across a bracket table using BigInt cents.
 * Invariant: totalTax === slices.reduce((sum, s) => sum + s.taxInBracket, 0n).
 */
export function computeBracketTax(
  taxableIncome: bigint,
  brackets: readonly TaxBracket[]
): BracketTaxResult {
  validateBrackets(brackets);

  const clampedIncome = taxableIncome > 0n ? taxableIncome : 0n;
  const slices: BracketSlice[] = [];
  let totalTax = 0n;

  for (let i = 0; i < brackets.length; i++) {
    const floor = brackets[i].floor;
    const ceiling = i + 1 < brackets.length ? brackets[i + 1].floor : null;
    const rate = brackets[i].rate;

    let taxableInBracket = 0n;
    if (clampedIncome > floor) {
      const aboveFloor = clampedIncome - floor;
      taxableInBracket = ceiling === null
        ? aboveFloor
        : aboveFloor < ceiling - floor
          ? aboveFloor
          : ceiling - floor;
    }

    const taxInBracket = taxableInBracket > 0n
      ? divideRound(taxableInBracket * rate, RATE_SCALE)
      : 0n;

    totalTax += taxInBracket;
    slices.push({
      floor,
      ceiling,
      rate,
      taxableInBracket,
      taxInBracket,
    });
  }

  const effectiveRate = clampedIncome > 0n
    ? divideRound(totalTax * RATE_SCALE, clampedIncome)
    : 0n;
  const marginalRate = findMarginalRate(clampedIncome, brackets);

  return {
    taxableIncome: clampedIncome,
    totalTax,
    netIncome: clampedIncome - totalTax,
    effectiveRate,
    marginalRate,
    slices,
  };
}

/**
 * Computes progressive tax on `stackedIncome` sitting on top of `baseIncome`
 * over the interval [max(0n, baseIncome), max(0n, baseIncome) + max(0n, stackedIncome)).
 * Powers US federal LTCG / qualified dividend stacking above ordinary taxable income.
 */
export function computeStackedBracketTax(
  baseIncome: bigint,
  stackedIncome: bigint,
  brackets: readonly TaxBracket[]
): BracketTaxResult {
  validateBrackets(brackets);

  const base = baseIncome > 0n ? baseIncome : 0n;
  const stacked = stackedIncome > 0n ? stackedIncome : 0n;
  const top = base + stacked;

  const slices: BracketSlice[] = [];
  let totalTax = 0n;

  for (let i = 0; i < brackets.length; i++) {
    const floor = brackets[i].floor;
    const ceiling = i + 1 < brackets.length ? brackets[i + 1].floor : null;
    const rate = brackets[i].rate;

    const overlapStart = base > floor ? base : floor;
    const overlapEnd = ceiling === null ? top : top < ceiling ? top : ceiling;
    const taxableInBracket = overlapEnd > overlapStart ? overlapEnd - overlapStart : 0n;
    const taxInBracket = taxableInBracket > 0n
      ? divideRound(taxableInBracket * rate, RATE_SCALE)
      : 0n;

    totalTax += taxInBracket;
    slices.push({
      floor,
      ceiling,
      rate,
      taxableInBracket,
      taxInBracket,
    });
  }

  const effectiveRate = stacked > 0n
    ? divideRound(totalTax * RATE_SCALE, stacked)
    : 0n;
  const marginalRate = findMarginalRate(top, brackets);

  return {
    taxableIncome: stacked,
    totalTax,
    netIncome: stacked - totalTax,
    effectiveRate,
    marginalRate,
    slices,
  };
}

/**
 * Computes the exact tax change resulting from adding `deltaIncome` (positive or negative)
 * on top of `baseIncome` against a single bracket table.
 */
export function computeMarginalTax(
  baseIncome: bigint,
  deltaIncome: bigint,
  brackets: readonly TaxBracket[]
): MarginalTaxResult {
  validateBrackets(brackets);

  if (deltaIncome === 0n) {
    return { taxDelta: 0n, effectiveMarginalRate: 0n };
  }

  const before = computeBracketTax(baseIncome, brackets).totalTax;
  const after = computeBracketTax(baseIncome + deltaIncome, brackets).totalTax;
  const taxDelta = after - before;
  const effectiveMarginalRate = divideRound(taxDelta * RATE_SCALE, deltaIncome);

  return {
    taxDelta,
    effectiveMarginalRate,
  };
}

/**
 * Closed-form O(k) inverse solver finding the exact minimum gross income (in cents)
 * required to yield at least `targetNet` after tax on a single bracket table and deduction.
 */
export function grossUpForNet(
  targetNet: bigint,
  brackets: readonly TaxBracket[],
  deduction: bigint = 0n
): GrossUpResult {
  validateBrackets(brackets);

  if (targetNet < 0n) {
    throw new InvalidTaxInputError('targetNet must be non-negative.');
  }
  if (deduction < 0n) {
    throw new InvalidTaxInputError('deduction must be non-negative.');
  }

  if (targetNet === 0n) {
    return {
      grossIncome: 0n,
      tax: computeBracketTax(0n, brackets),
    };
  }

  if (targetNet <= deduction) {
    return {
      grossIncome: targetNet,
      tax: computeBracketTax(0n, brackets),
    };
  }

  let remNet = targetNet - deduction;
  let estTaxable = 0n;

  for (let i = 0; i < brackets.length && remNet > 0n; i++) {
    const floor = brackets[i].floor;
    const ceiling = i + 1 < brackets.length ? brackets[i + 1].floor : null;
    const rate = brackets[i].rate;
    const keepRate = RATE_SCALE - rate;

    if (keepRate === 0n) {
      throw new UnsolvableGrossUpError(
        `Cannot reach targetNet ${targetNet}: bracket starting at ${floor} has a 100% marginal tax rate.`
      );
    }

    if (ceiling === null) {
      estTaxable += divideRound(remNet * RATE_SCALE, keepRate);
      remNet = 0n;
    } else {
      const width = ceiling - floor;
      const bracketTax = divideRound(width * rate, RATE_SCALE);
      const maxNetInBracket = width - bracketTax;

      if (remNet <= maxNetInBracket) {
        estTaxable += divideRound(remNet * RATE_SCALE, keepRate);
        remNet = 0n;
      } else {
        estTaxable += width;
        remNet -= maxNetInBracket;
      }
    }
  }

  let gross = deduction + estTaxable;
  const netAt = (g: bigint): bigint => {
    const taxable = g > deduction ? g - deduction : 0n;
    return g - computeBracketTax(taxable, brackets).totalTax;
  };

  // Refine 1-cent boundary from rounding quantization across bracket transitions
  while (netAt(gross) < targetNet) {
    gross += 1n;
  }
  while (gross > 0n && netAt(gross - 1n) >= targetNet) {
    gross -= 1n;
  }

  const finalTaxable = gross > deduction ? gross - deduction : 0n;
  return {
    grossIncome: gross,
    tax: computeBracketTax(finalTaxable, brackets),
  };
}

/**
 * General monotonic BigInt binary search solver that finds the minimum gross income
 * (in cents) such that `gross - computeTax(gross) >= targetNet`.
 * Works with arbitrary multi-jurisdiction pipelines (Federal + State + Local + FICA + NIIT).
 */
export function solveGrossForNet(
  targetNet: bigint,
  computeTax: (grossIncome: bigint) => bigint
): SolvedGrossUpResult {
  if (targetNet < 0n) {
    throw new InvalidTaxInputError('targetNet must be non-negative.');
  }

  if (targetNet === 0n) {
    const totalTax = computeTax(0n);
    return {
      grossIncome: 0n,
      totalTax,
      netIncome: -totalTax,
    };
  }

  const netAt = (g: bigint): bigint => g - computeTax(g);

  // Check if 0n already meets targetNet (e.g., refundable credits)
  if (netAt(0n) >= targetNet) {
    const totalTax = computeTax(0n);
    return {
      grossIncome: 0n,
      totalTax,
      netIncome: -totalTax,
    };
  }

  // Exponentially expand upper bound until netAt(high) >= targetNet
  let low = 0n;
  let high = targetNet;
  let prevNet = netAt(0n);
  const maxDoublings = 64;
  let doublings = 0;

  while (netAt(high) < targetNet) {
    const currentNet = netAt(high);
    if (doublings >= maxDoublings || (doublings > 4 && currentNet <= prevNet)) {
      throw new UnsolvableGrossUpError(
        `Unable to solve gross income for targetNet ${targetNet}: effective marginal tax rate reached or exceeded 100%.`
      );
    }
    prevNet = currentNet;
    low = high;
    high *= 2n;
    doublings += 1;
  }

  // Binary search for minimal gross in (low, high]
  while (low + 1n < high) {
    const mid = low + (high - low) / 2n;
    if (netAt(mid) >= targetNet) {
      high = mid;
    } else {
      low = mid;
    }
  }

  const totalTax = computeTax(high);
  return {
    grossIncome: high,
    totalTax,
    netIncome: high - totalTax,
  };
}
