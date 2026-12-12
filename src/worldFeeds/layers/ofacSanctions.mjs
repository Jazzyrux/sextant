/** Liste SDN de l'OFAC (Trésor américain), export XML public, sans clé. */
import { msg } from '../../i18n/marker.js';

export const OFAC_SANCTIONS_ENTRY = Object.freeze({
  id: 'sanctions',
  kind: 'layer',
  label: msg('Sanctions'),
  category: 'sanctions',
  provider: 'U.S. Department of the Treasury — OFAC (SDN List)',
  // A work of the U.S. government: no condition of reuse, credit is asked.
  attribution: msg(
    'Source : Specially Designated Nationals List (OFAC), Trésor américain, domaine public',
  ),
  license: 'U.S. Public Domain (OFAC)',
  licenseUrl:
    'https://www.treasury.gov/resource-center/faqs/Sanctions/Pages/faq_legal.aspx',
  access: 'live',
  reader: 'ofac-sdn',
  unit: 'fiches',
  // The redirect of treasury.gov lands on this address; both need no key.
  sourceUrl:
    'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports/SDN.XML',
  // The published export is 29,7 Mo : the default 8 Mo bound would refuse it.
  maxBytes: 40_000_000,
  timeoutMs: 200_000,
  cacheMs: 6 * 60 * 60 * 1000,
});
