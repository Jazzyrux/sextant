/**
 * The world's company registers, one entry per jurisdiction.
 *
 * Agent 1 used to walk a list of *sources* (OSM, GLEIF, the French directory).
 * That was the wrong unit: every country publishes its own register, with its own
 * access model, and the agent's first job is to know which one applies before it
 * fetches anything. This file is that knowledge, and the only place it lives.
 *
 * Access is the operational question, not the legal one:
 *  - `open-bulk`  a complete dataset can be downloaded, no key
 *  - `open-api`   a documented API answers, free, possibly with an account or key
 *  - `search`     a public web search exists but there is no bulk or API
 *  - `paid`       official data is sold (per request, per document, or licensed)
 *  - `fragmented` no single national register (states, provinces, emirates)
 *
 * A `search` register is not useless: it is where the enrichment swarm reads a
 * company's identity, and where a human request is filed when the volume matters.
 * What this file refuses to do is call a register "available" when it is not.
 *
 * Coordinates are approximate country centres: they place a coverage dot, not a
 * company. They are never used to compute a distance.
 */

export const REGISTER_ACCESS = Object.freeze({
  OPEN_BULK: 'open-bulk',
  OPEN_API: 'open-api',
  SEARCH: 'search',
  PAID: 'paid',
  FRAGMENTED: 'fragmented',
});

export const ACCESS_ORDER = Object.freeze([
  REGISTER_ACCESS.OPEN_BULK,
  REGISTER_ACCESS.OPEN_API,
  REGISTER_ACCESS.SEARCH,
  REGISTER_ACCESS.PAID,
  REGISTER_ACCESS.FRAGMENTED,
]);

/** How a register can be harvested, in the order the agents try it. */
export const ACCESS_LABELS = Object.freeze({
  'open-bulk': 'Full dataset downloadable',
  'open-api': 'Free API',
  search: 'Public search only',
  paid: 'Paid access',
  fragmented: 'Fragmented by state or region',
});

/**
 * One entry per country. `fields` lists what the register itself publishes
 * beyond legal identity, which is what the enrichment swarm can rely on there;
 * a field absent from the list is researched, never assumed.
 */
