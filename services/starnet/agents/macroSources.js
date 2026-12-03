/**
 * Sources macro France / Chine, classées par échelon réel.
 *
 * Un code postal n'est pas un échelon statistique : il ne porte pas, à lui
 * seul, la population ou le revenu. Ce catalogue sépare donc la géographie
 * postale (La Poste, GeoNames) des statistiques (commune, IRIS, comté,
 * préfecture, province). Une source `downloadable` ou `ready` n'est jamais
 * « importée » : l'import reste une opération explicite, avec sa licence.
 *
 * Les URL et licences sont vérifiées à la date d'audit. Les portails qui
 * changent d'API (NBS) restent `needs-adapter` tant qu'un connecteur n'a pas
 * été testé : on ne promet pas un import qui n'existe pas.
 */

export const MACRO_AUDIT_DATE = '2026-11-13';

export const MACRO_GRANULARITIES = Object.freeze([
  'postal',
  'iris',
  'commune',
  'county',
  'prefecture',
  'province',
  'grid',
]);

const LICENCES = Object.freeze({
  lov2: 'Licence Ouverte 2.0',
  odbl: 'ODbL 1.0',
  ccby: 'CC BY 4.0',
  mit: 'MIT',
  nbs: 'conditions du portail NBS',
  restricted: 'accès restreint / abonnement',
});

/**
 * @typedef {object} MacroSource
 * @property {string} id
 * @property {'FR'|'CN'} country
 * @property {string} label
 * @property {string} operator
 * @property {string} granularity
 * @property {string[]} indicators
 * @property {'open'|'open-api'|'account-required'|'paid'|'research'} access
 * @property {string} licence
 * @property {string} status
 * @property {string} endpoint
 * @property {string} format
 * @property {'postal'|'commune'|'iris'|'county'|'province'|'grid'|'none'} geometry
 * @property {string|null} joinKey
 * @property {string} note
 */

