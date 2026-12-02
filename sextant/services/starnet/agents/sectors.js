/**
 * Sector vocabulary for the business-intelligence agents.
 *
 * One dictionary serves both agents: Agent 1 turns a sector into registry and
 * OpenStreetMap queries, Agent 2 turns the same sector into the product terms
 * it looks for on a company's public pages. `buyersOf` is what lets the chat
 * answer "who are my targets": it is the only place a commercial relationship
 * between two sectors is asserted, so it stays data rather than prompt text.
 *
 * Revenue per employee is a published-order-of-magnitude ratio, labelled as an
 * estimate everywhere it is used; it never replaces a reported figure.
 */

/** @typedef {{id: string, label: string, color: string, arpe: number}} Sector */

/** @type {Record<string, Sector>} */
export const SECTORS = Object.freeze({
  food: {
    id: 'food',
    label: 'Alimentation & gastronomie',
    color: '#f0a63c',
    arpe: 150_000,
  },
  hospitality: {
    id: 'hospitality',
    label: 'Hôtellerie & restauration',
    color: '#ff7a6b',
    arpe: 95_000,
  },
  retail: {
    id: 'retail',
    label: 'Commerce de détail',
    color: '#7fe3ff',
    arpe: 180_000,
  },
  wholesale: {
    id: 'wholesale',
    label: 'Négoce & distribution',
    color: '#6fd3a8',
    arpe: 420_000,
  },
  services: {
    id: 'services',
    label: 'Services aux entreprises',
    color: '#b8a4ff',
    arpe: 130_000,
  },
  industry: {
    id: 'industry',
    label: 'Industrie & fabrication',
    color: '#ffd166',
    arpe: 250_000,
  },
  tech: {
    id: 'tech',
    label: 'Technologie & logiciel',
    color: '#69b7ff',
    arpe: 230_000,
  },
  health: {
    id: 'health',
    label: 'Santé & bien-être',
    color: '#8fe388',
    arpe: 160_000,
  },
  beauty: {
    id: 'beauty',
    label: 'Beauté & cosmétique',
    color: '#ff9ecb',
    arpe: 120_000,
  },
  construction: {
    id: 'construction',
    label: 'Construction & BTP',
    color: '#c9a227',
    arpe: 210_000,
  },
  logistics: {
    id: 'logistics',
    label: 'Transport & logistique',
    color: '#9ad0ec',
    arpe: 200_000,
  },
  finance: {
    id: 'finance',
    label: 'Finance & assurance',
    color: '#a3d9a5',
    arpe: 340_000,
  },
  education: {
    id: 'education',
    label: 'Éducation & formation',
    color: '#c4b5fd',
    arpe: 90_000,
  },
  culture: {
    id: 'culture',
    label: 'Culture & événementiel',
    color: '#f4a4c0',
    arpe: 85_000,
  },
  agriculture: {
    id: 'agriculture',
    label: 'Agriculture & viticulture',
    color: '#a7c957',
    arpe: 140_000,
  },
  energy: {
    id: 'energy',
    label: 'Énergie & environnement',
    color: '#ffc46b',
    arpe: 400_000,
  },
  realestate: {
    id: 'realestate',
    label: 'Immobilier',
    color: '#d6c7a1',
    arpe: 280_000,
  },
  automotive: {
    id: 'automotive',
    label: 'Automobile & mobilité',
    color: '#8ab6d6',
    arpe: 260_000,
  },
  media: {
    id: 'media',
    label: 'Médias & communication',
    color: '#d0a2f7',
    arpe: 140_000,
  },
  public: {
    id: 'public',
    label: 'Secteur public & association',
    color: '#9ca6b0',
    arpe: 80_000,
  },
  other: {
    id: 'other',
    label: 'Autre',
    color: '#9ca6b0',
    arpe: 120_000,
  },
});

export const SECTOR_IDS = Object.freeze(Object.keys(SECTORS));

export function sectorOf(id) {
  return SECTORS[id] || SECTORS.other;
}