export const WORLD_REGISTERS = Object.freeze([
  {
    country: 'FR',
    name: 'France',
    register: 'SIRENE',
    native: 'Répertoire SIRENE',
    operator: 'Insee',
    url: 'https://annuaire-entreprises.data.gouv.fr',
    bulk: 'https://www.data.gouv.fr/fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret/',
    access: 'open-api',
    licence: 'Licence Ouverte 2.0',
    fields: ['siren', 'siret', 'naf', 'employees', 'director', 'address'],
    note: 'API Sirene gratuite avec compte Insee (30 req/min) et fichiers stock complets ; l’Annuaire des entreprises expose en plus les dirigeants.',
    lat: 46.6,
    lon: 2.4,
  },
  {
    country: 'GB',
    name: 'United Kingdom',
    register: 'Companies House',
    native: 'Companies House',
    operator: 'Companies House',
    url: 'https://find-and-update.company-information.service.gov.uk',
    api: 'https://api.companieshouse.gov.uk',
    access: 'open-api',
    key: 'COMPANIES_HOUSE_API_KEY',
    licence: 'Open Government Licence v3.0',
    fields: ['company number', 'sic', 'officers', 'accounts', 'address'],
    note: 'API gratuite avec clé (inscription immédiate) ; le fichier mensuel complet est gratuit et sans compte.',
    lat: 54.2,
    lon: -2.9,
  },
  {
    country: 'DE',
    name: 'Germany',
    register: 'Handelsregister',
    native: 'Handelsregister',
    operator: 'Justizverwaltungen der Länder',
    url: 'https://www.handelsregister.de',
    access: 'search',
    fields: ['hrb', 'legal form', 'managing directors', 'address'],
    note: 'Recherche publique gratuite ; pas d’API officielle. Les jeux OpenRegister/OffeneRegister couvrent une partie des Länder.',
    lat: 51.1,
    lon: 10.4,
  },
  {
    country: 'NL',
    name: 'Netherlands',
    register: 'KVK Handelsregister',
    native: 'Handelsregister',
    operator: 'Kamer van Koophandel',
    url: 'https://www.kvk.nl/zoeken',
    api: 'https://developers.kvk.nl',
    access: 'paid',
    licence: 'KVK terms',
    fields: ['kvk number', 'sbi', 'branch', 'address'],
    note: 'API officielle payante ; la recherche web est libre mais limitée.',
    lat: 52.2,
    lon: 5.3,
  },
  {
    country: 'BE',
    name: 'Belgium',
    register: 'KBO/BCE',
    native: 'Kruispuntbank van Ondernemingen',
    operator: 'FPS Economy',
    url: 'https://kbopub.economie.fgov.be',
    access: 'open-api',
    licence: 'Open data',
    fields: ['kbo number', 'nacеbel', 'legal form', 'address'],
    note: 'Recherche publique sans compte ; le dump open data complet demande une inscription gratuite.',
    lat: 50.6,
    lon: 4.6,
  },
  {
    country: 'LU',
    name: 'Luxembourg',
    register: 'RCS',
    native: 'Registre de commerce et des sociétés',
    operator: 'Luxembourg Business Registers',
    url: 'https://www.lbr.lu',
    access: 'paid',
    fields: ['rcs number', 'legal form', 'directors', 'accounts'],
    note: 'Extraits et documents payants ; la recherche de base est libre.',
    lat: 49.8,
    lon: 6.1,
  },
  {
    country: 'CH',
    name: 'Switzerland',
    register: 'Zefix',
    native: 'Handelsregister',
    operator: 'Bundesamt für Justiz',
    url: 'https://www.zefix.ch',
    api: 'https://www.zefix.ch/ZefixPublicREST',
    access: 'open-api',
    fields: ['uid', 'legal form', 'directors', 'address', 'capital'],
    note: 'Recherche web publique sans compte ; l’API ZefixPublicREST a répondu 401 le 12/11/2026 : aucune collecte machine tant qu’un accès n’est pas obtenu.',
    lat: 46.8,
    lon: 8.2,
  },
  {
    country: 'AT',
    name: 'Austria',
    register: 'Firmenbuch',
    native: 'Firmenbuch',
    operator: 'Bundesministerium für Justiz',
    url: 'https://justizonline.gv.at',
    access: 'paid',
    fields: ['fn', 'legal form', 'managing directors', 'address'],
    note: 'Extraits payants ; la recherche de base est publique.',
    lat: 47.6,
    lon: 14.1,
  },
  {
    country: 'IE',
    name: 'Ireland',
    register: 'CRO',
    native: 'Companies Registration Office',
    operator: 'CRO',
    url: 'https://core.cro.ie',
    access: 'paid',
    fields: ['cro number', 'company type', 'directors', 'accounts'],
    note: 'Recherche gratuite, documents et jeux de données payants.',
    lat: 53.2,
    lon: -8.2,
  },
  {
    country: 'ES',
    name: 'Spain',
    register: 'BORME',
    native: 'Boletín Oficial del Registro Mercantil',
    operator: 'Registradores de España',
    url: 'https://www.boe.es/diario_borme',
    access: 'open-bulk',
    licence: 'Reuse of BORME',
    fields: ['cif', 'legal form', 'administrators', 'address', 'capital'],
    note: 'Le BORME publie chaque jour les actes déposés, en XML ouvert ; le registre mercantile lui-même reste payant.',
    lat: 40.2,
    lon: -3.7,
  },
  {
    country: 'PT',
    name: 'Portugal',
    register: 'Registo Comercial',
    native: 'Certidão Permanente',
    operator: 'IRN / Justiça',
    url: 'https://www.registocomercialonline.mj.pt',
    access: 'paid',
    fields: ['nipc', 'legal form', 'managers', 'address'],
    note: 'Certidões payantes ; recherche publique limitée.',
    lat: 39.6,
    lon: -8.0,
  },
  {
    country: 'IT',
    name: 'Italy',
    register: 'Registro Imprese',
    native: 'Registro delle imprese',
    operator: 'InfoCamere / Camere di Commercio',
    url: 'https://www.registroimprese.it',
    access: 'paid',
    fields: ['rea', 'ateco', 'directors', 'accounts', 'address'],
    note: 'Données officielles vendues au document ; la recherche de base est libre.',
    lat: 42.8,
    lon: 12.5,
  },
  {
    country: 'SE',
    name: 'Sweden',
    register: 'Bolagsverket',
    native: 'Bolagsverket',
    operator: 'Bolagsverket',
    url: 'https://bolagsverket.se',
    api: 'https://bolagsverket.se/apierochoppnadata',
    access: 'open-api',
    fields: ['organisationsnummer', 'legal form', 'board', 'accounts'],
    note: 'Portail d’API et de jeux ouverts (CC0) sur les sociétés et leurs comptes ; le statut sans clé de l’API n’a pas été vérifié depuis cette machine.',
    lat: 62.0,
    lon: 15.0,
  },
  {
    country: 'NO',
    name: 'Norway',
    register: 'Enhetsregisteret',
    native: 'Enhetsregisteret',
    operator: 'Brønnøysundregistrene',
    url: 'https://www.brreg.no',
    api: 'https://data.brreg.no/enhetsregisteret/api',
    access: 'open-api',
    licence: 'NLOD 2.0',
    fields: ['organisasjonsnummer', 'nace', 'employees', 'address', 'roles'],
    note: 'API ouverte sans clé, téléchargement complet JSON/CSV, mises à jour quotidiennes.',
    lat: 64.5,
    lon: 11.0,
  },
  {
    country: 'DK',
    name: 'Denmark',
    register: 'CVR',
    native: 'Det Centrale Virksomhedsregister',
    operator: 'Erhvervsstyrelsen',
    url: 'https://datacvr.virk.dk',
    api: 'https://datacvr.virk.dk/data/cvr-system-om',
    access: 'open-api',
    licence: 'CC BY 4.0',
    fields: ['cvr', 'branchekode', 'employees', 'address', 'accounts'],
    note: 'Portail et jeux de données ouverts ; l’API distribution.virk.dk a répondu 403 (Cloudflare) depuis cette machine le 12/11/2026 : le statut sans clé n’est pas vérifié.',
    lat: 56.0,
    lon: 10.0,
  },
  {
    country: 'FI',
    name: 'Finland',
    register: 'YTJ / PRH',
    native: 'Yritys- ja yhteisötietojärjestelmä',
    operator: 'Patentti- ja rekisterihallitus',
    url: 'https://tietopalvelu.ytj.fi',
    api: 'https://avoindata.prh.fi',
    access: 'open-api',
    licence: 'CC BY 4.0',
    fields: ['ytunnus', 'toimiala', 'address', 'legal form'],
    note: 'API ouverte sans clé sur le registre du commerce et les données financières.',
    lat: 64.0,
    lon: 26.0,
  },
  {
    country: 'EE',
    name: 'Estonia',
    register: 'e-Business Register',
    native: 'Äriregister',
    operator: 'Registrite ja Infosüsteemide Keskus',
    url: 'https://ariregister.rik.ee',
    api: 'https://avaandmed.ariregister.rik.ee',
    access: 'open-api',
    key: 'EE_ARIREGISTER_KEY',
    licence: 'CC BY 4.0',
    fields: ['registrikood', 'emtak', 'vat', 'employees', 'address'],
    note: 'Jeux de données ouverts CC BY 4.0 et API REST avec clé ; le plus complet des registres baltes.',
    lat: 58.7,
    lon: 25.0,
  },
  {
    country: 'LV',
    name: 'Latvia',
    register: 'Uzņēmumu reģistrs',
    native: 'Uzņēmumu reģistrs',
    operator: 'Latvijas Republikas Uzņēmumu reģistrs',
    url: 'https://www.ur.gov.lv',
    access: 'paid',
    fields: ['reg. number', 'legal form', 'board', 'address'],
    note: 'Extraits payants ; données ouvertes partielles via data.gov.lv.',
    lat: 56.9,
    lon: 24.6,
  },
  {
    country: 'LT',
    name: 'Lithuania',
    register: 'Registrų centras',
    native: 'Juridinių asmenų registras',
    operator: 'Registrų centras',
    url: 'https://www.registrucentras.lt',
    access: 'paid',
    fields: ['jar code', 'legal form', 'managers', 'address'],
    note: 'Extraits payants ; jeux de données ouverts publiés par l’office statistique.',
    lat: 55.2,
    lon: 23.9,
  },
  {
    country: 'PL',
    name: 'Poland',
    register: 'KRS',
    native: 'Krajowy Rejestr Sądowy',
    operator: 'Ministerstwo Sprawiedliwości',
    url: 'https://wyszukiwarka-krs.ms.gov.pl',
    api: 'https://api-krs.ms.gov.pl',
    access: 'open-api',
    fields: ['krs', 'nip', 'regon', 'board', 'address', 'activities'],
    note: 'API REST publique gratuite, sans clé, avec les données des sociétés et leurs comptes.',
    lat: 52.1,
    lon: 19.4,
  },
  {
    country: 'CZ',
    name: 'Czechia',
    register: 'ARES',
    native: 'Administrativní registr ekonomických subjektů',
    operator: 'Ministerstvo financí',
    url: 'https://ares.gov.cz',
    api: 'https://ares.gov.cz/ekonomicke-subjekty-v-be',
    access: 'open-api',
    licence: 'Open data',
    fields: ['ico', 'dic', 'nace', 'address', 'legal form'],
    note: 'API ouverte gratuite qui agrège plusieurs registres tchèques.',
    lat: 49.8,
    lon: 15.5,
  },
  {
    country: 'SK',
    name: 'Slovakia',
    register: 'ORSR',
    native: 'Obchodný register',
    operator: 'Ministerstvo spravodlivosti',
    url: 'https://www.orsr.sk',
    access: 'search',
    fields: ['ico', 'legal form', 'statutory body', 'address'],
    note: 'Recherche publique ; les données sont aussi publiées sur data.gov.sk.',
    lat: 48.7,
    lon: 19.5,
  },
  {
    country: 'HU',
    name: 'Hungary',
    register: 'Cégjegyzék',
    native: 'Cégjegyzék',
    operator: 'Igazságügyi Minisztérium',
    url: 'https://www.e-cegjegyzek.hu',
    access: 'search',
    fields: ['cegjegyzekszam', 'tax number', 'legal form', 'address'],
    note: 'Recherche publique gratuite ; pas d’API ouverte officielle.',
    lat: 47.2,
    lon: 19.5,
  },
  {
    country: 'RO',
    name: 'Romania',
    register: 'ONRC',
    native: 'Registrul Comerțului',
    operator: 'Oficiul Național al Registrului Comerțului',
    url: 'https://portal.onrc.ro',
    access: 'paid',
    fields: ['cui', 'legal form', 'administrators', 'address'],
    note: 'Informations payantes ; la recherche de base est publique.',
    lat: 45.9,
    lon: 25.0,
  },
  {
    country: 'BG',
    name: 'Bulgaria',
    register: 'Trade Register',
    native: 'Търговски регистър',
    operator: 'Registry Agency',
    url: 'https://portal.registryagency.bg',
    access: 'paid',
    fields: ['eik', 'legal form', 'managers', 'address'],
    note: 'Recherche libre, certificats et données payants.',
    lat: 42.7,
    lon: 25.5,
  },
  {
    country: 'GR',
    name: 'Greece',
    register: 'GEMI',
    native: 'Γενικό Εμπορικό Μητρώο',
    operator: 'GEMI',
    url: 'https://www.businessportal.gr',
    access: 'search',
    fields: ['gemi number', 'vat', 'legal form', 'address'],
    note: 'Recherche publique gratuite ; pas de bulk ouvert.',
    lat: 39.1,
    lon: 21.8,
  },
  {
    country: 'HR',
    name: 'Croatia',
    register: 'Sudski registar',
    native: 'Sudski registar',
    operator: 'Ministarstvo pravosuđa',
    url: 'https://sudreg.pravosudje.hr',
    access: 'search',
    fields: ['mb', 'oib', 'legal form', 'board', 'address'],
    note: 'Recherche publique gratuite ; pas d’API ouverte officielle.',
    lat: 45.1,
    lon: 15.9,
  },
  {
    country: 'SI',
    name: 'Slovenia',
    register: 'PRS',
    native: 'Poslovni register Slovenije',
    operator: 'AJPES',
    url: 'https://www.ajpes.si/prs',
    access: 'open-api',
    licence: 'Open data',
    fields: ['maticna', 'skd', 'employees', 'address', 'accounts'],
    note: 'Données ouvertes et services web d’AJPES sur les sociétés et leurs comptes annuels.',
    lat: 46.1,
    lon: 14.8,
  },
  {
    country: 'RS',
    name: 'Serbia',
    register: 'APR',
    native: 'Агенција за привредне регистре',
    operator: 'APR',
    url: 'https://www.apr.gov.rs',
    access: 'search',
    fields: ['maticni broj', 'pib', 'legal form', 'address'],
    note: 'Recherche publique gratuite ; données ouvertes partielles.',
    lat: 44.0,
    lon: 21.0,
  },
  {
    country: 'TR',
    name: 'Türkiye',
    register: 'MERSİS',
    native: 'Merkezi Sicil Kayıt Sistemi',
    operator: 'Ticaret Bakanlığı',
    url: 'https://mersis.ticaret.gov.tr',
    access: 'search',
    fields: ['mersis no', 'tax number', 'legal form', 'address'],
    note: 'Recherche publique ; pas d’accès machine ouvert.',
    lat: 39.0,
    lon: 35.2,
  },
  {
    country: 'US',
    name: 'United States',
    register: 'State Secretaries of State + SEC EDGAR',
    native: 'Secretary of State (per state)',
    operator: 'States, SEC',
    url: 'https://www.sec.gov/edgar/search',
    api: 'https://data.sec.gov',
    access: 'fragmented',
    licence: 'Public domain (SEC)',
    fields: ['state id', 'officers', 'address', 'filings'],
    note: 'L’immatriculation est état par état ; la SEC couvre les sociétés cotées via EDGAR (API ouverte).',
    lat: 39.5,
    lon: -98.4,
  },
  {
    country: 'CA',
    name: 'Canada',
    register: 'Corporations Canada',
    native: 'Corporations Canada',
    operator: 'ISED',
    url: 'https://ised-isde.canada.ca/cc/lgcy/fdrlCrpSrch.html',
    access: 'fragmented',
    fields: ['corporation number', 'directors', 'address'],
    note: 'Registre fédéral plus registres provinciaux (Ontario, Québec, C.-B., etc.).',
    lat: 56.1,
    lon: -106.3,
  },
  {
    country: 'MX',
    name: 'Mexico',
    register: 'SIGER',
    native: 'Sistema Integral de Gestión Registral',
    operator: 'RUG',
    url: 'https://siger2.economia.gob.mx',
    access: 'search',
    fields: ['rfc', 'legal form', 'address'],
    note: 'Recherche publique ; les constancias sont payantes.',
    lat: 23.6,
    lon: -102.5,
  },
  {
    country: 'UA',
    name: 'Ukraine',
    register: 'ЄДР — Unified State Register',
    native: 'Єдиний державний реєстр юридичних осіб',
    operator: 'Ministère de la Justice',
    url: 'https://usr.minjust.gov.ua',
    bulk: 'https://data.gov.ua/dataset?q=%D1%94%D0%B4%D1%80',
    access: 'open-bulk',
    licence: 'Open data Ukraine',
    fields: ['EDRPOU', 'dénomination', 'adresse', 'activité', 'statut'],
    note: 'Les extraits du registre unifié sont publiés sur data.gov.ua, sans compte ; la recherche officielle reste une page publique.',
    lat: 49.0,
    lon: 31.4,
  },
  {
    country: 'BR',
    name: 'Brazil',
    register: 'CNPJ',
    native: 'Cadastro Nacional da Pessoa Jurídica',
    operator: 'Receita Federal',
    url: 'https://solucoes.receita.fazenda.gov.br',
    bulk: 'https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica-cnpj',
    access: 'open-bulk',
    licence: 'Open data',
    fields: ['cnpj', 'cnae', 'employees', 'address', 'partners'],
    note: 'La Receita Federal publie le registre complet en fichiers ouverts, mis à jour mensuellement.',
    lat: -10.8,
    lon: -52.9,
  },
  {
    country: 'AR',
    name: 'Argentina',
    register: 'IGJ',
    native: 'Inspección General de Justicia',
    operator: 'IGJ',
    url: 'https://www.argentina.gob.ar/igj',
    access: 'search',
    fields: ['cuit', 'legal form', 'directors', 'address'],
    note: 'Registres provinciaux et IGJ à Buenos Aires ; pas d’API nationale ouverte.',
    lat: -34.0,
    lon: -64.0,
  },
  {
    country: 'CL',
    name: 'Chile',
    register: 'Registro de Empresas',
    native: 'Registro de Empresas y Sociedades',
    operator: 'Ministerio de Economía',
    url: 'https://www.registrodeempresasysociedades.cl',
    access: 'open-api',
    fields: ['rut', 'legal form', 'address', 'capital'],
    note: 'Registre électronique public, avec données ouvertes sur les constitutions.',
    lat: -33.4,
    lon: -70.6,
  },
  {
    country: 'CO',
    name: 'Colombia',
    register: 'RUES',
    native: 'Registro Único Empresarial y Social',
    operator: 'Cámaras de Comercio',
    url: 'https://www.rues.org.co',
    access: 'open-api',
    fields: ['nit', 'legal form', 'address', 'activities'],
    note: 'Portail national des chambres de commerce, données consultables et API commerciales.',
    lat: 4.6,
    lon: -74.1,
  },
  {
    country: 'PE',
    name: 'Peru',
    register: 'SUNARP',
    native: 'Registro de Personas Jurídicas',
    operator: 'SUNARP',
    url: 'https://www.sunarp.gob.pe',
    access: 'paid',
    fields: ['ruc', 'legal form', 'address', 'managers'],
    note: 'Consultations et certificats payants.',
    lat: -9.2,
    lon: -75.0,
  },
  {
    country: 'MA',
    name: 'Morocco',
    register: 'OMPIC',
    native: 'Registre du commerce',
    operator: 'OMPIC',
    url: 'https://www.ompic.ma',
    access: 'search',
    fields: ['rc', 'ice', 'legal form', 'address'],
    note: 'Recherche publique ; les extraits sont payants.',
    lat: 31.8,
    lon: -7.1,
  },
  {
    country: 'TN',
    name: 'Tunisia',
    register: 'Registre national des entreprises',
    native: 'السجل الوطني للمؤسسات',
    operator: 'RNE',
    url: 'https://www.registre-entreprises.tn',
    access: 'search',
    fields: ['matricule fiscal', 'legal form', 'address'],
    note: 'Recherche et attestations ; pas d’accès machine ouvert.',
    lat: 33.9,
    lon: 9.5,
  },
  {
    country: 'DZ',
    name: 'Algeria',
    register: 'CNRC',
    native: 'Centre National du Registre de Commerce',
    operator: 'CNRC',
    url: 'https://www.cnrc.dz',
    access: 'search',
    fields: ['rc', 'nif', 'legal form', 'address'],
    note: 'Recherche publique ; extraits payants.',
    lat: 28.0,
    lon: 1.7,
  },
  {
    country: 'EG',
    name: 'Egypt',
    register: 'GAFI Commercial Register',
    native: 'سجل تجاري',
    operator: 'GAFI',
    url: 'https://www.gafi.gov.eg',
    access: 'search',
    fields: ['commercial register no', 'tax id', 'legal form', 'address'],
    note: 'Recherche et services en ligne ; accès machine non ouvert.',
    lat: 26.8,
    lon: 30.8,
  },
  {
    country: 'SN',
    name: 'Senegal',
    register: 'RCCM',
    native: 'Registre du Commerce et du Crédit Mobilier',
    operator: 'APIX / Tribunaux',
    url: 'https://rccm.sn',
    access: 'search',
    fields: ['rccm', 'ninea', 'legal form', 'address'],
    note: 'Registre en ligne ; pas de bulk ouvert.',
    lat: 14.5,
    lon: -14.5,
  },
  {
    country: 'CI',
    name: "Côte d'Ivoire",
    register: 'RCCM',
    native: 'Registre du Commerce et du Crédit Mobilier',
    operator: 'CEPICI',
    url: 'https://www.cepici.ci',
    access: 'search',
    fields: ['rccm', 'cc', 'legal form', 'address'],
    note: 'Guichet unique ; consultation payante au cas par cas.',
    lat: 7.5,
    lon: -5.5,
  },
  {
    country: 'GH',
    name: 'Ghana',
    register: 'ORC',
    native: 'Office of the Registrar of Companies',
    operator: 'ORC',
    url: 'https://orc.gov.gh',
    access: 'search',
    fields: ['registration no', 'tin', 'legal form', 'address'],
    note: 'Recherche publique ; extraits payants.',
    lat: 7.9,
    lon: -1.0,
  },
  {
    country: 'NG',
    name: 'Nigeria',
    register: 'CAC',
    native: 'Corporate Affairs Commission',
    operator: 'CAC',
    url: 'https://search.cac.gov.ng',
    access: 'search',
    fields: ['rc number', 'tin', 'legal form', 'directors'],
    note: 'Recherche publique gratuite ; documents payants.',
    lat: 9.1,
    lon: 8.7,
  },
  {
    country: 'KE',
    name: 'Kenya',
    register: 'Business Registration Service',
    native: 'BRSS',
    operator: 'BRS',
    url: 'https://brs.go.ke',
    access: 'search',
    fields: ['registration no', 'kra pin', 'legal form', 'address'],
    note: 'Portail eCitizen ; pas d’accès machine ouvert.',
    lat: -0.2,
    lon: 37.9,
  },
  {
    country: 'ZA',
    name: 'South Africa',
    register: 'CIPC',
    native: 'Companies and Intellectual Property Commission',
    operator: 'CIPC',
    url: 'https://eservices.cipc.co.za',
    access: 'search',
    fields: ['registration no', 'tax no', 'directors', 'address'],
    note: 'Recherche et documents payants.',
    lat: -30.6,
    lon: 22.9,
  },
  {
    country: 'IL',
    name: 'Israel',
    register: 'Companies Registrar',
    native: 'רשם החברות',
    operator: 'Ministry of Justice',
    url: 'https://ica.justice.gov.il',
    access: 'paid',
    fields: ['company number', 'legal form', 'directors', 'address'],
    note: 'Extraits payants ; recherche de base publique.',
    lat: 31.0,
    lon: 34.9,
  },
  {
    country: 'AE',
    name: 'United Arab Emirates',
    register: 'DED / ADDED',
    native: 'سجل تجاري',
    operator: 'Emirate authorities',
    url: 'https://www.ded.ae',
    access: 'fragmented',
    fields: ['trade licence', 'legal form', 'address'],
    note: 'Un registre par émirat et par zone franche ; aucune vue nationale unifiée.',
    lat: 24.0,
    lon: 54.0,
  },
  {
    country: 'SA',
    name: 'Saudi Arabia',
    register: 'MCI Commercial Register',
    native: 'السجل التجاري',
    operator: 'Ministry of Commerce',
    url: 'https://mc.gov.sa',
    access: 'search',
    fields: ['cr number', 'vat', 'legal form', 'address'],
    note: 'Recherche publique ; pas de bulk ouvert.',
    lat: 23.9,
    lon: 45.1,
  },
  {
    country: 'QA',
    name: 'Qatar',
    register: 'MOCI Commercial Register',
    native: 'السجل التجاري',
    operator: 'Ministry of Commerce and Industry',
    url: 'https://www.moci.gov.qa',
    access: 'search',
    fields: ['cr number', 'legal form', 'address'],
    note: 'Recherche publique ; accès machine non ouvert.',
    lat: 25.3,
    lon: 51.2,
  },
  {
    country: 'IN',
    name: 'India',
    register: 'MCA21',
    native: 'Ministry of Corporate Affairs',
    operator: 'MCA',
    url: 'https://www.mca.gov.in',
    access: 'paid',
    fields: ['cin', 'gstin', 'directors', 'address', 'accounts'],
    note: 'Recherche gratuite, documents et jeux de données payants.',
    lat: 22.0,
    lon: 79.0,
  },
  {
    country: 'CN',
    name: 'China',
    register: 'National Enterprise Credit Information',
    native: '国家企业信用信息公示系统',
    operator: 'SAMR',
    url: 'https://www.gsxt.gov.cn',
    access: 'search',
    fields: ['uscc', 'legal form', 'address', 'capital'],
    note: 'Recherche publique ; agrégateurs commerciaux pour l’API.',
    lat: 35.9,
    lon: 104.2,
  },
  {
    country: 'JP',
    name: 'Japan',
    register: 'Corporate Number (NTA)',
    native: '法人番号',
    operator: 'National Tax Agency',
    url: 'https://houjin-bangou.nta.go.jp',
    api: 'https://api.houjin-bangou.nta.go.jp',
    access: 'open-api',
    key: 'JP_HOUJIN_APP_ID',
    fields: ['corporate number', 'address', 'legal form'],
    note: 'API et fichiers complets gratuits ; identifiant d’application demandé (délai de quelques semaines).',
    lat: 36.2,
    lon: 138.2,
  },
  {
    country: 'KR',
    name: 'South Korea',
    register: 'DART',
    native: '전자공시시스템',
    operator: 'Financial Supervisory Service',
    url: 'https://dart.fss.or.kr',
    api: 'https://opendart.fss.or.kr',
    access: 'open-api',
    key: 'DART_API_KEY',
    fields: ['corp code', 'business number', 'officers', 'financials'],
    note: 'API ouverte avec clé gratuite pour les sociétés qui déposent.',
    lat: 36.5,
    lon: 127.8,
  },
  {
    country: 'SG',
    name: 'Singapore',
    register: 'ACRA',
    native: 'Accounting and Corporate Regulatory Authority',
    operator: 'ACRA',
    url: 'https://www.acra.gov.sg',
    access: 'paid',
    fields: ['uen', 'legal form', 'officers', 'address'],
    note: 'Recherche et extraits payants ; pas d’API ouverte.',
    lat: 1.35,
    lon: 103.8,
  },
  {
    country: 'MY',
    name: 'Malaysia',
    register: 'SSM',
    native: 'Suruhanjaya Syarikat Malaysia',
    operator: 'SSM',
    url: 'https://www.ssm.com.my',
    access: 'paid',
    fields: ['registration no', 'legal form', 'directors', 'address'],
    note: 'Recherche et documents payants.',
    lat: 4.2,
    lon: 101.9,
  },
  {
    country: 'TH',
    name: 'Thailand',
    register: 'DBD',
    native: 'กรมพัฒนาธุรกิจการค้า',
    operator: 'Department of Business Development',
    url: 'https://www.dbd.go.th',
    access: 'search',
    fields: ['registration no', 'legal form', 'directors', 'address'],
    note: 'Recherche publique ; pas d’API ouverte.',
    lat: 15.9,
    lon: 101.0,
  },
  {
    country: 'ID',
    name: 'Indonesia',
    register: 'AHU',
    native: 'Administrasi Hukum Umum',
    operator: 'Kementerian Hukum dan HAM',
    url: 'https://ahu.go.id',
    access: 'search',
    fields: ['nib', 'npwp', 'legal form', 'address'],
    note: 'Portail OSS/AHU ; pas de bulk ouvert.',
    lat: -2.5,
    lon: 118.0,
  },
  {
    country: 'VN',
    name: 'Vietnam',
    register: 'National Business Registration Portal',
    native: 'Cổng thông tin đăng ký doanh nghiệp',
    operator: 'Ministry of Planning and Investment',
    url: 'https://dangkykinhdoanh.gov.vn',
    access: 'search',
    fields: ['enterprise code', 'tax code', 'legal form', 'address'],
    note: 'Recherche publique ; données payantes au-delà.',
    lat: 14.1,
    lon: 108.3,
  },
  {
    country: 'PH',
    name: 'Philippines',
    register: 'SEC',
    native: 'Securities and Exchange Commission',
    operator: 'SEC',
    url: 'https://www.sec.gov.ph',
    access: 'paid',
    fields: ['sec number', 'tin', 'directors', 'address'],
    note: 'Recherche et documents payants.',
    lat: 12.9,
    lon: 121.8,
  },
  {
    country: 'HK',
    name: 'Hong Kong',
    register: 'Companies Registry',
    native: '公司註冊處',
    operator: 'Companies Registry',
    url: 'https://www.icris.cr.gov.hk',
    access: 'paid',
    fields: ['company number', 'legal form', 'directors', 'address'],
    note: 'Recherche et documents payants ; jeux de données open data partiels.',
    lat: 22.4,
    lon: 114.1,
  },
  {
    country: 'TW',
    name: 'Taiwan',
    register: 'MOEA Business Registration',
    native: '商工登記公示資料查詢服務',
    operator: 'Ministry of Economic Affairs',
    url: 'https://findbiz.nat.gov.tw',
    access: 'open-bulk',
    licence: 'Open Government Data License',
    fields: ['uniform number', 'legal form', 'address', 'capital'],
    note: 'Données ouvertes téléchargeables sur data.gov.tw.',
    lat: 23.7,
    lon: 121.0,
  },
  {
    country: 'AU',
    name: 'Australia',
    register: 'ABN Lookup / ASIC',
    native: 'Australian Business Register',
    operator: 'ATO / ASIC',
    url: 'https://abr.business.gov.au',
    api: 'https://abr.business.gov.au/json/',
    access: 'open-api',
    key: 'ABR_GUID',
    fields: ['abn', 'acn', 'entity type', 'address', 'gst'],
    note: 'API gratuite avec GUID pour les ABN ; les documents ASIC sont payants.',
    lat: -25.3,
    lon: 133.8,
  },
  {
    country: 'NZ',
    name: 'New Zealand',
    register: 'Companies Office',
    native: 'Ngā Tari Kaporeihana',
    operator: 'MBIE',
    url: 'https://companies-register.companiesoffice.govt.nz',
    api: 'https://api.business.govt.nz',
    access: 'open-api',
    fields: ['nzbn', 'company number', 'directors', 'address'],
    note: 'Registre public et NZBN ouvert ; API via le portail business.govt.nz avec une clé gratuite. Le bulk (19 CSV, 753 505 sociétés au 31/10/2026) est servi sur Box.com seulement après acceptation du Bulk Data Access Agreement : sans accord signé ni clé, aucune récupération en masse n’est possible. Le registre des charities (29 263 entités, CC BY 3.0 NZ) est la seule piste ouverte, mais son service open data ne répond plus : odata.charities.govt.nz ne résout pas (DNS) et charities.govt.nz renvoie 403 ; le datastore data.govt.nz n’expose qu’un échantillon de 1 000 lignes. Aucun bulk NZ ouvert à ce jour.',
    lat: -41.0,
    lon: 174.0,
  },
  {
    country: 'NC',
    name: 'Nouvelle-Calédonie',
    register: 'RIDET',
    native: 'Répertoire des entreprises et des établissements',
    operator: 'ISEE',
    url: 'https://data.gouv.nc/explore/dataset/entreprises-actives-au-ridet/',
    api: 'https://data.gouv.nc/api/explore/v2.1/catalog/datasets/entreprises-actives-au-ridet/exports/json',
    access: 'open-bulk',
    licence: 'Licence Ouverte v2.0',
    fields: ['ridet', 'denomination', 'legal form', 'naf', 'commune', 'province'],
    note: 'Registre statistique des entreprises actives (40 469 lignes, export JSON complet) ; le registre légal reste le RCS tenu par la DECAT.',
    lat: -21.3,
    lon: 165.5,
  },
  {
    country: 'PF',
    name: 'Polynésie française',
    register: 'RCS Papeete / RTE',
    native: 'Répertoire territorial des entreprises',
    operator: 'ISPF',
    url: 'https://www.ispf.pf/rte',
    access: 'search',
    fields: ['tahiti', 'denomination', 'naf', 'commune'],
    note: 'RTE consultable en ligne seulement ; le Kbis se paie sur Infogreffe.pf. Aucun export bulk.',
    lat: -17.7,
    lon: -149.4,
  },
  {
    country: 'PG',
    name: 'Papouasie-Nouvelle-Guinée',
    register: 'IPA Business Entities Registry',
    operator: 'Investment Promotion Authority',
    url: 'https://ipa.gov.pg/Index.aspx',
    access: 'search',
    fields: ['entity number', 'name', 'status'],
    note: 'Recherche publique sans API ni fichier ; les conditions d’utilisation interdisent l’extraction en masse et la rediffusion non autorisée.',
    lat: -6.3,
    lon: 143.9,
  },
  {
    country: 'FJ',
    name: 'Fidji',
    register: 'Registrar of Companies',
    operator: 'Office of the Attorney-General',
    url: 'https://www.digital.gov.fj',
    access: 'search',
    fields: ['roc number', 'name', 'status'],
    note: 'Registre consultable via eServices ; pas de jeu complet téléchargeable.',
    lat: -17.7,
    lon: 178.1,
  },
  {
    country: 'WS',
    name: 'Samoa',
    register: 'Samoa Business Registry',
    operator: 'MCIL',
    url: 'https://businessregistries.gov.ws',
    access: 'search',
    fields: ['company number', 'name', 'status'],
    note: 'Registre en ligne, compte requis pour certaines démarches ; aucun bulk public.',
    lat: -13.8,
    lon: -172.1,
  },
  {
    country: 'TO',
    name: 'Tonga',
    register: 'Business Entities Registry',
    operator: 'Ministry of Trade and Economic Development',
    url: 'https://businessregistries.gov.to',
    access: 'search',
    fields: ['company number', 'name', 'status'],
    note: 'Registre en ligne ; aucun export bulk publié.',
    lat: -21.2,
    lon: -175.2,
  },
  {
    country: 'VU',
    name: 'Vanuatu',
    register: 'VFSC Companies Registry',
    operator: 'Vanuatu Financial Services Commission',
    url: 'https://www.vfsc.vu',
    access: 'search',
    fields: ['company number', 'name', 'status'],
    note: 'Recherche gratuite ; la réutilisation en masse n’est pas établie.',
    lat: -15.4,
    lon: 166.9,
  },
  {
    country: 'SB',
    name: 'Îles Salomon',
    register: 'Company Haus',
    operator: 'Solomon Islands Government',
    url: 'https://www.companyhaus.gov.sb',
    access: 'search',
    fields: ['company number', 'name', 'status'],
    note: 'Recherche en ligne seulement ; aucun bulk.',
    lat: -9.6,
    lon: 160.2,
  },
  {
    country: 'KI',
    name: 'Kiribati',
    register: 'Business Registry',
    operator: 'Ministry of Commerce',
    url: 'https://www.mfed.gov.ki',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun produit bulk identifié ; pas de portail open data de registre.',
    lat: 1.4,
    lon: 173.0,
  },
  {
    country: 'NR',
    name: 'Nauru',
    register: 'Business Registry',
    operator: 'Government of Nauru',
    url: 'https://naurugov.nr',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun produit bulk identifié ; recherche en ligne uniquement.',
    lat: -0.5,
    lon: 166.9,
  },
  {
    country: 'TV',
    name: 'Tuvalu',
    register: 'Business Registry',
    operator: 'Government of Tuvalu',
    url: 'https://tuvalu.gov.tv',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun produit bulk identifié ; recherche en ligne uniquement.',
    lat: -8.5,
    lon: 179.2,
  },
  {
    country: 'PW',
    name: 'Palaos',
    register: 'Business Registry',
    operator: 'Government of Palau',
    url: 'https://www.palaugov.pw',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun produit bulk identifié ; recherche en ligne uniquement.',
    lat: 7.5,
    lon: 134.6,
  },
  {
    country: 'FM',
    name: 'Micronésie',
    register: 'Business Registry',
    operator: 'FSM Government',
    url: 'https://gov.fm',
    access: 'fragmented',
    fields: ['name', 'state'],
    note: 'Quatre États fédérés, chacun son registre ; aucun bulk national.',
    lat: 7.4,
    lon: 150.6,
  },
  {
    country: 'MH',
    name: 'Îles Marshall',
    register: 'Business Registry',
    operator: 'Government of the Marshall Islands',
    url: 'https://rmi.gov',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun produit bulk identifié ; recherche en ligne uniquement.',
    lat: 7.1,
    lon: 171.2,
  },
  {
    country: 'AS',
    name: 'Samoa américaines',
    register: 'Territorial registry',
    operator: 'American Samoa Government',
    url: 'https://www.americansamoa.gov',
    access: 'fragmented',
    fields: ['name', 'status'],
    note: 'Territoire américain : registres locaux, aucun jeu fédéral de sociétés.',
    lat: -14.3,
    lon: -170.7,
  },
  {
    country: 'GU',
    name: 'Guam',
    register: 'Guam DRT / corporations',
    operator: 'Guam Government',
    url: 'https://guamtax.com',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Aucun bulk public identifié ; recherche en ligne uniquement.',
    lat: 13.4,
    lon: 144.8,
  },
  {
    country: 'MP',
    name: 'Mariannes du Nord',
    register: 'Territorial registry',
    operator: 'CNMI Government',
    url: 'https://gov.mp',
    access: 'fragmented',
    fields: ['name', 'status'],
    note: 'Territoire américain : registres locaux, aucun bulk.',
    lat: 15.2,
    lon: 145.8,
  },
  {
    country: 'TL',
    name: 'Timor oriental',
    register: 'Business Registry',
    operator: 'SERVE',
    url: 'https://www.serve.gov.tl',
    access: 'search',
    fields: ['name', 'status'],
    note: 'Enregistrement en ligne ; aucun export bulk publié.',
    lat: -8.9,
    lon: 125.7,
  },
]);

