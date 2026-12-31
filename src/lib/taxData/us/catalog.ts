/**
 * Unified US jurisdiction catalog & resolver covering Federal-only, all 50 US states,
 * Washington DC, New York City (NY + NYC), and all 5 US territories (PR, GU, VI, MP, AS).
 */

import type { TaxJurisdictionPlugin } from '../../tax/taxTypes.js';
import { getUsFederalPlugin, usFederal2026 } from './federal/index.js';
import { usAk2026 } from './states/ak.js';
import { usAl2026 } from './states/al.js';
import { usAr2026 } from './states/ar.js';
import { usAz2026 } from './states/az.js';
import { usCa2026 } from './states/ca.js';
import { usCo2026 } from './states/co.js';
import { usCt2026 } from './states/ct.js';
import { usDc2026 } from './states/dc.js';
import { usDe2026 } from './states/de.js';
import { usFl2026 } from './states/fl.js';
import { usGa2026 } from './states/ga.js';
import { usHi2026 } from './states/hi.js';
import { usIa2026 } from './states/ia.js';
import { usId2026 } from './states/id.js';
import { usIl2025, usIl2026 } from './states/il.js';
import { usIn2026 } from './states/in.js';
import { usKs2026 } from './states/ks.js';
import { usKy2026 } from './states/ky.js';
import { usLa2026 } from './states/la.js';
import { usMa2026 } from './states/ma.js';
import { usMd2026 } from './states/md.js';
import { usMe2026 } from './states/me.js';
import { usMi2026 } from './states/mi.js';
import { usMn2026 } from './states/mn.js';
import { usMo2026 } from './states/mo.js';
import { usMs2026 } from './states/ms.js';
import { usMt2026 } from './states/mt.js';
import { usNc2026 } from './states/nc.js';
import { usNd2026 } from './states/nd.js';
import { usNe2026 } from './states/ne.js';
import { usNh2026 } from './states/nh.js';
import { usNj2026 } from './states/nj.js';
import { usNm2026 } from './states/nm.js';
import { usNv2026 } from './states/nv.js';
import { usNy2026, usNyNyc2026 } from './states/ny.js';
import { usOh2026 } from './states/oh.js';
import { usOk2026 } from './states/ok.js';
import { usOr2026 } from './states/or.js';
import { usPa2026 } from './states/pa.js';
import { usRi2026 } from './states/ri.js';
import { usSc2026 } from './states/sc.js';
import { usSd2026 } from './states/sd.js';
import { usTn2026 } from './states/tn.js';
import { usTx2026 } from './states/tx.js';
import { usUt2026 } from './states/ut.js';
import { usVa2026 } from './states/va.js';
import { usVt2026 } from './states/vt.js';
import { usWa2026 } from './states/wa.js';
import { usWi2026 } from './states/wi.js';
import { usWv2026 } from './states/wv.js';
import { usWy2026 } from './states/wy.js';
import { usAs2025, usAs2026 } from './territories/as.js';
import { usGu2025, usGu2026 } from './territories/gu.js';
import { usMp2025, usMp2026 } from './territories/mp.js';
import { usPr2025, usPr2026 } from './territories/pr.js';
import { usVi2025, usVi2026 } from './territories/vi.js';

export type UsStateOrDcCode =
  | 'AL' | 'AK' | 'AZ' | 'AR' | 'CA' | 'CO' | 'CT' | 'DE' | 'DC' | 'FL'
  | 'GA' | 'HI' | 'ID' | 'IL' | 'IN' | 'IA' | 'KS' | 'KY' | 'LA' | 'ME'
  | 'MD' | 'MA' | 'MI' | 'MN' | 'MS' | 'MO' | 'MT' | 'NE' | 'NV' | 'NH'
  | 'NJ' | 'NM' | 'NY' | 'NC' | 'ND' | 'OH' | 'OK' | 'OR' | 'PA' | 'RI'
  | 'SC' | 'SD' | 'TN' | 'TX' | 'UT' | 'VT' | 'VA' | 'WA' | 'WV' | 'WI'
  | 'WY';

export type UsTerritoryCode = 'PR' | 'GU' | 'VI' | 'MP' | 'AS';

export type UsJurisdictionCode = 'NONE' | 'NYC' | UsStateOrDcCode | UsTerritoryCode;

export type UsJurisdictionKind = 'federal' | 'state' | 'local' | 'territory';

export interface UsJurisdictionMeta {
  code: UsJurisdictionCode;
  label: string;
  shortLabel: string;
  kind: UsJurisdictionKind;
  archetype: string;
  /** Extra fuzzy-search aliases (e.g., ['Hacienda', 'Boricua'], ['District of Columbia'], ['Manhattan']). */
  searchAliases?: readonly string[];
}