/**
 * Search vocabulary per sector. `terms` feed text search (registry name
 * filters, the chat parser and product extraction), `osm` holds OpenStreetMap
 * tag selectors Agent 1 uses to find physical businesses.
 * @type {Record<string, {terms: string[], osm: string[], subsectors: Record<string, string[]>}>}
 */
export const SECTOR_VOCABULARY = Object.freeze({
  food: {
    terms: [
      'chocolatier',
      'chocolaterie',
      'pâtisserie',
      'boulangerie',
      'fromagerie',
      'épicerie fine',
      'torréfacteur',
      'confiserie',
      'traiteur',
      'chocolate',
      'bakery',
      'pastry',
      'delicatessen',
    ],
    osm: [
      '["shop"~"^(confectionery|pastry|bakery|cheese|deli|greengrocer|butcher|seafood|coffee)$",i]',
      '["craft"~"^(confectionery|bakery|brewery|winery)$",i]',
      '["name"~"chocolat|chocolate|cacao|pâtisserie|patisserie|boulangerie|bakery",i]',
    ],
    subsectors: {
      chocolate: ['chocolat', 'chocolate', 'cacao', 'confiserie'],
      bakery: ['boulangerie', 'bakery', 'pain', 'bread'],
      pastry: ['pâtisserie', 'patisserie', 'pastry', 'cake'],
      cheese: ['fromage', 'fromagerie', 'cheese'],
      coffee: ['café', 'coffee', 'torréfacteur', 'roaster'],
      delicatessen: ['épicerie', 'delicatessen', 'traiteur', 'fine food'],
    },
  },
  hospitality: {
    terms: [
      'restaurant',
      'hôtel',
      'hotel',
      'café',
      'brasserie',
      'traiteur',
      'catering',
      'bistrot',
      'bar',
    ],
    osm: [
      '["amenity"~"^(restaurant|cafe|bar|fast_food|biergarten)$",i]',
      '["tourism"~"^(hotel|guest_house|hostel)$",i]',
    ],
    subsectors: {
      restaurant: ['restaurant', 'bistrot', 'brasserie', 'dining'],
      hotel: ['hôtel', 'hotel', 'hostellerie'],
      cafe: ['café', 'cafe', 'coffee shop', 'salon de thé'],
      catering: ['traiteur', 'catering', 'événementiel culinaire'],
    },
  },
  retail: {
    terms: [
      'boutique',
      'magasin',
      'retail',
      'concept store',
      'épicerie',
      'shop',
      'librairie',
      'fleuriste',
    ],
    osm: [
      '["shop"~"^(clothes|gift|books|florist|jewelry|toys|sports|furniture|houseware|department_store|convenience|general)$",i]',
    ],
    subsectors: {
      boutique: ['boutique', 'concept store', 'shop'],
      grocery: ['épicerie', 'grocery', 'alimentation'],
      gift: ['cadeau', 'gift', 'souvenir'],
    },
  },
  wholesale: {
    terms: ['grossiste', 'distributeur', 'wholesale', 'importateur', 'négoce'],
    osm: [
      '["office"~"^(company|wholesale)$",i]',
      '["shop"~"^(wholesale|trade)$",i]',
    ],
    subsectors: {
      wholesale: ['grossiste', 'wholesale', 'distribution', 'négoce'],
    },
  },
  services: {
    terms: [
      'conseil',
      'consulting',
      'agence',
      'communication',
      'comptabilité',
      'avocat',
      'marketing',
      'freelance',
    ],
    osm: [
      '["office"~"^(consulting|company|advertising_agency|accountant|lawyer|marketing|it)$",i]',
    ],
    subsectors: {
      consulting: ['conseil', 'consulting', 'stratégie'],
      marketing: ['marketing', 'communication', 'publicité'],
      accounting: ['comptabilité', 'expertise comptable', 'accounting'],
      legal: ['avocat', 'juridique', 'legal'],
    },
  },
  industry: {
    terms: [
      'usine',
      'manufacture',
      'fabricant',
      'manufacturing',
      'production',
      'atelier',
      'industrie',
    ],
    osm: ['["man_made"="works",i]', '["office"="manufacturer",i]'],
    subsectors: {
      manufacturing: ['fabrication', 'manufacture', 'usine', 'production'],
      craft: ['atelier', 'artisan', 'craft'],
    },
  },
  tech: {
    terms: [
      'logiciel',
      'saas',
      'startup',
      'software',
      'édition logicielle',
      'technologie',
    ],
    osm: ['["office"="it",i]', '["office"="software",i]'],
    subsectors: {
      software: ['logiciel', 'software', 'saas', 'application'],
      services: ['services numériques', 'digital', 'intégration'],
    },
  },
  health: {
    terms: ['pharmacie', 'clinique', 'cabinet médical', 'santé', 'health'],
    osm: ['["amenity"~"^(pharmacy|clinic|doctors|dentist|veterinary)$",i]'],
    subsectors: {
      pharmacy: ['pharmacie', 'pharmacy'],
      clinic: ['clinique', 'clinic', 'cabinet'],
    },
  },
  beauty: {
    terms: ['coiffeur', 'institut de beauté', 'spa', 'cosmétique', 'beauty'],
    osm: ['["shop"~"^(beauty|hairdresser|cosmetics|perfumery)$",i]'],
    subsectors: {
      salon: ['coiffeur', 'coiffure', 'hairdresser'],
      cosmetics: ['cosmétique', 'parfumerie', 'cosmetics'],
    },
  },
  construction: {
    terms: ['construction', 'bâtiment', 'travaux', 'rénovation', 'btp'],
    osm: [
      '["craft"~"^(builder|carpenter|electrician|plumber|roofer|painter)$",i]',
    ],
    subsectors: {
      building: ['bâtiment', 'construction', 'gros œuvre'],
      renovation: ['rénovation', 'travaux', 'renovation'],
    },
  },
  logistics: {
    terms: ['transport', 'logistique', 'livraison', 'freight', 'déménagement'],
    osm: ['["office"="logistics",i]', '["amenity"="courier",i]'],
    subsectors: {
      freight: ['transport', 'freight', 'fret'],
      delivery: ['livraison', 'delivery', 'coursier'],
    },
  },
  finance: {
    terms: ['banque', 'assurance', 'courtier', 'finance', 'comptable'],
    osm: [
      '["office"~"^(financial|insurance|financial_advisor)$",i]',
      '["amenity"="bank",i]',
    ],
    subsectors: {
      banking: ['banque', 'bank', 'crédit'],
      insurance: ['assurance', 'insurance', 'courtage'],
    },
  },
  education: {
    terms: ['école', 'formation', 'université', 'school', 'training'],
    osm: [
      '["amenity"~"^(school|college|university|language_school|training)$",i]',
    ],
    subsectors: {
      school: ['école', 'school', 'université'],
      training: ['formation', 'training', 'coaching'],
    },
  },
  culture: {
    terms: ['musée', 'galerie', 'théâtre', 'événementiel', 'gallery', 'museum'],
    osm: ['["tourism"~"^(museum|gallery)$",i]', '["amenity"="theatre",i]'],
    subsectors: {
      gallery: ['galerie', 'gallery', 'art'],
      events: ['événementiel', 'events', 'spectacle'],
    },
  },
  agriculture: {
    terms: [
      'exploitation agricole',
      'vignoble',
      'ferme',
      'domaine',
      'agriculture',
    ],
    osm: [
      '["landuse"="farmyard",i]',
      '["craft"="winery",i]',
      '["shop"="wine",i]',
    ],
    subsectors: {
      winery: ['vignoble', 'vin', 'winery', 'domaine'],
      farm: ['ferme', 'farm', 'exploitation'],
    },
  },
  energy: {
    terms: ['énergie', 'solaire', 'éolien', 'environnement', 'energy'],
    osm: ['["office"="energy_supplier",i]', '["power"="plant",i]'],
    subsectors: {
      renewables: ['solaire', 'éolien', 'renouvelable', 'solar'],
      utilities: ['énergie', 'utility', 'réseau'],
    },
  },
  realestate: {
    terms: ['agence immobilière', 'immobilier', 'promoteur', 'real estate'],
    osm: ['["office"="estate_agent",i]'],
    subsectors: {
      agency: ['agence immobilière', 'estate agent', 'immobilier'],
    },
  },
  automotive: {
    terms: ['garage', 'concessionnaire', 'automobile', 'réparation auto'],
    osm: ['["shop"~"^(car|car_repair|car_parts|motorcycle)$",i]'],
    subsectors: {
      dealer: ['concessionnaire', 'dealer', 'automobile'],
      repair: ['garage', 'réparation', 'repair'],
    },
  },
  media: {
    terms: ['média', 'production audiovisuelle', 'édition', 'presse', 'media'],
    osm: ['["office"="newspaper",i]', '["amenity"="studio",i]'],
    subsectors: {
      publishing: ['édition', 'édition', 'publishing', 'presse'],
      production: ['production', 'studio', 'audiovisuel'],
    },
  },
});

