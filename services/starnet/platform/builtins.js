import { answerBusinessQuestion } from '../agents/chat.js';
import { WORLD_REGISTERS } from '../agents/worldRegisters.js';
import { searchRegistry } from '../agents/registries.js';
import { SECTOR_IDS } from '../agents/sectors.js';
import { ENTERPRISE_CONNECTORS } from '../agents/enterpriseConnectors.js';
import { allConnectionValues } from '../../../server/security/connectionVault.js';

/**
 * The capabilities the platform already ships, declared through the extension
 * registry rather than hard-coded in the API.
 *
 * The two business agents, their five registries, the commercial skills and
 * the three packaged use cases are the first tenants: adding a new connector or
 * a new use case means calling `register()` the same way, here or from a
 * drop-in plugin, and it appears in the console and the API with no other edit.
 */

const TIMEOUT = () => AbortSignal.timeout(12_000);

async function probeHtml(
  url,
  { method = 'GET', body = null, headers = {} } = {},
) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method,
      body,
      headers: { 'User-Agent': 'Sextant platform probe', ...headers },
      signal: TIMEOUT(),
    });
    await response.body?.cancel().catch(() => {});
    return {
      ok: response.ok,
      status: response.status,
      ms: Date.now() - started,
      detail: response.ok ? 'répond' : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: Date.now() - started,
      detail: error.message,
    };
  }
}

function overpassEndpoint(env) {
  return (
    String(env.GEV_BUSINESS_OVERPASS_URL || '').trim() ||
    String(env.OVERPASS_UPSTREAMS || '')
      .split(',')[0]
      ?.trim() ||
    'https://overpass-api.de/api/interpreter'
  );
}

/**
 * @param {object} registry `createExtensionRegistry()`.
 * @param {{getStore: Function, getAgents: Function, env?: object}} context
 *   Lazy accessors: registration opens no database and starts no agent.
 */