/** Cross-border sources that do not belong to one country. */
export const GLOBAL_REGISTERS = Object.freeze([
  {
    id: 'gleif',
    name: 'GLEIF — LEI',
    url: 'https://www.gleif.org',
    access: 'open-api',
    licence: 'CC0 1.0',
    covers: '~200 jurisdictions with a legal entity identifier',
    fields: ['legal name', 'address', 'status', 'parent'],
    note: 'API et fichiers complets ouverts ; seules les entités qui ont un LEI y figurent.',
  },
  {
    id: 'bris',
    name: 'BRIS — Business Registers Interconnection System',
    url: 'https://e-justice.europa.eu/489/EN/business_registers__search_for_a_company_in_the_eu',
    access: 'paid',
    covers: 'EU/EEA national registers',
    fields: ['identity', 'documents'],
    note: 'Recherche européenne unifiée, facturée par registre ; pas de bulk.',
  },
  {
    id: 'opencorporates',
    name: 'OpenCorporates',
    url: 'https://opencorporates.com',
    access: 'paid',
    covers: 'Aggregates 140+ jurisdictions',
    fields: ['identity', 'officers', 'filings'],
    note: 'Agrégateur commercial ; API payante. Utile pour un pays sans accès direct.',
  },
  {
    id: 'vies',
    name: 'VIES — VAT validation',
    url: 'https://ec.europa.eu/taxation_customs/vies',
    access: 'open-api',
    covers: 'EU VAT numbers',
    fields: ['vat', 'legal name', 'address'],
    note: 'Validation de numéro de TVA, sans plus d’information.',
  },
]);

