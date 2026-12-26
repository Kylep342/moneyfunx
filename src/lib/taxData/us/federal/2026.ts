/**
 * US Federal 2026 tax year parameters (IRS Rev. Proc. 2025-32 brackets,
 * standard deductions, LTCG thresholds; SSA 2026 OASDI cap $184,500).
 */

import { createUsFederalPlugin } from './shared.js';

export const usFederal2026 = createUsFederalPlugin({
  taxYear: 2026,
  socialSecurityWageBaseCap: 184_500_00n,
  standardDeductions: {
    single: 16_100_00n,
    marriedFilingJointly: 32_200_00n,
    marriedFilingSeparately: 16_100_00n,
    headOfHousehold: 24_150_00n,
  },
  ordinaryBrackets: {
    single: [
      { floor: 0n, rate: 100_000n },
      { floor: 12_400_00n, rate: 120_000n },
      { floor: 50_400_00n, rate: 220_000n },
      { floor: 105_700_00n, rate: 240_000n },
      { floor: 201_775_00n, rate: 320_000n },
      { floor: 256_225_00n, rate: 350_000n },
      { floor: 640_600_00n, rate: 370_000n },
    ],
    marriedFilingJointly: [
      { floor: 0n, rate: 100_000n },
      { floor: 24_800_00n, rate: 120_000n },
      { floor: 100_800_00n, rate: 220_000n },
      { floor: 211_400_00n, rate: 240_000n },
      { floor: 403_550_00n, rate: 320_000n },
      { floor: 512_450_00n, rate: 350_000n },
      { floor: 768_700_00n, rate: 370_000n },
    ],
    marriedFilingSeparately: [
      { floor: 0n, rate: 100_000n },
      { floor: 12_400_00n, rate: 120_000n },
      { floor: 50_400_00n, rate: 220_000n },
      { floor: 105_700_00n, rate: 240_000n },
      { floor: 201_775_00n, rate: 320_000n },
      { floor: 256_225_00n, rate: 350_000n },
      { floor: 384_350_00n, rate: 370_000n },
    ],
    headOfHousehold: [
      { floor: 0n, rate: 100_000n },
      { floor: 17_700_00n, rate: 120_000n },
      { floor: 67_450_00n, rate: 220_000n },
      { floor: 105_700_00n, rate: 240_000n },
      { floor: 201_775_00n, rate: 320_000n },
      { floor: 256_200_00n, rate: 350_000n },
      { floor: 640_600_00n, rate: 370_000n },
    ],
  },
  ltcgBrackets: {
    single: [
      { floor: 0n, rate: 0n },
      { floor: 49_450_00n, rate: 150_000n },
      { floor: 545_500_00n, rate: 200_000n },
    ],
    marriedFilingJointly: [
      { floor: 0n, rate: 0n },
      { floor: 98_900_00n, rate: 150_000n },
      { floor: 613_700_00n, rate: 200_000n },
    ],
    marriedFilingSeparately: [
      { floor: 0n, rate: 0n },
      { floor: 49_450_00n, rate: 150_000n },
      { floor: 306_850_00n, rate: 200_000n },
    ],
    headOfHousehold: [
      { floor: 0n, rate: 0n },
      { floor: 66_300_00n, rate: 150_000n },
      { floor: 578_100_00n, rate: 200_000n },
    ],
  },
  qbi: {
    thresholds: {
      single: 201_750_00n,
      marriedFilingJointly: 403_500_00n,
      marriedFilingSeparately: 201_775_00n,
      headOfHousehold: 201_750_00n,
    },
    phaseOutRanges: {
      single: 75_000_00n,
      marriedFilingJointly: 150_000_00n,
      marriedFilingSeparately: 75_000_00n,
      headOfHousehold: 75_000_00n,
    },
  },
  amt: {
    exemptions: {
      single: 90_100_00n,
      marriedFilingJointly: 140_200_00n,
      marriedFilingSeparately: 70_100_00n,
      headOfHousehold: 90_100_00n,
    },
    phaseOutStarts: {
      single: 500_000_00n,
      marriedFilingJointly: 1_000_000_00n,
      marriedFilingSeparately: 500_000_00n,
      headOfHousehold: 500_000_00n,
    },
    phaseOutRate: 500_000n, // 50% under OBBBA starting 2026
    rate28Breakpoints: {
      single: 244_500_00n,
      marriedFilingJointly: 244_500_00n,
      marriedFilingSeparately: 122_250_00n,
      headOfHousehold: 244_500_00n,
    },
  },
});

export default usFederal2026;
