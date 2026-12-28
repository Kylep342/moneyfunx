/**
 * Statutory IRS annual contribution limits for US tax-advantaged accounts
 * (401(k)/403(b)/457(b), Traditional/Roth IRA, and HSA) in pure BigInt cents.
 */

export interface UsContributionLimits {
  taxYear: number;
  /** 401(k) / 403(b) / 457(b) employee elective deferral limit (cents). */
  electiveDeferral401k: bigint;
  /** Standard age 50+ catch-up contribution (cents). */
  catchUp401k: bigint;
  /** SECURE 2.0 enhanced catch-up for ages 60-63 (cents). */
  superCatchUp401k: bigint;
  /** Total 401(k) annual additions limit (employee + employer, Section 415(c), cents). */
  totalAnnual401kAdditions: bigint;
  /** Traditional / Roth IRA base limit (cents). */
  ira: bigint;
  /** IRA age 50+ catch-up (cents). */
  iraCatchUp: bigint;
  /** HSA self-only HDHP limit (cents). */
  hsaSelfOnly: bigint;
  /** HSA family HDHP limit (cents). */
  hsaFamily: bigint;
  /** HSA age 55+ catch-up (cents). */
  hsaCatchUp: bigint;
}

/** Statutory 2025 IRS contribution limits (Notice 2024-80 & Rev. Proc. 2024-25). */
export const usContributionLimits2025: Readonly<UsContributionLimits> = Object.freeze({
  taxYear: 2025,
  electiveDeferral401k: 23_500_00n,
  catchUp401k: 7_500_00n,
  superCatchUp401k: 11_250_00n,
  totalAnnual401kAdditions: 70_000_00n,
  ira: 7_000_00n,
  iraCatchUp: 1_000_00n,
  hsaSelfOnly: 4_300_00n,
  hsaFamily: 8_550_00n,
  hsaCatchUp: 1_000_00n,
});

/** Statutory 2026 IRS contribution limits (Notice 2025-67 & Rev. Proc. 2025-19). */
export const usContributionLimits2026: Readonly<UsContributionLimits> = Object.freeze({
  taxYear: 2026,
  electiveDeferral401k: 24_500_00n,
  catchUp401k: 8_000_00n,
  superCatchUp401k: 11_250_00n,
  totalAnnual401kAdditions: 72_000_00n,
  ira: 7_500_00n,
  iraCatchUp: 1_100_00n,
  hsaSelfOnly: 4_400_00n,
  hsaFamily: 8_750_00n,
  hsaCatchUp: 1_000_00n,
});

export const usContributionLimitsByYear: Readonly<Record<number, Readonly<UsContributionLimits>>> =
  Object.freeze({
    2025: usContributionLimits2025,
    2026: usContributionLimits2026,
  });

export function getUsContributionLimits(
  taxYear: number
): Readonly<UsContributionLimits> | undefined {
  return usContributionLimitsByYear[taxYear];
}