/**
 * Register names people actually type. Used by the chat to answer "où est le
 * registre au Kenya" or "SIRENE, c'est ouvert ?" without guessing from a country.
 */
const REGISTER_KEYWORDS = Object.freeze({
  FR: ['sirene', 'siren', 'insee', 'annuaire des entreprises'],
  GB: ['companies house'],
  DE: ['handelsregister', 'unternehmensregister'],
  NL: ['kvk', 'handelsregister nederland'],
  BE: ['kbo', 'bce', 'banque-carrefour'],
  CH: ['zefix'],
  ES: ['borme', 'registro mercantil'],
  IT: ['registro imprese'],
  PL: ['krs', 'krajowy rejestr'],
  CZ: ['ares'],
  NO: ['brreg', 'brønnøysund', 'enhetsregisteret'],
  DK: ['cvr'],
  FI: ['ytj', 'prh'],
  EE: ['ariregister', 'äriregister'],
  SE: ['bolagsverket'],
  US: ['edgar', 'sec', 'secretary of state'],
  BR: ['cnpj', 'receita federal'],
  JP: ['法人番号', 'houjin bangou', 'nta'],
  KR: ['dart'],
  IN: ['mca', 'mca21'],
  AU: ['abn', 'asic'],
  NZ: ['nzbn', 'companies office'],
  SG: ['acra'],
  ZA: ['cipc'],
  NG: ['cac'],
  KE: ['brs', 'business registration service'],
  MA: ['ompic'],
  AE: ['ded', 'added'],
});