export function registerBuiltins(
  registry,
  { getStore, getAgents, env = process.env } = {},
) {
  // Every market view is a globe layer, declared here with the same `layerId`
  // the application catalog registers. The console lists capabilities from this
  // registry, so a view exists in one place before it exists on the page.
  const layers = [
    {
      id: 'layer.business-intel',
      label: 'Business Intelligence',
      description:
        'Entreprises collectées par les agents, colorées par secteur et dimensionnées par complétude et effectif.',
      layerId: 'business-intel',
    },
    {
      id: 'layer.market-cells',
      label: 'Mailles de marché',
      description:
        'Sectorisation : chaque maille occupée, sa densité et son secteur dominant.',
      layerId: 'market-cells',
    },
    {
      id: 'layer.market-routes',
      label: 'Tournées',
      description:
        'Ordre de visite, kilomètres et temps estimé sur le livre local.',
      layerId: 'market-routes',
    },
    {
      id: 'layer.market-reference',
      label: 'Réel vs référence',
      description:
        'Écart entre la part observée et le poids démographique ou PIB de chaque ville.',
      layerId: 'market-reference',
    },
    {
      id: 'layer.register-coverage',
      label: 'Registres du monde',
      description:
        'Un point par juridiction, coloré par mode d’accès (jeu complet, API, recherche, payant, fragmenté) et dimensionné par les fiches du livre.',
      layerId: 'register-coverage',
    },
    {
      id: 'layer.ckan',
      label: 'CKAN',
      description:
        'Lignes géolocalisées du silo CKAN local, avec leur portail, leur jeu et leur ressource.',
      layerId: 'ckan',
    },
    {
      id: 'layer.pipeline',
      label: 'Pipeline',
      description:
        'Points servis par le MCP maison du pipeline : CKAN, macro, carnet d’entreprises et futures sources du registre.',
      layerId: 'pipeline',
    },
    {
      id: 'layer.ckan-services',
      label: 'Services CKAN',
      description:
        'Couches WMS et ArcGIS découvertes dans le catalogue CKAN et drapées via le pipeline.',
      layerId: 'ckan-services',
    },
    {
      id: 'layer.ckan-geojson',
      label: 'GeoJSON CKAN',
      description:
        'Ressources GeoJSON du portail CKAN fusionnées par le pipeline et dessinées comme une seule collection.',
      layerId: 'ckan-geojson',
    },
    // Les 15 couches du catalogue worldmonitor repris : chacune dessine son
    // jeu fixe d'entrées, lu par /api/world/read.
    {
      id: 'layer.conflits',
      label: 'Conflits armés',
      description:
        'Zones de conflit, événements armés, manifestations, sanctions, frappes au Moyen-Orient, points chauds.',
      layerId: 'conflits',
    },
    {
      id: 'layer.sanctions',
      label: 'Sanctions',
      description:
        'Liste de sanctions du Royaume-Uni (FCDO, OGL v3) : personnes, entités et navires, régime, date de désignation, date de mise à jour et lien officiel.',
      layerId: 'sanctions',
    },
    {
      id: 'layer.nucleaire',
      label: 'Nucléaire',
      description:
        'Sites nucléaires, irradiateurs gamma, surveillance de la radioactivité.',
      layerId: 'nucleaire',
    },
    {
      id: 'layer.matieres-premieres',
      label: 'Matières premières',
      description:
        'Gisements, mines, usines de traitement, ports de matières premières.',
      layerId: 'matieres-premieres',
    },
    {
      id: 'layer.tech',
      label: 'Tech',
      description: 'Sièges tech, accélérateurs, salons et laboratoires IA.',
      layerId: 'tech',
    },
    {
      id: 'layer.indice-pays',
      label: 'Indice pays',
      description:
        'Un indice par pays : instabilité, résilience, bien-être, et sa couleur.',
      layerId: 'indice-pays',
    },
    {
      id: 'layer.energie',
      label: 'Énergie',
      description: 'Renouvelables, stockages, pénuries de carburant.',
      layerId: 'energie',
    },
    {
      id: 'layer.datacenters',
      label: 'Datacenters',
      description: 'Centres de données et régions cloud.',
      layerId: 'datacenters',
    },
    {
      id: 'layer.societe-positive',
      label: 'Société positive',
      description: 'Faits constructifs et gestes solidaires.',
      layerId: 'societe-positive',
    },
    {
      id: 'layer.pipelines',
      label: 'Pipelines',
      description: 'Réseaux de gazoducs et d’oléoducs.',
      layerId: 'pipelines',
    },
    {
      id: 'layer.deplacements',
      label: 'Déplacements',
      description: 'Flux de réfugiés et de déplacés.',
      layerId: 'deplacements',
    },
    {
      id: 'layer.pannes',
      label: 'Pannes',
      description: 'Pannes internet et électricité.',
      layerId: 'pannes',
    },
    {
      id: 'layer.cyber',
      label: 'Cyber',
      description: 'Indicateurs de compromission et menaces.',
      layerId: 'cyber',
    },
    {
      id: 'layer.reservoirs',
      label: 'Réservoirs',
      description: 'Niveaux des réservoirs stratégiques.',
      layerId: 'reservoirs',
    },
    {
      id: 'layer.investissements',
      label: 'Investissements',
      description: 'Investissements directs du Golfe.',
      layerId: 'investissements',
    },
    {
      id: 'layer.sante',
      label: 'Santé',
      description: 'Épidémies et alertes sanitaires.',
      layerId: 'sante',
    },
  ];
  for (const layer of layers)
    registry.register({
      id: layer.id,
      kind: 'layer',
      label: layer.label,
      description: layer.description,
      provider: 'Sextant',
      layerId: layer.layerId,
    });

  registry.register({
    id: 'agent.harvester',
    kind: 'agent',
    label: 'Agent 1 · collecte',
    description:
      'Parcourt la file secteur × lieu × registre et écrit chaque entreprise trouvée dans le livre local.',
    endpoint: '/api/businesses/agents',
    intervalMs: 20_000,
  });

  registry.register({
    id: 'agent.enricher',
    kind: 'agent',
    label: 'Agent 2 · enrichissement',
    description:
      'Complète chaque fiche une par une : contacts, réseaux publiés, produits, effectifs, chiffre d’affaires (publié ou estimé).',
    endpoint: '/api/businesses/agents',
    intervalMs: 8_000,
  });

  registry.register({
    id: 'agent.register-scout',
    kind: 'agent',
    label: 'Agent 1 · éclaireur de registres',
    description:
      'Parcourt l’annuaire mondial des registres pays par pays, sonde les points d’entrée ouverts et note, pour chacun, s’il répond depuis cette machine ou s’il faut une clé, une licence ou une demande.',
    endpoint: '/api/businesses/scout',
    intervalMs: 90_000,
  });

  registry.register({
    id: 'connector.osm',
    kind: 'connector',
    label: 'OpenStreetMap (Overpass)',
    description:
      'Commerces et lieux physiques, avec adresse, téléphone, site et horaires.',
    provider: 'OpenStreetMap contributors (ODbL)',
    requires: [],
    probe: () =>
      probeHtml(overpassEndpoint(env), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent('[out:json][timeout:10];node(1);out;')}`,
      }),
  });

  registry.register({
    id: 'connector.gleif',
    kind: 'connector',
    label: 'GLEIF · LEI',
    description:
      'Entités légales de ~200 juridictions : dénomination, adresse légale, statut.',
    provider: 'GLEIF',
    probe: () =>
      probeHtml('https://api.gleif.org/api/v1/lei-records?page[size]=1', {
        headers: { Accept: 'application/vnd.api+json' },
      }),
  });

  registry.register({
    id: 'connector.annuaire',
    kind: 'connector',
    label: 'Annuaire des entreprises (FR)',
    description:
      'SIREN/SIRET, siège, tranche d’effectif, dirigeants et code NAF.',
    provider: 'data.gouv.fr',
    probe: () =>
      probeHtml(
        'https://recherche-entreprises.api.gouv.fr/search?q=chocolat&per_page=1',
      ),
  });

  registry.register({
    id: 'connector.opencorporates',
    kind: 'connector',
    label: 'OpenCorporates',
    description: 'Immatriculations d’entreprises dans le monde.',
    provider: 'OpenCorporates',
    requires: ['OPENCORPORATES_API_KEY'],
    probe: () =>
      probeHtml(
        `https://api.opencorporates.com/v0.4/companies/search?q=test&per_page=1&api_token=${encodeURIComponent(env.OPENCORPORATES_API_KEY || '')}`,
      ),
  });

  // The world directory is the single source: every machine-readable register
  // becomes a connector here, so the Extensions console lists exactly what the
  // scout is allowed to pull — no second list to keep in sync.
  for (const register of WORLD_REGISTERS.filter(
    (entry) => entry.access === 'open-bulk' || entry.access === 'open-api',
  ))
    registry.register({
      id: `connector.register.${register.country.toLowerCase()}`,
      kind: 'connector',
      label: `${register.name} — ${register.register}`,
      description: register.note,
      provider: register.operator,
      requires: register.key ? [register.key] : [],
      probe: () =>
        probeHtml(register.api || register.bulk || register.url, {
          headers: { Accept: 'application/json,text/html;q=0.9' },
        }),
    });

  registry.register({
    id: 'connector.companieshouse',
    kind: 'connector',
    label: 'Companies House (UK)',
    description:
      'Registre officiel britannique : numéro, siège, statut, code d’activité.',
    provider: 'UK Companies House',
    requires: ['COMPANIES_HOUSE_API_KEY'],
    probe: () =>
      probeHtml(
        'https://api.company-information.service.gov.uk/search/companies?q=test&items_per_page=1',
        {
          headers: {
            Authorization: `Basic ${Buffer.from(`${env.COMPANIES_HOUSE_API_KEY || ''}:`).toString('base64')}`,
          },
        },
      ),
  });

  for (const [id, label, description, requires, probe] of [
    [
      'connector.search.serper',
      'Recherche · Serper (Google)',
      'Extraits de résultats publics pour compléter les fiches.',
      ['SERPER_API_KEY'],
      () =>
        probeHtml('https://google.serper.dev/search', {
          method: 'POST',
          headers: {
            'X-API-KEY': env.SERPER_API_KEY || '',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ q: 'test', num: 1 }),
        }),
    ],
    [
      'connector.search.brave',
      'Recherche · Brave',
      'Extraits de résultats publics pour compléter les fiches.',
      ['BRAVE_SEARCH_API_KEY'],
      () =>
        probeHtml(
          'https://api.search.brave.com/res/v1/web/search?q=test&count=1',
          {
            headers: {
              'X-Subscription-Token': env.BRAVE_SEARCH_API_KEY || '',
              Accept: 'application/json',
            },
          },
        ),
    ],
    [
      'connector.search.searxng',
      'Recherche · SearXNG',
      'Moteur auto-hébergé ; aucune clé, une URL suffit.',
      ['SEARXNG_URL'],
      () =>
        probeHtml(
          `${String(env.SEARXNG_URL || '').replace(/\/$/, '')}/search?q=test&format=json`,
          { headers: { Accept: 'application/json' } },
        ),
    ],
  ]) {
    registry.register({
      id,
      kind: 'connector',
      label,
      description,
      requires,
      probe,
    });
  }

  // The enterprise catalogue is data-first: CRM, ERP, finance, commerce,
  // warehouses, databases, spreadsheets, support, marketing, project tools,
  // CDP/ELT and object storage. A connector without an installed adapter still
  // appears with an explicit failing health check instead of disappearing.
  // Credentials saved in the admin vault are overlaid here, so a connection
  // configured in the screen becomes ready without restarting from a .env. A
  // one-second cache keeps a 71-entry catalog from opening 71 SQLite handles.
  let storedCache = { at: 0, values: {} };
  const storedValues = () => {
    if (env !== process.env) return {};
    if (Date.now() - storedCache.at < 1_000) return storedCache.values;
    let values = {};
    try {
      values = allConnectionValues();
    } catch {
      // A missing or unreadable vault leaves the environment configuration in
      // charge; the admin screen reports the detail separately.
    }
    storedCache = { at: Date.now(), values };
    return values;
  };
  for (const entry of ENTERPRISE_CONNECTORS) {
    const effectiveEnv = () => ({
      ...env,
      ...(storedValues()[entry.id] || {}),
    });
    registry.register({
      id: `connector.enterprise.${entry.id}`,
      kind: 'connector',
      label: entry.label,
      description: entry.description,
      provider: entry.vendor,
      requires: entry.requires,
      readinessEnv: effectiveEnv,
      probe: () => entry.probe(effectiveEnv()),
    });
  }

  const skill = (declaration) =>
    registry.register({ kind: 'skill', ...declaration });

  skill({
    id: 'companies.find',
    label: 'Trouver des entreprises',
    description:
      'Un secteur et un lieu → entreprises du livre, avec recentrage carte.',
    input: {
      sector: {
        type: 'string',
        enum: SECTOR_IDS,
        description: 'Secteur normalisé',
      },
      city: { type: 'string', description: 'Ville du gazetteer' },
      lat: { type: 'number' },
      lon: { type: 'number' },
    },
    async run(input = {}) {
      const place = input.city ? `à ${input.city}` : 'de ma ville';
      const at =
        Number.isFinite(input.lat) && Number.isFinite(input.lon)
          ? { lat: input.lat, lon: input.lon }
          : null;
      return answerBusinessQuestion({
        message: `je cherche les ${input.sector || input.query || 'entreprises'} ${place}`,
        at,
        store: getStore(),
        agents: getAgents(),
      });
    },
  });

  skill({
    id: 'companies.targets',
    label: 'Trouver mes cibles',
    description:
      'Profil d’entreprise → segments acheteurs classés et marché adressable.',
    input: {
      product: {
        type: 'string',
        required: true,
        description: 'Ce que l’entreprise vend',
      },
      sector: { type: 'string', enum: SECTOR_IDS },
      city: { type: 'string' },
      lat: { type: 'number' },
      lon: { type: 'number' },
    },
    async run(input = {}) {
      const at =
        Number.isFinite(input.lat) && Number.isFinite(input.lon)
          ? { lat: input.lat, lon: input.lon }
          : null;
      return answerBusinessQuestion({
        message: `je suis une entreprise qui vend ${input.product || 'un produit'}, qui sont mes cibles ?`,
        at,
        store: getStore(),
        agents: getAgents(),
      });
    },
  });

  skill({
    id: 'market.summary',
    label: 'Panorama de marché',
    description:
      'Agrégats par secteur, revenu proxy et couverture des données sur un périmètre.',
    input: {
      city: { type: 'string' },
      sector: { type: 'string', enum: SECTOR_IDS },
      lat: { type: 'number' },
      lon: { type: 'number' },
    },
    async run(input = {}) {
      const at =
        Number.isFinite(input.lat) && Number.isFinite(input.lon)
          ? { lat: input.lat, lon: input.lon }
          : null;
      const scope = input.city ? `à ${input.city}` : 'sur ce périmètre';
      return answerBusinessQuestion({
        message: `combien d’entreprises par secteur ${scope}`,
        at,
        store: getStore(),
        agents: getAgents(),
      });
    },
  });

  skill({
    id: 'book.export',
    label: 'Exporter le livre',
    description:
      'Le livre courant en GeoJSON, prêt pour un build publié ou un SIG.',
    input: {},
    async run() {
      const rows = getStore()
        .search({ limit: 5000 })
        .filter((row) => row.lat != null && row.lon != null);
      return {
        type: 'FeatureCollection',
        generatedAt: new Date().toISOString(),
        count: rows.length,
        features: rows.map((row) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [row.lon, row.lat] },
          properties: {
            id: row.id,
            name: row.name,
            sector: row.sector,
            city: row.city,
            country: row.country,
            phone: row.phone,
            email: row.email,
            website: row.website,
            revenue: row.revenue,
            revenueBasis: row.revenueBasis,
            completeness: row.completeness,
            demo: row.demo,
          },
        })),
      };
    },
  });

  skill({
    id: 'agents.harvest',
    label: 'Lancer une collecte',
    description: 'Exécute un cycle de l’agent 1 tout de suite.',
    input: {},
    async run() {
      return { result: await getAgents().runHarvestCycle() };
    },
  });

  skill({
    id: 'agents.enrich',
    label: 'Lancer un enrichissement',
    description: 'Exécute un cycle de l’agent 2 tout de suite (1 à 5 fiches).',
    input: {
      limit: { type: 'number', description: 'Fiches à traiter, 1 à 5' },
    },
    async run(input = {}) {
      const limit = Math.max(1, Math.min(Number(input.limit) || 1, 5));
      return { result: await getAgents().runEnrichCycle({ limit }) };
    },
  });

  skill({
    id: 'registry.search',
    label: 'Interroger un registre',
    description:
      'Requête directe sur un registre branché, sans passer par la file.',
    input: {
      source: {
        type: 'string',
        required: true,
        enum: ['osm', 'gleif', 'annuaire', 'opencorporates', 'companieshouse'],
      },
      query: { type: 'string' },
      lat: { type: 'number' },
      lon: { type: 'number' },
      radiusKm: { type: 'number' },
    },
    async run(input = {}) {
      const result = await searchRegistry(input.source, {
        query: input.query || '',
        lat: input.lat,
        lon: input.lon,
        radiusKm: input.radiusKm,
        sector: input.sector || 'other',
        limit: 20,
      });
      return { note: result.note, companies: result.companies.slice(0, 20) };
    },
  });

  const useCase = (id, label, description, skills) =>
    registry.register({ id, kind: 'use-case', label, description, skills });

  useCase(
    'use-case.local-prospecting',
    'Prospection locale',
    'Trouver les entreprises d’un secteur autour d’une adresse, puis qualifier les cibles.',
    ['companies.find', 'companies.targets', 'agents.enrich'],
  );
  useCase(
    'use-case.international-expansion',
    'Expansion internationale',
    'Comparer les acheteurs d’un pays à l’autre et exporter le livre pour un plan terrain.',
    ['companies.targets', 'market.summary', 'book.export'],
  );
  useCase(
    'use-case.competitive-watch',
    'Veille concurrentielle',
    'Suivre l’arrivée de nouveaux acteurs d’un secteur et rafraîchir leurs fiches.',
    ['agents.harvest', 'companies.find', 'market.summary'],
  );
  useCase(
    'use-case.territory-planning',
    'Planification de territoire',
    'Densité d’un secteur par ville et couverture des données avant d’ouvrir un point de vente.',
    ['companies.find', 'market.summary'],
  );

  return registry;
}