/** @type {ReadonlyArray<MacroSource>} */
export const MACRO_SOURCES = Object.freeze([
  {
    id: 'fr-postal-codes',
    country: 'FR',
    label: 'Base officielle des codes postaux',
    operator: 'La Poste',
    granularity: 'postal',
    indicators: ['code postal', 'commune INSEE', 'libellé d’acheminement'],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'reference',
    endpoint:
      'https://www.data.gouv.fr/datasets/base-officielle-des-codes-postaux/',
    format: 'CSV',
    geometry: 'none',
    joinKey: 'codePostal ↔ codeCommune',
    note: 'Référence d’adressage, sans population ni revenu. Les contours des codes postaux ne sont pas diffusés en open data par La Poste.',
  },
  {
    id: 'fr-api-geo-communes',
    country: 'FR',
    label: 'API Geo — communes, population et centres',
    operator: 'DINUM / IGN / INSEE',
    granularity: 'commune',
    indicators: ['population municipale', 'code postal', 'centre communal'],
    access: 'open-api',
    licence: LICENCES.lov2,
    status: 'ready',
    endpoint: 'https://geo.api.gouv.fr/communes',
    format: 'JSON',
    geometry: 'commune',
    joinKey: 'code INSEE',
    note: 'Source de la couche macro pour la France : la population est celle de la commune, jamais répartie arbitrairement entre ses codes postaux. Position au centre communal officiel.',
  },
  {
    id: 'fr-iris-population',
    country: 'FR',
    label: 'Population en 2022 — base infracommunale IRIS',
    operator: 'INSEE',
    granularity: 'iris',
    indicators: ['population', 'âge', 'sexe', 'ménages'],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint: 'https://www.insee.fr/fr/statistiques/8647014',
    format: 'CSV / XLSX (zip)',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: 'Le bon échelon statistique infracoutumier en France. Fichier lourd (22 Mo CSV) : import à déclencher explicitement, puis jointure sur le code IRIS.',
  },
  {
    id: 'fr-iris-activity',
    country: 'FR',
    label: 'Activité des résidents en 2022 — IRIS',
    operator: 'INSEE',
    granularity: 'iris',
    indicators: [
      'emploi',
      'chômage',
      'activité',
      'catégories socioprofessionnelles',
    ],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint: 'https://www.insee.fr/fr/statistiques/8647006',
    format: 'CSV / XLSX (zip)',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: 'Même géographie que la base population ; à importer avec le même référentiel IRIS pour éviter les millésimes mélangés.',
  },
  {
    id: 'fr-iris-housing',
    country: 'FR',
    label: 'Logements en 2022 — IRIS',
    operator: 'INSEE',
    granularity: 'iris',
    indicators: [
      'logements',
      'résidences principales',
      'occupation',
      'confort',
    ],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint: 'https://www.insee.fr/fr/statistiques/8647008',
    format: 'CSV / XLSX (zip)',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: 'Indicateurs de logement à l’IRIS ; ne pas les présenter comme un revenu.',
  },
  {
    id: 'fr-iris-diplomas',
    country: 'FR',
    label: 'Diplômes — Formation en 2022 — IRIS',
    operator: 'INSEE',
    granularity: 'iris',
    indicators: ['diplômes', 'scolarisation', 'formation'],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint: 'https://www.insee.fr/fr/statistiques/8647010',
    format: 'CSV / XLSX (zip)',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: 'Utile pour un profil social à l’IRIS, à ne pas confondre avec le revenu Filosofi.',
  },
  {
    id: 'fr-filosofi-iris',
    country: 'FR',
    label: 'Revenus, pauvreté et niveau de vie 2021 — IRIS',
    operator: 'INSEE (FiLoSoFi)',
    granularity: 'iris',
    indicators: [
      'revenu disponible',
      'niveau de vie',
      'taux de pauvreté',
      'déciles',
    ],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint: 'https://www.insee.fr/fr/statistiques/8229323',
    format: 'CSV / XLSX',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: 'Millésime 2021, dernier diffusé. Les indicateurs sont non sommables et soumis au secret statistique ; ne pas les agréger naïvement.',
  },
  {
    id: 'fr-filosofi-grid',
    country: 'FR',
    label: 'FiLoSoFi — données carroyées 200 m',
    operator: 'INSEE',
    granularity: 'grid',
    indicators: ['revenu', 'pauvreté', 'ménages', 'logement'],
    access: 'open',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint:
      'https://www.data.gouv.fr/datasets/revenus-pauvrete-et-niveau-de-vie-donnees-carroyees/',
    format: 'Shapefile / GeoPackage / CSV',
    geometry: 'grid',
    joinKey: 'carreau 200 m',
    note: 'Le carroyage permet d’approcher n’importe quel contour, y compris postal, sans prétendre que le revenu est publié au code postal.',
  },
  {
    id: 'fr-iris-contours',
    country: 'FR',
    label: 'Contours IRIS — IGN / INSEE',
    operator: 'IGN / INSEE',
    granularity: 'iris',
    indicators: ['géométrie IRIS', 'code commune', 'nom IRIS'],
    access: 'open-api',
    licence: LICENCES.lov2,
    status: 'downloadable',
    endpoint:
      'https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetCapabilities',
    format: 'WFS / GeoJSON / Shapefile',
    geometry: 'iris',
    joinKey: 'code IRIS',
    note: '49 386 entités IRIS disponibles via le WFS IGN. Sert à placer les statistiques IRIS sans fabriquer de centroïde.',
  },
  {
    id: 'fr-postal-map',
    country: 'FR',
    label: 'Fond de carte des codes postaux (Géoclip)',
    operator: 'Géoclip',
    granularity: 'postal',
    indicators: ['contour postal', 'population estimée', 'ménages estimés'],
    access: 'open',
    licence: LICENCES.odbl,
    status: 'needs-adapter',
    endpoint:
      'https://www.data.gouv.fr/datasets/fond-de-carte-des-codes-postaux/',
    format: 'Shapefile / MapInfo (zip)',
    geometry: 'postal',
    joinKey: 'code postal',
    note: 'Contours postaux utiles mais ressource 2025 introuvable (404) et licence ODbL avec partage à l’identique. À ne pas importer avant récupération d’un fichier vérifié.',
  },
  {
    id: 'cn-nbs-portal',
    country: 'CN',
    label: 'National Bureau of Statistics — portail de données',
    operator: 'NBS (Chine)',
    granularity: 'province',
    indicators: [
      'population',
      'PIB',
      'emploi',
      'revenus',
      'consommation',
      'production',
      'prix',
      'logement',
    ],
    access: 'open',
    licence: LICENCES.nbs,
    status: 'needs-adapter',
    endpoint: 'https://data.stats.gov.cn/english/',
    format: 'HTML / API',
    geometry: 'province',
    joinKey: 'code administratif',
    note: 'Source officielle de référence, mais l’ancien easyquery a été retiré en 2026 et la nouvelle API à UUID n’a pas encore de connecteur testé ici. Aucune donnée NBS n’est donc revendiquée comme importée.',
  },
  {
    id: 'cn-nbs-county',
    country: 'CN',
    label: 'NBS — statistiques de comté',
    operator: 'NBS (Chine)',
    granularity: 'county',
    indicators: [
      'population',
      'PIB',
      'industrie',
      'agriculture',
      'budget',
      'emploi',
    ],
    access: 'open',
    licence: LICENCES.nbs,
    status: 'needs-adapter',
    endpoint: 'https://data.stats.gov.cn/english/',
    format: 'HTML / API',
    geometry: 'county',
    joinKey: 'code administratif de comté',
    note: 'Échelon le plus fin réellement publié pour de nombreux indicateurs macro chinois. Le code postal n’est pas un échelon administratif chinois.',
  },
  {
    id: 'cn-census-county-2020',
    country: 'CN',
    label: 'Census county 2010–2020 — population et ménages',
    operator: 'Dong et al. (compilation de recensements)',
    granularity: 'county',
    indicators: [
      'population 2020',
      'population 2010',
      'taille moyenne des ménages',
      'sex-ratio',
      'structure par âge',
    ],
    access: 'open',
    licence: LICENCES.mit,
    status: 'ready',
    endpoint:
      'https://raw.githubusercontent.com/leiii/census/main/data/census/census_county_2010-2020_v1.csv',
    format: 'CSV + WKT',
    geometry: 'county',
    joinKey: 'code administratif de comté',
    note: '2 779 comtés avec population du recensement 2020 et géométrie WKT. Compilation académique (MIT) de gazettes officielles, pas une publication directe du NBS : la couche l’indique comme telle.',
  },
  {
    id: 'cn-geonames-postal',
    country: 'CN',
    label: 'GeoNames — codes postaux de Chine',
    operator: 'GeoNames',
    granularity: 'postal',
    indicators: ['code postal', 'lieu', 'préfecture', 'comté', 'coordonnées'],
    access: 'open',
    licence: LICENCES.ccby,
    status: 'ready',
    endpoint: 'https://download.geonames.org/export/zip/CN.zip',
    format: 'TSV (zip)',
    geometry: 'postal',
    joinKey: 'coordonnées → comté',
    note: '2 352 codes postaux, au niveau préfecture/comté, pas township. Les coordonnées sont celles de GeoNames ; la population jointe est celle du comté qui contient le point, avec cette base explicite.',
  },
  {
    id: 'cn-admin-divisions',
    country: 'CN',
    label: 'Divisions administratives — ministère des Affaires civiles',
    operator: 'Ministère des Affaires civiles (Chine)',
    granularity: 'county',
    indicators: [
      'province',
      'préfecture',
      'comté',
      'township',
      'code administratif',
    ],
    access: 'open',
    licence: 'conditions du portail',
    status: 'research',
    endpoint: 'https://www.mca.gov.cn/mzsj/xzqh/',
    format: 'HTML',
    geometry: 'county',
    joinKey: 'code administratif',
    note: 'Référentiel administratif à vérifier avant jointure : les codes et les limites changent, et le portail ne publie pas de licence commerciale explicite.',
  },
  {
    id: 'cn-china-data-lab',
    country: 'CN',
    label: 'China Data Lab — comtés et townships',
    operator: 'China Data Lab (UCSD)',
    granularity: 'county',
    indicators: ['population', 'recensement', 'géographie', 'socio-économique'],
    access: 'account-required',
    licence: LICENCES.restricted,
    status: 'needs-account',
    endpoint: 'https://chinadatalab.ucsd.edu/resources',
    format: 'portail / GIS',
    geometry: 'county',
    joinKey: 'code administratif',
    note: 'Couverture township intéressante mais accès soumis à compte et conditions universitaires. Aucun téléchargement automatique.',
  },
  {
    id: 'cn-china-data-online',
    country: 'CN',
    label: 'China Data Online — statistiques comté et ville',
    operator: 'China Data Online',
    granularity: 'county',
    indicators: [
      'population',
      'économie',
      'industrie',
      'statistiques annuelles',
    ],
    access: 'paid',
    licence: LICENCES.restricted,
    status: 'licensed',
    endpoint: 'https://www.china-data-online.com/',
    format: 'abonnement',
    geometry: 'county',
    joinKey: 'code administratif',
    note: 'Base commerciale : hors produit payant sans accord explicite du propriétaire. Conservée au catalogue pour ne pas la confondre avec l’open data.',
  },
  {
    id: 'cn-worldpop',
    country: 'CN',
    label: 'WorldPop — population maillée',
    operator: 'WorldPop',
    granularity: 'grid',
    indicators: ['population estimée', 'densité'],
    access: 'open',
    licence: LICENCES.ccby,
    status: 'downloadable',
    endpoint: 'https://www.worldpop.org/',
    format: 'GeoTIFF',
    geometry: 'grid',
    joinKey: 'raster / agrégation',
    note: 'Modèle estimé, pas un recensement. Si utilisé, la couche doit marquer `estimated` et ne jamais le présenter comme une valeur postale observée.',
  },
  {
    id: 'cn-ghsl',
    country: 'CN',
    label: 'GHSL — établissements humains et population',
    operator: 'Commission européenne (JRC)',
    granularity: 'grid',
    indicators: ['population', 'bâti', 'occupation du sol'],
    access: 'open',
    licence: LICENCES.ccby,
    status: 'downloadable',
    endpoint: 'https://ghsl.jrc.ec.europa.eu/',
    format: 'GeoTIFF / vector',
    geometry: 'grid',
    joinKey: 'raster / agrégation',
    note: 'Maillage mondial utile pour densifier la Chine rurale, mais ce sont des estimations spatiales, pas des chiffres publiés au code postal.',
  },
  {
    id: 'cn-osm-postal',
    country: 'CN',
    label: 'OpenStreetMap — limites et codes postaux',
    operator: 'OpenStreetMap',
    granularity: 'postal',
    indicators: ['limites administratives', 'codes postaux cartographiés'],
    access: 'open',
    licence: LICENCES.odbl,
    status: 'research',
    endpoint: 'https://www.openstreetmap.org/',
    format: 'PBF / API Overpass',
    geometry: 'postal',
    joinKey: 'code postal OSM',
    note: 'Couverture postale incomplète et variable selon les régions ; ODbL avec partage à l’identique. Ne pas présenter comme un référentiel officiel chinois.',
  },
]);

export function macroSourcesByCountry(country) {
  const normalized = String(country || '').toUpperCase();
  return MACRO_SOURCES.filter((source) => source.country === normalized);
}

export function macroSourceById(id) {
  return MACRO_SOURCES.find((source) => source.id === id) || null;
}

/** Summary used by the API and the layer, without dumping every source. */
export function macroSourceSummary() {
  const byCountry = {};
  const byGranularity = {};
  const byStatus = {};
  for (const source of MACRO_SOURCES) {
    byCountry[source.country] = (byCountry[source.country] || 0) + 1;
    byGranularity[source.granularity] =
      (byGranularity[source.granularity] || 0) + 1;
    byStatus[source.status] = (byStatus[source.status] || 0) + 1;
  }
  return Object.freeze({
    auditDate: MACRO_AUDIT_DATE,
    total: MACRO_SOURCES.length,
    byCountry,
    byGranularity,
    byStatus,
    note: 'Un statut `ready` ou `downloadable` ne signifie pas importé. Les sources IRIS, FiLoSoFi et NBS restent des imports explicites.',
  });
}