/** The register a message names, if it names one. */
export function registerNamedInText(text) {
  const lower = String(text || '').toLowerCase();
  for (const [country, keywords] of Object.entries(REGISTER_KEYWORDS))
    if (keywords.some((keyword) => lower.includes(keyword)))
      return registerFor(country);
  return null;
}

/**
 * Country names as people write them, in French and English, mapped back to the
 * ISO code. Built once from Intl so the directory stays the only table: adding a
 * country adds its names too.
 */
let COUNTRY_NAMES = null;
function countryNames() {
  if (COUNTRY_NAMES) return COUNTRY_NAMES;
  const french = new Intl.DisplayNames(['fr'], { type: 'region' });
  const english = new Intl.DisplayNames(['en'], { type: 'region' });
  const names = new Map();
  for (const register of WORLD_REGISTERS) {
    for (const label of [
      register.name,
      french.of(register.country),
      english.of(register.country),
    ]) {
      if (!label) continue;
      const key = String(label).toLowerCase();
      const current = names.get(key);
      // A longer name wins when one is a prefix of another (Niger / Nigeria).
      if (!current || current.length < key.length)
        names.set(key, register.country);
    }
  }
  COUNTRY_NAMES = [...names.entries()].sort(
    (left, right) => right[0].length - left[0].length,
  );
  return COUNTRY_NAMES;
}

