/**
 * Commercial plans.
 *
 * One table decides what a subscriber gets: the price, the quotas the product
 * meters, the AI models its chat may call and the features its tier unlocks.
 * The marketing site, the billing endpoints and the quota checks all read this
 * file, so a plan cannot say one thing on the page and another in the API.
 *
 * Prices are monthly, in euro cents, VAT excluded. `limits` are monthly quotas;
 * a `null` limit means fair use (documented in the contract, not enforced here).
 */

export const CURRENCY = 'EUR';

/** @typedef {'companies'|'queries'|'studies'|'aiCalls'|'sources'|'seats'} Metric */

export const METRICS = Object.freeze({
  companies: {
    label: 'Fiches entreprises',
    unit: 'fiches',
    description: 'Entreprises enrichies conservées dans votre livre.',
  },
  queries: {
    label: 'Questions au chat',
    unit: 'questions',
    description: 'Recherches, ciblages et analyses demandés dans la barre.',
  },
  studies: {
    label: 'Études construites',
    unit: 'études',
    description: 'Contextes par entité : graphe, vecteur ML et voisins.',
  },
  aiCalls: {
    label: 'Appels au modèle',
    unit: 'appels',
    description: 'Analyses rédigées par le modèle, facturées à l’appel.',
  },
  sources: {
    label: 'Sources personnelles',
    unit: 'sources',
    description: 'Vos bases et API branchées (RH, logistique, finance…).',
  },
  seats: {
    label: 'Sièges',
    unit: 'sièges',
    description: 'Comptes utilisateurs dans l’organisation.',
  },
});

export const PLAN_ORDER = Object.freeze([
  'demo',
  'solo',
  'business',
  'scale',
  'enterprise',
]);