export interface ResolvedUsJurisdictions {
  federal: TaxJurisdictionPlugin;
  states: TaxJurisdictionPlugin[];
  locals: TaxJurisdictionPlugin[];
}

export const US_JURISDICTIONS: readonly UsJurisdictionMeta[] = Object.freeze([
  {
    code: 'NONE',
    label: 'Federal Only (No State)',
    shortLabel: 'Fed Only',
    kind: 'federal',
    archetype: 'No state tax',
    searchAliases: ['US Federal', 'No State'],
  },

  // 50 US States + DC + NYC
  { code: 'AL', label: 'Alabama (AL)', shortLabel: 'AL', kind: 'state', archetype: 'Progressive 2–5% + federal tax deduction' },
  { code: 'AK', label: 'Alaska (AK)', shortLabel: 'AK', kind: 'state', archetype: 'No state income tax' },
  { code: 'AZ', label: 'Arizona (AZ)', shortLabel: 'AZ', kind: 'state', archetype: 'Flat 2.50% + fed standard deduction' },
  { code: 'AR', label: 'Arkansas (AR)', shortLabel: 'AR', kind: 'state', archetype: 'Progressive up to 3.90% + 50% LTCG exclusion' },
  { code: 'CA', label: 'California (CA)', shortLabel: 'CA', kind: 'state', archetype: 'Progressive + 1% > $1M' },
  { code: 'CO', label: 'Colorado (CO)', shortLabel: 'CO', kind: 'state', archetype: 'Flat 4.40% on Fed taxable' },
  { code: 'CT', label: 'Connecticut (CT)', shortLabel: 'CT', kind: 'state', archetype: 'Progressive 2–6.99%' },
  { code: 'DE', label: 'Delaware (DE)', shortLabel: 'DE', kind: 'state', archetype: 'Progressive up to 6.60%' },
  { code: 'DC', label: 'District of Columbia (DC)', shortLabel: 'DC', kind: 'state', archetype: 'Progressive 4–10.75%', searchAliases: ['Washington DC', 'Washington D.C.'] },
  { code: 'FL', label: 'Florida (FL)', shortLabel: 'FL', kind: 'state', archetype: 'No state income tax' },
  { code: 'GA', label: 'Georgia (GA)', shortLabel: 'GA', kind: 'state', archetype: 'Flat 5.19%' },
  { code: 'HI', label: 'Hawaii (HI)', shortLabel: 'HI', kind: 'state', archetype: 'Progressive up to 11% + 7.25% LTCG cap' },
  { code: 'ID', label: 'Idaho (ID)', shortLabel: 'ID', kind: 'state', archetype: 'Flat 5.30% + fed standard deduction' },
  { code: 'IL', label: 'Illinois (IL)', shortLabel: 'IL', kind: 'state', archetype: 'Flat 4.95% + retirement exempt' },
  { code: 'IN', label: 'Indiana (IN)', shortLabel: 'IN', kind: 'state', archetype: 'Flat 2.95% state (excludes county tax)' },
  { code: 'IA', label: 'Iowa (IA)', shortLabel: 'IA', kind: 'state', archetype: 'Flat 3.80% + retirement exempt' },
  { code: 'KS', label: 'Kansas (KS)', shortLabel: 'KS', kind: 'state', archetype: 'Progressive 5.20–5.58%' },
  { code: 'KY', label: 'Kentucky (KY)', shortLabel: 'KY', kind: 'state', archetype: 'Flat 3.50%' },
  { code: 'LA', label: 'Louisiana (LA)', shortLabel: 'LA', kind: 'state', archetype: 'Flat 3.00%' },
  { code: 'ME', label: 'Maine (ME)', shortLabel: 'ME', kind: 'state', archetype: 'Progressive 5.80–7.15%' },
  { code: 'MD', label: 'Maryland (MD)', shortLabel: 'MD', kind: 'state', archetype: 'Progressive 2–5.75% (excludes county tax)' },
  { code: 'MA', label: 'Massachusetts (MA)', shortLabel: 'MA', kind: 'state', archetype: 'Flat 5.00% + 4% surtax > $1.08M' },
  { code: 'MI', label: 'Michigan (MI)', shortLabel: 'MI', kind: 'state', archetype: 'Flat 4.25%' },
  { code: 'MN', label: 'Minnesota (MN)', shortLabel: 'MN', kind: 'state', archetype: 'Progressive 5.35–9.85% + 1% NII > $1M' },
  { code: 'MS', label: 'Mississippi (MS)', shortLabel: 'MS', kind: 'state', archetype: 'Flat 4.00% above $10k' },
  { code: 'MO', label: 'Missouri (MO)', shortLabel: 'MO', kind: 'state', archetype: 'Progressive up to 4.70% + fed tax ded.' },
  { code: 'MT', label: 'Montana (MT)', shortLabel: 'MT', kind: 'state', archetype: 'Progressive 4.70–5.90% + lower LTCG' },
  { code: 'NE', label: 'Nebraska (NE)', shortLabel: 'NE', kind: 'state', archetype: 'Progressive 2.46–4.55%' },
  { code: 'NV', label: 'Nevada (NV)', shortLabel: 'NV', kind: 'state', archetype: 'No state income tax' },
  { code: 'NH', label: 'New Hampshire (NH)', shortLabel: 'NH', kind: 'state', archetype: 'No state income tax' },
  { code: 'NJ', label: 'New Jersey (NJ)', shortLabel: 'NJ', kind: 'state', archetype: 'Progressive 1.40–10.75% on gross' },
  { code: 'NM', label: 'New Mexico (NM)', shortLabel: 'NM', kind: 'state', archetype: 'Progressive 1.50–5.90% + 40% LTCG excl.' },
  { code: 'NY', label: 'New York State (NY)', shortLabel: 'NY', kind: 'state', archetype: 'Progressive + recapture' },
  { code: 'NYC', label: 'New York City (NY + NYC)', shortLabel: 'NY + NYC', kind: 'local', archetype: 'NY State + NYC local', searchAliases: ['Manhattan', 'Brooklyn', 'Queens', 'Bronx'] },
  { code: 'NC', label: 'North Carolina (NC)', shortLabel: 'NC', kind: 'state', archetype: 'Flat 3.99%' },
  { code: 'ND', label: 'North Dakota (ND)', shortLabel: 'ND', kind: 'state', archetype: 'Progressive 0–2.50% + 40% LTCG excl.' },
  { code: 'OH', label: 'Ohio (OH)', shortLabel: 'OH', kind: 'state', archetype: '0% up to $26k, 2.75% above (excl. muni)' },
  { code: 'OK', label: 'Oklahoma (OK)', shortLabel: 'OK', kind: 'state', archetype: 'Progressive 0.25–4.75%' },
  { code: 'OR', label: 'Oregon (OR)', shortLabel: 'OR', kind: 'state', archetype: 'Progressive 4.75–9.90% + fed tax ded.' },
  { code: 'PA', label: 'Pennsylvania (PA)', shortLabel: 'PA', kind: 'state', archetype: 'Flat 3.07% on gross' },
  { code: 'RI', label: 'Rhode Island (RI)', shortLabel: 'RI', kind: 'state', archetype: 'Progressive 3.75–5.99%' },
  { code: 'SC', label: 'South Carolina (SC)', shortLabel: 'SC', kind: 'state', archetype: 'Progressive 0–6.20% + 44% LTCG excl.' },
  { code: 'SD', label: 'South Dakota (SD)', shortLabel: 'SD', kind: 'state', archetype: 'No state income tax' },
  { code: 'TN', label: 'Tennessee (TN)', shortLabel: 'TN', kind: 'state', archetype: 'No state income tax' },
  { code: 'TX', label: 'Texas (TX)', shortLabel: 'TX', kind: 'state', archetype: 'No state income tax' },
  { code: 'UT', label: 'Utah (UT)', shortLabel: 'UT', kind: 'state', archetype: 'Flat 4.50%' },
  { code: 'VT', label: 'Vermont (VT)', shortLabel: 'VT', kind: 'state', archetype: 'Progressive 3.35–8.75% + $5k LTCG excl.' },
  { code: 'VA', label: 'Virginia (VA)', shortLabel: 'VA', kind: 'state', archetype: 'Progressive 2–5.75%' },
  { code: 'WA', label: 'Washington (WA)', shortLabel: 'WA', kind: 'state', archetype: 'Capital gains tax > $290k' },
  { code: 'WV', label: 'West Virginia (WV)', shortLabel: 'WV', kind: 'state', archetype: 'Progressive 2.22–4.82%' },
  { code: 'WI', label: 'Wisconsin (WI)', shortLabel: 'WI', kind: 'state', archetype: 'Progressive 3.50–7.65% + 30% LTCG excl.' },
  { code: 'WY', label: 'Wyoming (WY)', shortLabel: 'WY', kind: 'state', archetype: 'No state income tax' },

  // US Territories
  { code: 'PR', label: 'Puerto Rico (PR)', shortLabel: 'PR', kind: 'territory', archetype: 'IRC §933 + Hacienda 0–33% + US FICA', searchAliases: ['Hacienda', 'Territory', 'San Juan', 'Boricua'] },
  { code: 'GU', label: 'Guam (GU)', shortLabel: 'Guam', kind: 'territory', archetype: 'IRC Mirror Code (no separate state tax)', searchAliases: ['Territory', 'Hagatna', 'DRT'] },
  { code: 'VI', label: 'U.S. Virgin Islands (VI)', shortLabel: 'USVI', kind: 'territory', archetype: 'IRC Mirror Code (no separate state tax)', searchAliases: ['USVI', 'Virgin Islands', 'Territory', 'St Thomas'] },
  { code: 'MP', label: 'Northern Mariana Islands (MP)', shortLabel: 'CNMI', kind: 'territory', archetype: 'IRC Mirror Code (no separate state tax)', searchAliases: ['CNMI', 'Saipan', 'Mariana', 'Territory'] },
  { code: 'AS', label: 'American Samoa (AS)', shortLabel: 'AS', kind: 'territory', archetype: 'Territorial 4–35% + US FICA', searchAliases: ['Samoa', 'Pago Pago', 'Territory'] },
]);

