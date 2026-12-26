/**
 * Pure BigInt payroll / FICA tax computation supporting wage base caps and
 * high-earner additional surtax thresholds.
 */

import { RATE_SCALE } from '../constants.js';
import { InvalidTaxInputError } from '../errors.js';
import { divideRound } from '../shared/primitives.js';
import type { PayrollTaxBreakdown, PayrollTaxRule } from './taxTypes.js';

/**
 * Computes payroll taxes (e.g., Social Security OASDI, Medicare, Additional Medicare)
 * on FICA-taxable earned wages.
 */
export function computePayrollTax(
  taxableWages: bigint,
  rules: readonly PayrollTaxRule[]
): PayrollTaxBreakdown[] {
  if (taxableWages < 0n) {
    throw new InvalidTaxInputError('taxableWages must be non-negative.');
  }

  return rules.map((rule) => {
    if (rule.rate < 0n || rule.rate > RATE_SCALE) {
      throw new InvalidTaxInputError(
        `Payroll tax rate for ${rule.id} must be between 0n and RATE_SCALE.`
      );
    }
    if (rule.wageBaseCap !== undefined && rule.wageBaseCap < 0n) {
      throw new InvalidTaxInputError(`Payroll wageBaseCap for ${rule.id} must be non-negative.`);
    }
    if (
      rule.additionalRate !== undefined &&
      (rule.additionalRate < 0n || rule.additionalRate > RATE_SCALE)
    ) {
      throw new InvalidTaxInputError(
        `Payroll additionalRate for ${rule.id} must be between 0n and RATE_SCALE.`
      );
    }
    if (rule.additionalThreshold !== undefined && rule.additionalThreshold < 0n) {
      throw new InvalidTaxInputError(
        `Payroll additionalThreshold for ${rule.id} must be non-negative.`
      );
    }

    const baseWages = rule.wageBaseCap !== undefined && taxableWages > rule.wageBaseCap
      ? rule.wageBaseCap
      : taxableWages;
    const baseTax = baseWages > 0n
      ? divideRound(baseWages * rule.rate, RATE_SCALE)
      : 0n;

    let additionalTax = 0n;
    if (
      rule.additionalRate !== undefined &&
      rule.additionalThreshold !== undefined &&
      taxableWages > rule.additionalThreshold
    ) {
      additionalTax = divideRound(
        (taxableWages - rule.additionalThreshold) * rule.additionalRate,
        RATE_SCALE
      );
    }

    return {
      id: rule.id,
      name: rule.name,
      taxableWages: baseWages,
      baseTax,
      additionalTax,
      totalTax: baseTax + additionalTax,
    };
  });
}
