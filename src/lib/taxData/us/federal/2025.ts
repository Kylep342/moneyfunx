/**
 * US Federal 2025 tax year parameters (IRS Rev. Proc. 2024-40 brackets/LTCG,
 * OBBBA 2025 standard deductions, SSA 2025 OASDI cap $176,100).
 */

import { createUsFederalPlugin } from './shared.js';

export const usFederal2025 = createUsFederalPlugin({
  taxYear: 2025,
  socialSecurityWageBaseCap: 176_100_00n,
  standardDeductions: {
    single: 15_750_00n,
    marriedFilingJointly: 31_500_00n,
    marriedFilingSeparately: 15_750_00n,
    headOfHousehold: 23_625_00n,
  },
  ordinaryBrackets: {
    single: [
      { floor: 0n, rate: 100_000n },
      { floor: 11_925_00n, rate: 120_000n },
      { floor: 48_475_00n, rate: 220_000n },
      { floor: 103_350_00n, rate: 240_000n },
      { floor: 197_300_00n, rate: 320_000n },
      { floor: 250_525_00n, rate: 350_000n },
      { floor: 626_350_00n, rate: 370_000n },
    ],
    marriedFilingJointly: [
      { floor: 0n, rate: 100_000n },
      { floor: 23_850_00n, rate: 120_000n },
      { floor: 96_950_00n, rate: 220_000n },
      { floor: 206_700_00n, rate: 240_000n },
      { floor: 394_600_00n, rate: 320_000n },
      { floor: 501_050_00n, rate: 350_000n },
      { floor: 751_600_00n, rate: 370_000n },
    ],
    marriedFilingSeparately: [
      { floor: 0n, rate: 100_000n },
      { floor: 11_925_00n, rate: 120_000n },
      { floor: 48_475_00n, rate: 220_000n },
      { floor: 103_350_00n, rate: 240_000n },
      { floor: 197_300_00n, rate: 320_000n },
      { floor: 250_525_00n, rate: 350_000n },
      { floor: 375_800_00n, rate: 370_000n },
    ],
    headOfHousehold: [
      { floor: 0n, rate: 100_000n },
      { floor: 17_000_00n, rate: 120_000n },
      { floor: 64_850_00n, rate: 220_000n },
      { floor: 103_350_00n, rate: 240_000n },
      { floor: 197_300_00n, rate: 320_000n },
      { floor: 250_500_00n, rate: 350_000n },
      { floor: 626_350_00n, rate: 370_000n },
    ],
  },
  ltcgBrackets: {
    single: [
      { floor: 0n, rate: 0n },
      { floor: 48_350_00n, rate: 150_000n },
      { floor: 533_400_00n, rate: 200_000n },
    ],
    marriedFilingJointly: [
      { floor: 0n, rate: 0n },
      { floor: 96_700_00n, rate: 150_000n },
      { floor: 600_050_00n, rate: 200_000n },
    ],
    marriedFilingSeparately: [
      { floor: 0n, rate: 0n },
      { floor: 48_350_00n, rate: 150_000n },
      { floor: 300_000_00n, rate: 200_000n },
    ],
    headOfHousehold: [
      { floor: 0n, rate: 0n },
      { floor: 64_750_00n, rate: 150_000n },
      { floor: 566_700_00n, rate: 200_000n },
    ],
  },
  qbi: {
    thresholds: {
      single: 197_300_00n,
      marriedFilingJointly: 394_600_00n,
      marriedFilingSeparately: 197_300_00n,
      headOfHousehold: 197_300_00n,
    },
    phaseOutRanges: {
      single: 50_000_00n,
      marriedFilingJointly: 100_000_00n,
      marriedFilingSeparately: 50_000_00n,
      headOfHousehold: 50_000_00n,
    },
  },
  amt: {
    exemptions: {
      single: 88_100_00n,
      marriedFilingJointly: 137_000_00n,
      marriedFilingSeparately: 68_500_00n,
      headOfHousehold: 88_100_00n,
    },
    phaseOutStarts: {
      single: 626_350_00n,
      marriedFilingJointly: 1_252_700_00n,
      marriedFilingSeparately: 626_350_00n,
      headOfHousehold: 626_350_00n,
    },
    phaseOutRate: 250_000n, // 25% pre-OBBBA
    rate28Breakpoints: {
      single: 239_100_00n,
      marriedFilingJointly: 239_100_00n,
      marriedFilingSeparately: 119_550_00n,
      headOfHousehold: 239_100_00n,
    },
  },
});

export default usFederal2025;
