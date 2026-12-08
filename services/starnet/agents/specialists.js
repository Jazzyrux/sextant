/**
 * Sellable vertical intelligences trained on the Norwegian register.
 *
 * One artifact holds ten one-vs-rest name detectors. Each detector answers a
 * narrower question than the sector fallback ("is this a real-estate company?")
 * and has its own measured precision, recall and F1. Only detectors that clear
 * the production bar are offered at a price; the rest stay in the lab and are
 * returned with `status: 'lab'`, never sold as if they worked.
 *
 * Inference is plain JSON + arithmetic: no Python, GPU or model server. The
 * catalog is a price list, not an entitlement: billing is not configured until
 * Stripe keys are set, and the API says so.
 */

import { existsSync, readFileSync } from 'node:fs';
import { classifyCompanyName, sectorModelInfo } from './sectorModel.js';
import {
  SPECIALIST_PRODUCTION_F1,
  classifySpecialistModel,
  probabilityForVertical,
  specialistsSummary,
} from './modelInference.js';

const MODEL_URL = new URL('./models/specialists.json', import.meta.url);
const PRODUCTION_F1 = SPECIALIST_PRODUCTION_F1;

export const SPECIALIST_PRICING = Object.freeze({
  currency: 'EUR',
  singleCents: 7900,
  pack3Cents: 14900,
  allCents: 34900,
  billingConfigured: false,
  note: 'Prix HT/mois indicatifs du catalogue. Stripe n’est pas configuré : aucun paiement n’est encaissé tant que les clés ne sont pas fournies.',
});

export const SPECIALIST_BUNDLES = Object.freeze([
  {
    id: 'pack-commercial',
    label: 'Pack Commercial',
    items: ['realestate', 'construction', 'services'],
    priceCents: SPECIALIST_PRICING.pack3Cents,
    pitch:
      'Immobilier, BTP et services aux entreprises : le trio des réseaux et de la prospection locale.',
  },
  {
    id: 'pack-terrain',
    label: 'Pack Terrain',
    items: ['health', 'logistics', 'realestate'],
    pitch:
      'Santé, transport et immobilier : implantation, tournées et couverture territoriale.',
    priceCents: SPECIALIST_PRICING.pack3Cents,
  },
  {
    id: 'pack-all',
    label: 'Toutes les intelligences production',
    items: [], // filled at catalog time with every production vertical
    priceCents: SPECIALIST_PRICING.allCents,
    pitch:
      'Les cinq détecteurs validés, le modèle sectoriel général et les exports de la base norvégienne.',
  },
]);

let cached = null;

export function loadSpecialistModel(
  path = process.env.GEV_SPECIALISTS_MODEL || MODEL_URL,
) {
  if (cached) return cached;
  const file = path instanceof URL ? path : new URL(`file://${path}`);
  if (!existsSync(file)) return null;
  try {
    cached = JSON.parse(readFileSync(file, 'utf8'));
    return cached;
  } catch {
    return null;
  }
}

export function resetSpecialistCache() {
  cached = null;
}

/**
 * Probability that `name` belongs to one vertical; the maths lives in
 * `modelInference.js` so the published Worker scores names the same way.
 */
export function specialistProbability(
  name,
  vertical,
  { model = loadSpecialistModel() } = {},
) {
  return probabilityForVertical(model, name, vertical);
}

/** Classify a name against every trained specialist, strongest first. */
export function classifySpecialists(
  name,
  { model = loadSpecialistModel() } = {},
) {
  return classifySpecialistModel(model, name);
}

export function specialistModelInfo(model = loadSpecialistModel()) {
  return specialistsSummary(model);
}

/**
 * The commercial catalogue. Prices are shown only for production detectors;
 * a lab detector appears with no price so it cannot generate a false sale.
 */
export function intelligenceCatalog({ model = loadSpecialistModel() } = {}) {
  const sector = sectorModelInfo();
  const verticals = Object.values(model?.verticals || {}).map((vertical) => {
    const production = Number(vertical.metrics?.f1) >= PRODUCTION_F1;
    return {
      id: vertical.id,
      label: vertical.label,
      kind: 'vertical',
      status: production ? 'production' : 'lab',
      priceCents: production ? SPECIALIST_PRICING.singleCents : null,
      metrics: vertical.metrics,
      pitch: production
        ? `Détecte les entreprises ${vertical.label.toLowerCase()} dans un nom, avec seuil et probabilité.`
        : 'Détecteur en recherche : F1 insuffisant pour être vendu. Gardé pour l’entraînement, pas au catalogue payant.',
    };
  });
  const productionIds = verticals
    .filter((vertical) => vertical.status === 'production')
    .map((vertical) => vertical.id);
  const bundles = SPECIALIST_BUNDLES.map((bundle) => ({
    ...bundle,
    items:
      bundle.id === 'pack-all'
        ? productionIds
        : bundle.items.filter((id) => productionIds.includes(id)),
  })).filter((bundle) => bundle.items.length >= 2);
  return {
    billingConfigured: SPECIALIST_PRICING.billingConfigured,
    currency: SPECIALIST_PRICING.currency,
    note: SPECIALIST_PRICING.note,
    model: specialistModelInfo(model),
    base: {
      id: 'sector',
      label: 'Secteur général',
      kind: 'sector',
      status: sector.available ? 'production' : 'lab',
      priceCents: sector.available ? 3900 : null,
      metrics: sector.metrics || null,
      version: sector.version || null,
    },
    items: verticals,
    bundles,
    api: {
      id: 'api',
      label: 'API Intelligence',
      kind: 'api',
      priceCents: null,
      status: 'quote',
      pitch:
        'Accès machine aux classifications, à la base norvégienne et aux agrégats macro/micro. Sur devis, par volume et par usage.',
    },
    dataset: {
      id: 'norway-register',
      label: 'Base Norvège',
      rows: 1_181_039,
      licence: 'NLOD 2.0',
    },
  };
}

/** Convenience for the UI: the general model plus the production specialists. */
export function classifyEverything(name) {
  return {
    name,
    sector: classifyCompanyName(name),
    specialists: classifySpecialists(name),
  };
}
