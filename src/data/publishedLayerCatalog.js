import { msg } from '../i18n/marker.js';
import { ATLAS_INDICATORS } from '../layers/atlas/indicators.js';

/**
 * The consolidated layer catalog, published beside the plans so a deployment
 * can be checked over HTTP. This is metadata, not the application: the app's
 * runtime, SQLite book and pipeline API still live on the operator's machine.
 *
 * The site build and `catalogParity.test.mjs` both read this module, so the
 * published distribution cannot drift from the atlas it describes.
 */
export const BUSINESS_LAYER_CATALOG = Object.freeze({
  id: 'business-intel',
  label: msg('Entreprises · carnet Business Intelligence'),
  companySourceCount: 1,
  derivedViews: Object.freeze([
    'market-cells',
    'market-routes',
    'market-reference',
  ]),
  note: 'Source unique des entreprises ; les vues de marché dérivent de ce même carnet et ne sont pas des sources.',
});

export const REGISTER_COVERAGE_LAYER_CATALOG = Object.freeze({
  id: 'register-coverage',
  label: msg('Couverture documentaire'),
  note: 'Annuaire des registres publics — pas une base d’entreprises.',
});

export function buildPublishedLayerCatalog({
  indicators = ATLAS_INDICATORS,
  updated = new Date().toISOString(),
} = {}) {
  const domains = new Map();
  for (const indicator of indicators) {
    const domain = indicator.panelGroup || msg('Autres indicateurs');
    const entry = domains.get(domain) || {
      order: indicator.panelGroupOrder ?? 90,
      label: domain,
      count: 0,
    };
    entry.count += 1;
    domains.set(domain, entry);
  }
  const orderedDomains = [...domains.values()]
    .sort((left, right) => left.order - right.order)
    .map(({ order, ...entry }) => entry);
  return {
    schemaVersion: 1,
    updated,
    atlas: {
      indicatorCount: indicators.length,
      sourceCount: indicators.reduce(
        (total, indicator) => total + indicator.members.length,
        0,
      ),
      domainCount: orderedDomains.length,
      domains: orderedDomains,
      indicators: indicators.map((indicator) => ({
        id: indicator.id,
        label: indicator.label,
        domain: indicator.panelGroup || msg('Autres indicateurs'),
      })),
      companiesLayer: false,
      macroCompanyPoints: false,
    },
    business: BUSINESS_LAYER_CATALOG,
    registerCoverage: REGISTER_COVERAGE_LAYER_CATALOG,
  };
}