/**
 * Who buys from whom. Weight is the strength of the fit, `why` is the reason
 * the chat shows next to a segment. Deliberately coarse: it is a starting
 * hypothesis an operator can check against the mapped companies, never a
 * claim about any single business.
 * @type {Record<string, {sector: string, subsector?: string, weight: number, why: string}[]>}
 */
export const BUYER_GRAPH = Object.freeze({
  'food.chocolate': [
    {
      sector: 'hospitality',
      weight: 0.95,
      why: 'hôtels, restaurants et cafés achètent des produits de confiserie et des cadeaux d’accueil',
    },
    {
      sector: 'retail',
      weight: 0.9,
      why: 'boutiques et concept stores revendent des coffrets et des tablettes',
    },
    {
      sector: 'wholesale',
      weight: 0.85,
      why: 'grossistes et distributeurs référencent des gammes complètes',
    },
    {
      sector: 'services',
      weight: 0.6,
      why: 'cadeaux d’entreprise et opérations commerciales de fin d’année',
    },
    {
      sector: 'culture',
      weight: 0.45,
      why: 'boutiques de musées, galeries et événementiel',
    },
  ],
  'food.bakery': [
    {
      sector: 'hospitality',
      weight: 0.9,
      why: 'restauration et hôtellerie achètent du pain et de la viennoiserie',
    },
    {
      sector: 'retail',
      weight: 0.8,
      why: 'épiceries et supérettes revendent du pain frais',
    },
    {
      sector: 'public',
      weight: 0.5,
      why: 'cantines scolaires et collectivités',
    },
  ],
  'food.pastry': [
    {
      sector: 'hospitality',
      weight: 0.9,
      why: 'hôtels et restaurants achètent des desserts et pièces montées',
    },
    { sector: 'culture', weight: 0.5, why: 'galeries et événements culturels' },
    {
      sector: 'services',
      weight: 0.55,
      why: 'traiteur d’entreprise et séminaires',
    },
  ],
  'hospitality.restaurant': [
    {
      sector: 'wholesale',
      weight: 0.9,
      why: 'fournisseurs alimentaires et boissons',
    },
    { sector: 'food', weight: 0.75, why: 'producteurs locaux et artisans' },
    {
      sector: 'logistics',
      weight: 0.5,
      why: 'livraison de denrées et de matériel',
    },
  ],
  'retail.boutique': [
    {
      sector: 'wholesale',
      weight: 0.9,
      why: 'approvisionnement en produits finis',
    },
    {
      sector: 'industry',
      weight: 0.6,
      why: 'fabricants et marques en marque blanche',
    },
    {
      sector: 'logistics',
      weight: 0.55,
      why: 'expédition et gestion des stocks',
    },
  ],
  'industry.manufacturing': [
    {
      sector: 'wholesale',
      weight: 0.9,
      why: 'réseaux de distribution et négoce',
    },
    { sector: 'construction', weight: 0.6, why: 'matériaux et sous-traitance' },
    {
      sector: 'logistics',
      weight: 0.7,
      why: 'fret, entreposage et dernier kilomètre',
    },
  ],
  'tech.software': [
    {
      sector: 'services',
      weight: 0.85,
      why: 'cabinets de conseil revendent et intègrent le logiciel',
    },
    {
      sector: 'finance',
      weight: 0.6,
      why: 'secteurs à forte intensité de données',
    },
    {
      sector: 'industry',
      weight: 0.65,
      why: 'digitalisation des sites de production',
    },
  ],
  'logistics.freight': [
    { sector: 'industry', weight: 0.9, why: 'expéditions de production' },
    {
      sector: 'retail',
      weight: 0.85,
      why: 'réapprovisionnement des points de vente',
    },
    { sector: 'wholesale', weight: 0.8, why: 'flux de distribution' },
  ],
  'beauty.cosmetics': [
    { sector: 'retail', weight: 0.9, why: 'parfumeries et concept stores' },
    { sector: 'hospitality', weight: 0.6, why: 'spas et hôtels' },
    { sector: 'wholesale', weight: 0.7, why: 'distributeurs sélectifs' },
  ],
  'construction.building': [
    { sector: 'realestate', weight: 0.9, why: 'promoteurs et bailleurs' },
    { sector: 'public', weight: 0.7, why: 'marchés publics de travaux' },
    { sector: 'industry', weight: 0.55, why: 'matériaux et équipements' },
  ],
});