/** The country a message names, in French or English, if it names one. */
export function countryNamedInText(text) {
  const lower = String(text || '').toLowerCase();
  for (const [name, code] of countryNames())
    if (name.length > 3 && lower.includes(name)) return code;
  return null;
}

const BY_COUNTRY = new Map(
  WORLD_REGISTERS.map((register) => [register.country, register]),
);

export function registerFor(country) {
  if (!country) return null;
  return BY_COUNTRY.get(String(country).toUpperCase()) || null;
}

export function registerById(id) {
  return GLOBAL_REGISTERS.find((entry) => entry.id === id) || null;
}

/** Countries whose register can be pulled without asking anyone. */
export function machineReadableRegisters() {
  return WORLD_REGISTERS.filter(
    (register) =>
      register.access === 'open-bulk' || register.access === 'open-api',
  );
}

/**
 * What stands between the agent and a country's records.
 *
 * Returns `null` when nothing does. This is what "débloquer un pays" acts on:
 * a key to obtain, a paid subscription, a human request, or an emirate-by-emirate
 * crawl. It never suggests scraping a search page at volume.
 */
export function unlockPath(country) {
  const register = registerFor(country);
  if (!register) return { register: null, blocker: 'unknown', action: null };
  if (register.access === 'open-bulk' || register.access === 'open-api')
    return { register, blocker: null, action: null };
  if (register.access === 'paid')
    return {
      register,
      blocker: 'licence',
      action: `Souscrire un accès ${register.operator} (${register.register}) ou passer par BRIS/OpenCorporates pour ce pays.`,
    };
  if (register.access === 'search')
    return {
      register,
      blocker: 'no-machine-access',
      action: `Recherche manuelle ou demande officielle à ${register.operator} (${register.register}) ; pas de collecte automatisée de la recherche.`,
    };
  return {
    register,
    blocker: 'fragmented',
    action: `Collecter sous-juridiction par sous-juridiction (${register.register}).`,
  };
}

