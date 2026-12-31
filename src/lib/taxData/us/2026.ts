/**
 * Convenience bundle for 2026 US Federal + all 50 states, DC, NYC, and US territories.
 */

import { createTaxRegistry } from '../../tax/registry.js';
import type { TaxJurisdictionPlugin, TaxRegistry } from '../../tax/taxTypes.js';
import { usFederal2026 } from './federal/2026.js';
import { usContributionLimits2026 } from './federal/limits.js';
import { usWithholdingRules } from './federal/withholdingRules.js';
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
import { usIl2026 } from './states/il.js';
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
import { usAs2026 } from './territories/as.js';
import { usGu2026 } from './territories/gu.js';
import { usMp2026 } from './territories/mp.js';
import { usPr2026, usPrAct602026 } from './territories/pr.js';
import { usVi2026 } from './territories/vi.js';

export {
  usFederal2026,
  usContributionLimits2026,
  usWithholdingRules,
  usAk2026,
  usAl2026,
  usAr2026,
  usAz2026,
  usCa2026,
  usCo2026,
  usCt2026,
  usDc2026,
  usDe2026,
  usFl2026,
  usGa2026,
  usHi2026,
  usIa2026,
  usId2026,
  usIl2026,
  usIn2026,
  usKs2026,
  usKy2026,
  usLa2026,
  usMa2026,
  usMd2026,
  usMe2026,
  usMi2026,
  usMn2026,
  usMo2026,
  usMs2026,
  usMt2026,
  usNc2026,
  usNd2026,
  usNe2026,
  usNh2026,
  usNj2026,
  usNm2026,
  usNv2026,
  usNy2026,
  usNyNyc2026,
  usOh2026,
  usOk2026,
  usOr2026,
  usPa2026,
  usRi2026,
  usSc2026,
  usSd2026,
  usTn2026,
  usTx2026,
  usUt2026,
  usVa2026,
  usVt2026,
  usWa2026,
  usWi2026,
  usWv2026,
  usWy2026,
  usAs2026,
  usGu2026,
  usMp2026,
  usPr2026,
  usPrAct602026,
  usVi2026,
};

export const us2026Plugins: readonly TaxJurisdictionPlugin[] = [
  usFederal2026,
  usAk2026,
  usAl2026,
  usAr2026,
  usAz2026,
  usCa2026,
  usCo2026,
  usCt2026,
  usDc2026,
  usDe2026,
  usFl2026,
  usGa2026,
  usHi2026,
  usIa2026,
  usId2026,
  usIl2026,
  usIn2026,
  usKs2026,
  usKy2026,
  usLa2026,
  usMa2026,
  usMd2026,
  usMe2026,
  usMi2026,
  usMn2026,
  usMo2026,
  usMs2026,
  usMt2026,
  usNc2026,
  usNd2026,
  usNe2026,
  usNh2026,
  usNj2026,
  usNm2026,
  usNv2026,
  usNy2026,
  usNyNyc2026,
  usOh2026,
  usOk2026,
  usOr2026,
  usPa2026,
  usRi2026,
  usSc2026,
  usSd2026,
  usTn2026,
  usTx2026,
  usUt2026,
  usVa2026,
  usVt2026,
  usWa2026,
  usWi2026,
  usWv2026,
  usWy2026,
  usAs2026,
  usGu2026,
  usMp2026,
  usPr2026,
  usPrAct602026,
  usVi2026,
];

export function createUs2026TaxRegistry(): TaxRegistry {
  return createTaxRegistry(us2026Plugins);
}