/**
 * Target segments for a company profile. A company whose sector has no
 * explicit row still gets generic segments, so the answer is never empty.
 * @param {string} sector
 * @param {string|null} subsector
 */
export function buyersOf(sector, subsector = null) {
  const specific = subsector ? BUYER_GRAPH[`${sector}.${subsector}`] : null;
  if (specific) return specific;
  return [
    {
      sector: 'wholesale',
      weight: 0.6,
      why: 'distributeurs et grossistes du même pays',
    },
    { sector: 'retail', weight: 0.55, why: 'points de vente de proximité' },
    {
      sector: 'services',
      weight: 0.4,
      why: 'entreprises de services cherchant un fournisseur',
    },
  ];
}

/**
 * Sector and subsector for free text, in the order the vocabulary declares.
 * Unknown text keeps the caller's fallback rather than inventing a sector.
 * @param {string} text
 * @param {string} [fallback]
 */
export function inferSector(text, fallback = 'other') {
  const haystack = String(text || '').toLowerCase();
  if (!haystack.trim()) return { sector: fallback, subsector: null, score: 0 };
  let best = { sector: fallback, subsector: null, score: 0 };
  for (const [sectorId, vocabulary] of Object.entries(SECTOR_VOCABULARY)) {
    for (const term of vocabulary.terms) {
      if (!haystack.includes(term.toLowerCase())) continue;
      const length = term.length;
      if (length > best.score)
        best = { sector: sectorId, subsector: null, score: length };
    }
    for (const [subsector, terms] of Object.entries(vocabulary.subsectors)) {
      for (const term of terms) {
        if (!haystack.includes(term.toLowerCase())) continue;
        const length = term.length + 4;
        if (length > best.score)
          best = { sector: sectorId, subsector, score: length };
      }
    }
  }
  return best;
}