const META_BY_CODE: ReadonlyMap<UsJurisdictionCode, UsJurisdictionMeta> = new Map(
  US_JURISDICTIONS.map((meta) => [meta.code, meta])
);

const STATE_PLUGINS_2026: Readonly<Record<UsStateOrDcCode, TaxJurisdictionPlugin>> = {
  AL: usAl2026,
  AK: usAk2026,
  AZ: usAz2026,
  AR: usAr2026,
  CA: usCa2026,
  CO: usCo2026,
  CT: usCt2026,
  DE: usDe2026,
  DC: usDc2026,
  FL: usFl2026,
  GA: usGa2026,
  HI: usHi2026,
  ID: usId2026,
  IL: usIl2026,
  IN: usIn2026,
  IA: usIa2026,
  KS: usKs2026,
  KY: usKy2026,
  LA: usLa2026,
  ME: usMe2026,
  MD: usMd2026,
  MA: usMa2026,
  MI: usMi2026,
  MN: usMn2026,
  MS: usMs2026,
  MO: usMo2026,
  MT: usMt2026,
  NE: usNe2026,
  NV: usNv2026,
  NH: usNh2026,
  NJ: usNj2026,
  NM: usNm2026,
  NY: usNy2026,
  NC: usNc2026,
  ND: usNd2026,
  OH: usOh2026,
  OK: usOk2026,
  OR: usOr2026,
  PA: usPa2026,
  RI: usRi2026,
  SC: usSc2026,
  SD: usSd2026,
  TN: usTn2026,
  TX: usTx2026,
  UT: usUt2026,
  VT: usVt2026,
  VA: usVa2026,
  WA: usWa2026,
  WV: usWv2026,
  WI: usWi2026,
  WY: usWy2026,
};

