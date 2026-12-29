import type { TaxJurisdictionPlugin } from '../../../tax/taxTypes.js';
import { usFederal2025 } from './2025.js';
import { usFederal2026 } from './2026.js';

export { usFederal2025 } from './2025.js';
export { usFederal2026 } from './2026.js';
export {
  getUsContributionLimits,
  usContributionLimits2025,
  usContributionLimits2026,
  usContributionLimitsByYear,
  type UsContributionLimits,
} from './limits.js';
export { usWithholdingRules, type UsWithholdingRules } from './withholdingRules.js';
export { createUsFederalPlugin, type UsFederalYearData } from './shared.js';

export const usFederalPlugins: Record<number, TaxJurisdictionPlugin> = {
  2025: usFederal2025,
  2026: usFederal2026,
};

export function getUsFederalPlugin(taxYear: number): TaxJurisdictionPlugin | undefined {
  return usFederalPlugins[taxYear];
}
