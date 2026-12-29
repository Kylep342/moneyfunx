/**
 * Statutory IRS Publication 15 (Circular E) supplemental wage withholding rates
 * and Form 2210 underpayment penalty safe harbor rules in pure BigInt.
 */

import type { FilingStatus, UsWithholdingRules } from '../../../tax/taxTypes.js';

export type { UsWithholdingRules };

/** Statutory US IRS Publication 15 & Form 2210 withholding rules. */
export const usWithholdingRules: Readonly<UsWithholdingRules> = Object.freeze({
  supplementalBaseRate: 220_000n, // 22% flat up to $1,000,000
  supplementalHighRate: 370_000n, // 37% mandatory above $1,000,000
  supplementalHighThreshold: 100_000_000n, // $1,000,000.00
  safeHarborMinOwed: 100_000n, // $1,000.00 de minimis balance-due threshold
  safeHarborCurrentYearRate: 900_000n, // 90% of current-year tax
  safeHarborPriorYearBaseRate: 1_000_000n, // 100% of prior-year tax
  safeHarborPriorYearHighRate: 1_100_000n, // 110% of prior-year tax above high-AGI threshold
  safeHarborPriorYearHighAgiThreshold: Object.freeze<Record<FilingStatus, bigint>>({
    single: 15_000_000n, // $150,000.00
    marriedFilingJointly: 15_000_000n, // $150,000.00
    marriedFilingSeparately: 7_500_000n, // $75,000.00
    headOfHousehold: 15_000_000n, // $150,000.00
  }),
});