/** Country names and codes the agents understand in free text. */
export const COUNTRY_ALIASES = Object.freeze({
  fr: ['fr', 'france', 'français', 'francais', 'french'],
  be: ['be', 'belgique', 'belgium', 'belge'],
  ch: ['ch', 'suisse', 'switzerland', 'suisse'],
  ca: ['ca', 'canada', 'quebec', 'québec'],
  us: ['us', 'usa', 'états-unis', 'etats-unis', 'united states', 'america'],
  gb: ['gb', 'uk', 'royaume-uni', 'united kingdom', 'england', 'angleterre'],
  de: ['de', 'allemagne', 'germany', 'deutschland'],
  es: ['es', 'espagne', 'spain'],
  it: ['it', 'italie', 'italy'],
  pt: ['pt', 'portugal'],
  ma: ['ma', 'maroc', 'morocco'],
  sn: ['sn', 'sénégal', 'senegal'],
  ci: ['ci', 'côte d’ivoire', "cote d'ivoire", 'ivory coast'],
  ae: ['ae', 'émirats', 'emirats', 'uae', 'dubai', 'dubaï'],
  jp: ['jp', 'japon', 'japan'],
  sg: ['sg', 'singapour', 'singapore'],
  br: ['br', 'brésil', 'bresil', 'brazil'],
  mx: ['mx', 'mexique', 'mexico'],
  au: ['au', 'australie', 'australia'],
  nl: ['nl', 'pays-bas', 'netherlands', 'holland'],
});