/**
 * Coverage of the directory itself, independent of the book.
 * Counts are what the agents can act on today.
 */
export function registerCoverage(bookByCountry = {}) {
  const byAccess = {};
  for (const access of ACCESS_ORDER) byAccess[access] = [];
  for (const register of WORLD_REGISTERS) {
    byAccess[register.access] ||= [];
    byAccess[register.access].push(register.country);
  }
  const countries = WORLD_REGISTERS.map((register) => {
    const count = Number(bookByCountry[register.country] || 0);
    const unlock = unlockPath(register.country);
    return {
      country: register.country,
      name: register.name,
      register: register.register,
      operator: register.operator,
      url: register.url,
      access: register.access,
      fields: register.fields,
      note: register.note,
      lat: register.lat,
      lon: register.lon,
      book: count,
      blocked: Boolean(unlock.blocker),
      blocker: unlock.blocker,
      action: unlock.action,
    };
  });
  const gaps = countries
    .filter((entry) => entry.book > 0 && entry.blocked)
    .sort((left, right) => right.book - left.book);
  return {
    directory: countries.length,
    byAccess: Object.fromEntries(
      ACCESS_ORDER.map((access) => [access, (byAccess[access] || []).length]),
    ),
    countries,
    global: GLOBAL_REGISTERS,
    gaps,
    machineReadable: machineReadableRegisters().length,
    coverageRatio: countries.length
      ? countries.filter((entry) => !entry.blocked).length / countries.length
      : 0,
  };
}