/** @type {Record<string, object>} */
export const PLANS = Object.freeze({
  demo: {
    id: 'demo',
    name: 'Démo',
    tagline: 'Pour éprouver le produit sur vos propres adresses.',
    priceCents: 0,
    interval: 'month',
    stripePriceEnv: null,
    // The seeded demonstration book holds 235 rows: the demo plan must be able
    // to show it, or the product looks broken before the first question.
    limits: {
      companies: 250,
      queries: 50,
      studies: 3,
      aiCalls: 25,
      sources: 1,
      seats: 1,
    },
    // The free model is self-hosted (see server/providers/ai.js): it is included
    // in every plan at zero provider cost, and metered by calls and tokens all
    // the same. `models` lists only the hosted models a plan buys.
    ai: { models: [], monthlyTokens: 25_000 },
    features: [
      'Carte, chat commercial et deux agents',
      '3 études de contexte complètes',
      '1 source personnelle (SQLite ou API)',
      'Export du livre en CSV',
      'Modèle IA libre auto-hébergé (25 000 jetons)',
    ],
    missing: [
      'Modèles hébergés',
      'Sources multiples',
      'Sièges supplémentaires',
    ],
    cta: 'Essayer la démo',
  },
  solo: {
    id: 'solo',
    name: 'Solo',
    tagline: 'L’indépendant qui prospecte, sectorise et prépare ses tournées.',
    priceCents: 3900,
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_SOLO',
    limits: {
      companies: 5000,
      queries: 2000,
      studies: 200,
      aiCalls: 300,
      sources: 3,
      seats: 1,
    },
    ai: { models: ['gpt-4.1-mini'], monthlyTokens: 300_000 },
    features: [
      'Tout le plan Démo',
      '5 000 fiches, 2 000 questions, 200 études',
      'Sectorisation, tournées, comparaison population / PIB',
      '3 sources personnelles',
      'Modèle IA inclus (300 000 jetons)',
    ],
    missing: ['Sièges multiples', 'API sortante', 'SSO'],
    cta: 'Choisir Solo',
  },
  business: {
    id: 'business',
    name: 'Business',
    tagline:
      'Une équipe commerciale qui veut la même carte, les mêmes chiffres.',
    priceCents: 14900,
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_BUSINESS',
    limits: {
      companies: 50_000,
      queries: 20_000,
      studies: 2000,
      aiCalls: 3000,
      sources: 20,
      seats: 10,
    },
    ai: { models: ['gpt-4.1-mini', 'gpt-4.1'], monthlyTokens: 3_000_000 },
    features: [
      'Tout le plan Solo',
      '50 000 fiches, 10 sièges',
      '20 sources personnelles (RH, logistique, finance, produit)',
      'Connecteurs nationaux et recherche web',
      'Modèle IA avancé (3 M jetons)',
      'Export et API en lecture',
    ],
    missing: ['SSO', 'Hébergement dédié'],
    cta: 'Choisir Business',
  },
  scale: {
    id: 'scale',
    name: 'Scale',
    tagline: 'Réseaux, franchises et directions régionales.',
    priceCents: 49000,
    interval: 'month',
    stripePriceEnv: 'STRIPE_PRICE_SCALE',
    limits: {
      companies: 250_000,
      queries: 100_000,
      studies: 20_000,
      aiCalls: 15_000,
      sources: 100,
      seats: 50,
    },
    ai: {
      models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      monthlyTokens: 12_000_000,
    },
    features: [
      'Tout le plan Business',
      '250 000 fiches, 50 sièges',
      '100 sources, import par API',
      'Modèles de raisonnement inclus',
      'Accompagnement à la sectorisation',
    ],
    missing: ['Hébergement dédié'],
    cta: 'Choisir Scale',
  },
  enterprise: {
    id: 'enterprise',
    name: 'Entreprise',
    tagline: 'Données internes, hébergement chez vous, engagements.',
    priceCents: null,
    interval: 'year',
    stripePriceEnv: null,
    limits: {
      companies: null,
      queries: null,
      studies: null,
      aiCalls: null,
      sources: null,
      seats: null,
    },
    ai: { models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'], monthlyTokens: null },
    features: [
      'Tout le plan Scale, sans quota de fair use',
      'Hébergement dédié ou on-premise (Docker)',
      'Branchement de vos bases métier et ERP',
      'SSO, journal d’audit, DPA',
      'Ingénieur dédié et feuille de route partagée',
    ],
    missing: [],
    cta: 'Parler à un humain',
    contact: true,
  },
  /**
   * The owner's own seat: everything, with no quota and no invoice. It is not in
   * PLAN_ORDER, so it never appears on the marketing site or in an upgrade path;
   * `GEV_OWNER_ACCESS=1` selects it for a self-hosted instance. A hosted
   * deployment keeps `GEV_BILLING_ENFORCE=1` and never resolves to this plan.
   */
  owner: {
    id: 'owner',
    name: 'Propriétaire',
    tagline: 'Accès complet à Sextant, sans quota ni facturation.',
    priceCents: 0,
    interval: 'month',
    stripePriceEnv: null,
    internal: true,
    limits: {
      companies: null,
      queries: null,
      studies: null,
      aiCalls: null,
      sources: null,
      seats: null,
    },
    ai: {
      models: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      monthlyTokens: null,
    },
    features: [
      'Tout le produit, sans quota',
      'Tous les modèles hébergés et le modèle libre',
      'Toutes les couches, sources et études',
      'Les deux agents et la meute sans limite',
    ],
    missing: [],
    cta: 'Accès propriétaire',
  },
});

export function planFor(id) {
  const plan = PLANS[String(id || 'demo')];
  if (!plan)
    throw Object.assign(new Error(`Plan inconnu: ${id}`), {
      code: 'UNKNOWN_PLAN',
    });
  return plan;
}

export function planByPrice(priceId, env = process.env) {
  if (!priceId) return null;
  for (const plan of Object.values(PLANS)) {
    if (plan.stripePriceEnv && env[plan.stripePriceEnv] === priceId)
      return plan;
  }
  return null;
}

/** The public catalogue: no env values, no internal notes. */
export function planCatalog() {
  return PLAN_ORDER.map((id) => {
    const plan = PLANS[id];
    return {
      id: plan.id,
      name: plan.name,
      tagline: plan.tagline,
      priceCents: plan.priceCents,
      currency: CURRENCY,
      interval: plan.interval,
      limits: plan.limits,
      features: plan.features,
      missing: plan.missing,
      models: plan.ai.models,
      cta: plan.cta,
      contact: Boolean(plan.contact),
    };
  });
}

export function formatPrice(priceCents, interval = 'month') {
  if (priceCents === null) return 'Sur devis';
  if (priceCents === 0) return 'Gratuit';
  const euros = Math.round(priceCents / 100);
  return `${euros} € / ${interval === 'year' ? 'an' : 'mois'}`;
}

/**
 * Which plan a requested model belongs to. Returns the cheapest plan that
 * includes it, so an endpoint can answer "upgrade to X" rather than "no".
 */
export function cheapestPlanForModel(model) {
  for (const id of PLAN_ORDER) {
    const plan = PLANS[id];
    if (plan.ai.models.includes(model) && plan.priceCents !== null) return plan;
  }
  return null;
}