const TERRITORY_PLUGINS: Readonly<
  Record<UsTerritoryCode, { y2025: TaxJurisdictionPlugin; y2026: TaxJurisdictionPlugin }>
> = {
  PR: { y2025: usPr2025, y2026: usPr2026 },
  GU: { y2025: usGu2025, y2026: usGu2026 },
  VI: { y2025: usVi2025, y2026: usVi2026 },
  MP: { y2025: usMp2025, y2026: usMp2026 },
  AS: { y2025: usAs2025, y2026: usAs2026 },
};

function resolveTerritoryPlugin(
  code: UsTerritoryCode,
  taxYear: number
): TaxJurisdictionPlugin {
  const pair = TERRITORY_PLUGINS[code];
  return taxYear === 2025 ? pair.y2025 : pair.y2026;
}

export function getUsJurisdictionMeta(code: UsJurisdictionCode): UsJurisdictionMeta {
  return META_BY_CODE.get(code) ?? US_JURISDICTIONS[0];
}

export function resolveUsJurisdictions(
  code: UsJurisdictionCode,
  taxYear = 2026
): ResolvedUsJurisdictions {
  if (code === 'PR' || code === 'GU' || code === 'VI' || code === 'MP' || code === 'AS') {
    return {
      federal: resolveTerritoryPlugin(code, taxYear),
      states: [],
      locals: [],
    };
  }

  const federal = getUsFederalPlugin(taxYear) ?? usFederal2026;

  if (code === 'NONE') {
    return { federal, states: [], locals: [] };
  }

  if (code === 'NYC') {
    return { federal, states: [usNy2026], locals: [usNyNyc2026] };
  }

  if (code === 'IL') {
    return { federal, states: [taxYear === 2025 ? usIl2025 : usIl2026], locals: [] };
  }

  return {
    federal,
    states: [STATE_PLUGINS_2026[code]],
    locals: [],
  };
}