export function inferCountry(text, fallback = null) {
  const haystack = ` ${String(text || '').toLowerCase()} `;
  for (const [code, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (
      aliases.some(
        (alias) =>
          haystack.includes(` ${alias} `) || haystack.includes(`${alias},`),
      )
    )
      return code.toUpperCase();
  }
  return fallback;
}

/**
 * Gazetteer used to resolve "ma ville" and to seed Agent 1's coverage. Small
 * and explicit on purpose: a city the operator adds here starts being
 * harvested, and nothing else does.
 * @type {{name: string, country: string, lat: number, lon: number, radiusKm: number}[]}
 */
export const CITIES = Object.freeze([
  { name: 'Paris', country: 'FR', lat: 48.8566, lon: 2.3522, radiusKm: 12 },
  { name: 'Lyon', country: 'FR', lat: 45.764, lon: 4.8357, radiusKm: 10 },
  { name: 'Marseille', country: 'FR', lat: 43.2965, lon: 5.3698, radiusKm: 10 },
  { name: 'Bordeaux', country: 'FR', lat: 44.8378, lon: -0.5792, radiusKm: 10 },
  { name: 'Toulouse', country: 'FR', lat: 43.6047, lon: 1.4442, radiusKm: 10 },
  { name: 'Lille', country: 'FR', lat: 50.6292, lon: 3.0573, radiusKm: 10 },
  { name: 'Nantes', country: 'FR', lat: 47.2184, lon: -1.5536, radiusKm: 10 },
  {
    name: 'Strasbourg',
    country: 'FR',
    lat: 48.5734,
    lon: 7.7521,
    radiusKm: 10,
  },
  { name: 'Bruxelles', country: 'BE', lat: 50.8503, lon: 4.3517, radiusKm: 12 },
  { name: 'Genève', country: 'CH', lat: 46.2044, lon: 6.1432, radiusKm: 8 },
  { name: 'Zurich', country: 'CH', lat: 47.3769, lon: 8.5417, radiusKm: 10 },
  { name: 'Londres', country: 'GB', lat: 51.5074, lon: -0.1278, radiusKm: 15 },
  { name: 'Berlin', country: 'DE', lat: 52.52, lon: 13.405, radiusKm: 12 },
  { name: 'Munich', country: 'DE', lat: 48.1351, lon: 11.582, radiusKm: 10 },
  { name: 'Madrid', country: 'ES', lat: 40.4168, lon: -3.7038, radiusKm: 12 },
  { name: 'Barcelone', country: 'ES', lat: 41.3874, lon: 2.1686, radiusKm: 10 },
  { name: 'Milan', country: 'IT', lat: 45.4642, lon: 9.19, radiusKm: 10 },
  { name: 'Lisbonne', country: 'PT', lat: 38.7223, lon: -9.1393, radiusKm: 10 },
  { name: 'Amsterdam', country: 'NL', lat: 52.3676, lon: 4.9041, radiusKm: 10 },
  {
    name: 'Copenhague',
    country: 'DK',
    lat: 55.6761,
    lon: 12.5683,
    radiusKm: 10,
  },
  { name: 'New York', country: 'US', lat: 40.7128, lon: -74.006, radiusKm: 15 },
  {
    name: 'San Francisco',
    country: 'US',
    lat: 37.7749,
    lon: -122.4194,
    radiusKm: 12,
  },
  {
    name: 'Montréal',
    country: 'CA',
    lat: 45.5019,
    lon: -73.5674,
    radiusKm: 12,
  },
  { name: 'Toronto', country: 'CA', lat: 43.6532, lon: -79.3832, radiusKm: 15 },
  { name: 'Mexico', country: 'MX', lat: 19.4326, lon: -99.1332, radiusKm: 15 },
  {
    name: 'São Paulo',
    country: 'BR',
    lat: -23.5505,
    lon: -46.6333,
    radiusKm: 18,
  },
  {
    name: 'Casablanca',
    country: 'MA',
    lat: 33.5731,
    lon: -7.5898,
    radiusKm: 12,
  },
  { name: 'Dakar', country: 'SN', lat: 14.7167, lon: -17.4677, radiusKm: 10 },
  { name: 'Abidjan', country: 'CI', lat: 5.36, lon: -4.0083, radiusKm: 12 },
  { name: 'Dubaï', country: 'AE', lat: 25.2048, lon: 55.2708, radiusKm: 15 },
  { name: 'Tokyo', country: 'JP', lat: 35.6762, lon: 139.6503, radiusKm: 20 },
  {
    name: 'Singapour',
    country: 'SG',
    lat: 1.3521,
    lon: 103.8198,
    radiusKm: 12,
  },
  { name: 'Sydney', country: 'AU', lat: -33.8688, lon: 151.2093, radiusKm: 15 },
  // Worldwide coverage: one anchor per major market, so the country army and
  // the harvester both have a real point to work from outside Western Europe.
  { name: 'Lagos', country: 'NG', lat: 6.5244, lon: 3.3792, radiusKm: 14 },
  { name: 'Le Caire', country: 'EG', lat: 30.0444, lon: 31.2357, radiusKm: 15 },
  { name: 'Nairobi', country: 'KE', lat: -1.2921, lon: 36.8219, radiusKm: 12 },
  {
    name: 'Johannesburg',
    country: 'ZA',
    lat: -26.2041,
    lon: 28.0473,
    radiusKm: 15,
  },
  { name: 'Accra', country: 'GH', lat: 5.6037, lon: -0.187, radiusKm: 12 },
  { name: 'Tunis', country: 'TN', lat: 36.8065, lon: 10.1815, radiusKm: 10 },
  { name: 'Alger', country: 'DZ', lat: 36.7538, lon: 3.0588, radiusKm: 12 },
  { name: 'Kinshasa', country: 'CD', lat: -4.4419, lon: 15.2663, radiusKm: 14 },
  { name: 'Riyad', country: 'SA', lat: 24.7136, lon: 46.6753, radiusKm: 15 },
  { name: 'Tel Aviv', country: 'IL', lat: 32.0853, lon: 34.7818, radiusKm: 12 },
  { name: 'Istanbul', country: 'TR', lat: 41.0082, lon: 28.9784, radiusKm: 16 },
  { name: 'Téhéran', country: 'IR', lat: 35.6892, lon: 51.389, radiusKm: 15 },
  { name: 'Karachi', country: 'PK', lat: 24.8607, lon: 67.0011, radiusKm: 15 },
  { name: 'Mumbai', country: 'IN', lat: 19.076, lon: 72.8777, radiusKm: 16 },
  { name: 'Bangalore', country: 'IN', lat: 12.9716, lon: 77.5946, radiusKm: 15 },
  { name: 'Delhi', country: 'IN', lat: 28.6139, lon: 77.209, radiusKm: 16 },
  { name: 'Dacca', country: 'BD', lat: 23.8103, lon: 90.4125, radiusKm: 14 },
  { name: 'Bangkok', country: 'TH', lat: 13.7563, lon: 100.5018, radiusKm: 15 },
  { name: 'Jakarta', country: 'ID', lat: -6.2088, lon: 106.8456, radiusKm: 16 },
  { name: 'Manille', country: 'PH', lat: 14.5995, lon: 120.9842, radiusKm: 15 },
  { name: 'Hô Chi Minh-Ville', country: 'VN', lat: 10.8231, lon: 106.6297, radiusKm: 14 },
  { name: 'Kuala Lumpur', country: 'MY', lat: 3.139, lon: 101.6869, radiusKm: 13 },
  { name: 'Séoul', country: 'KR', lat: 37.5665, lon: 126.978, radiusKm: 16 },
  { name: 'Osaka', country: 'JP', lat: 34.6937, lon: 135.5023, radiusKm: 14 },
  { name: 'Shanghai', country: 'CN', lat: 31.2304, lon: 121.4737, radiusKm: 18 },
  { name: 'Pékin', country: 'CN', lat: 39.9042, lon: 116.4074, radiusKm: 18 },
  { name: 'Shenzhen', country: 'CN', lat: 22.5431, lon: 114.0579, radiusKm: 16 },
  { name: 'Hong Kong', country: 'HK', lat: 22.3193, lon: 114.1694, radiusKm: 12 },
  { name: 'Taipei', country: 'TW', lat: 25.033, lon: 121.5654, radiusKm: 12 },
  { name: 'Moscou', country: 'RU', lat: 55.7558, lon: 37.6173, radiusKm: 16 },
  { name: 'Varsovie', country: 'PL', lat: 52.2297, lon: 21.0122, radiusKm: 12 },
  { name: 'Prague', country: 'CZ', lat: 50.0755, lon: 14.4378, radiusKm: 11 },
  { name: 'Budapest', country: 'HU', lat: 47.4979, lon: 19.0402, radiusKm: 11 },
  { name: 'Bucarest', country: 'RO', lat: 44.4268, lon: 26.1025, radiusKm: 12 },
  { name: 'Athènes', country: 'GR', lat: 37.9838, lon: 23.7275, radiusKm: 11 },
  { name: 'Vienne', country: 'AT', lat: 48.2082, lon: 16.3738, radiusKm: 11 },
  { name: 'Stockholm', country: 'SE', lat: 59.3293, lon: 18.0686, radiusKm: 11 },
  { name: 'Oslo', country: 'NO', lat: 59.9139, lon: 10.7522, radiusKm: 11 },
  { name: 'Helsinki', country: 'FI', lat: 60.1699, lon: 24.9384, radiusKm: 10 },
  { name: 'Dublin', country: 'IE', lat: 53.3498, lon: -6.2603, radiusKm: 10 },
  { name: 'Bogotá', country: 'CO', lat: 4.711, lon: -74.0721, radiusKm: 15 },
  { name: 'Lima', country: 'PE', lat: -12.0464, lon: -77.0428, radiusKm: 14 },
  { name: 'Santiago', country: 'CL', lat: -33.4489, lon: -70.6693, radiusKm: 14 },
  { name: 'Buenos Aires', country: 'AR', lat: -34.6037, lon: -58.3816, radiusKm: 15 },
  { name: 'Rio de Janeiro', country: 'BR', lat: -22.9068, lon: -43.1729, radiusKm: 15 },
  { name: 'Houston', country: 'US', lat: 29.7604, lon: -95.3698, radiusKm: 16 },
  { name: 'Chicago', country: 'US', lat: 41.8781, lon: -87.6298, radiusKm: 16 },
  { name: 'Los Angeles', country: 'US', lat: 34.0522, lon: -118.2437, radiusKm: 18 },
  { name: 'Miami', country: 'US', lat: 25.7617, lon: -80.1918, radiusKm: 14 },
  { name: 'Vancouver', country: 'CA', lat: 49.2827, lon: -123.1207, radiusKm: 12 },
  { name: 'Auckland', country: 'NZ', lat: -36.8485, lon: 174.7633, radiusKm: 12 },
]);

/** French department prefixes the directory can be paged by, one task each. */
export const ANNUAIRE_DEPARTMENTS = Object.freeze([
  '75',
  '69',
  '13',
  '33',
  '31',
  '59',
  '44',
  '67',
  '06',
  '34',
  '35',
  '38',
  '76',
  '93',
  '92',
  '94',
  '78',
  '91',
  '95',
  '77',
]);

/** Nearest gazetteer city to a point, or null beyond `maxKm`. */
export function cityNear(lat, lon, maxKm = 120) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best = null;
  for (const city of CITIES) {
    const distance = haversineKm(lat, lon, city.lat, city.lon);
    if (!best || distance < best.distanceKm)
      best = { ...city, distanceKm: distance };
  }
  return best && best.distanceKm <= maxKm ? best : null;
}

/** City named in free text, if any. */
export function cityInText(text) {
  const haystack = String(text || '').toLowerCase();
  for (const city of CITIES) {
    if (haystack.includes(city.name.toLowerCase())) return city;
  }
  return null;
}

export function haversineKm(aLat, aLon, bLat, bLon) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