/**
 * Agent 1's plan, per country, in the order it should be attempted: pull what is
 * open, ask for what is not, and research identity where only a search exists.
 * The plan is data, so the runner executes it instead of hard-coding sources.
 */
export function collectionPlan({ countries = null, bookByCountry = {} } = {}) {
  const wanted = countries
    ? new Set(countries.map((code) => String(code).toUpperCase()))
    : null;
  const steps = [];
  for (const register of WORLD_REGISTERS) {
    if (wanted && !wanted.has(register.country)) continue;
    const unlock = unlockPath(register.country);
    const book = Number(bookByCountry[register.country] || 0);
    if (register.access === 'open-bulk')
      steps.push({
        order: 1,
        country: register.country,
        register: register.register,
        kind: 'pull-dataset',
        target: register.bulk || register.url,
        reason: `${book} fiches au livre ; jeu de données complet à télécharger.`,
      });
    else if (register.access === 'open-api')
      steps.push({
        order: 2,
        country: register.country,
        register: register.register,
        kind: 'pull-api',
        target: register.api || register.url,
        keyEnv: register.key || null,
        reason: register.key
          ? `API ouverte, clé ${register.key} à fournir.`
          : 'API ouverte sans clé.',
      });
    else if (register.access === 'paid')
      steps.push({
        order: 3,
        country: register.country,
        register: register.register,
        kind: 'request-access',
        target: register.url,
        reason: unlock.action,
      });
    else if (register.access === 'search')
      steps.push({
        order: 4,
        country: register.country,
        register: register.register,
        kind: 'research-only',
        target: register.url,
        reason:
          'Identité vérifiable à la recherche ; aucune collecte de masse.',
      });
    else
      steps.push({
        order: 5,
        country: register.country,
        register: register.register,
        kind: 'fragment',
        target: register.url,
        reason: unlock.action,
      });
  }
  return steps.sort(
    (left, right) =>
      left.order - right.order || right.reason.localeCompare(left.reason),
  );
}

export const REGISTER_ACCESS_TOTALS = Object.freeze(
  ACCESS_ORDER.reduce((totals, access) => {
    totals[access] = WORLD_REGISTERS.filter(
      (register) => register.access === access,
    ).length;
    return totals;
  }, {}),
);
