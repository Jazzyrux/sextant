/**
 * Company sources that answer without an account, a key or an approval queue.
 *
 * The world register directory answers "which register applies here". This file
 * answers the other operational question: "which of them can this server call
 * right now, with nothing but an HTTP client?". The distinction matters because
 * a free API behind a signup is not usable at 3 a.m. by an agent, and asking an
 * operator to create two hundred accounts is not a collection strategy.
 *
 * Every entry was called from this machine on the date in `AUDIT_DATE`, and the
 * status it returned is stored with it. A source is never listed as keyless
 * because a blog said so: `verified.status` is the HTTP status of the probe in
 * `probeUrl`, and `evidence` is a short sample of what came back. Sources that
 * demanded a key are in `ACCOUNT_REQUIRED`, with their refusal.
 *
 * `kind` is how the data arrives:
 *  - `api`       a documented endpoint answers a name, an id, a VAT number or a date
 *  - `web`       a public search page, no API (the swarm reads it, a human uses it)
 *  - `bulk`      a downloadable dataset, no key (large, refreshed on a schedule)
 *  - `catalogue` an open-data portal whose datasets are downloadable without a key
 */

import { keylessLiveSources } from '../../../src/live/registry.mjs';

export const AUDIT_DATE = '2026-11-12';

const source = (entry) => Object.freeze({ keyless: true, ...entry });

export const KEYLESS_SOURCES = Object.freeze([
  // ---------------------------------------------------------------- worldwide
  source({
    id: 'gleif',
    label: 'GLEIF — LEI records',
    operator: 'Global Legal Entity Identifier Foundation',
    scope: 'world',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]={name}&page[size]=50',
    probeUrl:
      'https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=Siemens&page[size]=1',
    docs: 'https://www.gleif.org/en/lei-data/gleif-api',
    licence: 'CC0 1.0',
    provides: [
      'LEI',
      'dénomination légale',
      'adresse légale',
      'statut',
      'juridiction',
    ],
    note: 'Le seul registre vraiment mondial sans compte : environ 2,5 millions d’entités avec LEI, dans plus de 200 juridictions. Filtre pays natif. La recherche par dénomination est un préfixe, d’où la page de 50 résultats : un nom complet absent doit être retrouvé par sa racine.',
    verified: { status: 200, ms: 676, evidence: 'LEI Siemens renvoyé' },
  }),
  source({
    id: 'wikidata',
    label: 'Wikidata — SPARQL',
    operator: 'Wikimedia Foundation',
    scope: 'world',
    kind: 'api',
    query: 'name',
    endpoint: 'https://query.wikidata.org/sparql?format=json&query={sparql}',
    probeUrl:
      'https://query.wikidata.org/sparql?format=json&query=SELECT%20?item%20WHERE%20%7B%20?item%20wdt:P127%20wd:Q23317%20%7D%20LIMIT%201',
    docs: 'https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service',
    licence: 'CC0 1.0',
    provides: [
      'dénomination',
      'pays',
      'secteur',
      'identifiants externes',
      'site web',
    ],
    note: 'Utile pour les grands groupes et les identifiants croisés (LEI, SIREN, Companies House, CNPJ) ; pas un registre exhaustif, chaque fait est une déclaration sourcée.',
    verified: { status: 200, ms: 121, evidence: 'résultats SPARQL' },
  }),
  source({
    id: 'vies',
    label: 'VIES — validation de TVA européenne',
    operator: 'Commission européenne',
    scope: 'EU',
    kind: 'api',
    query: 'vat',
    endpoint:
      'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/{country}/vat/{vat}',
    probeUrl:
      'https://ec.europa.eu/taxation_customs/vies/rest-api/ms/FR/vat/732829320',
    docs: 'https://ec.europa.eu/taxation_customs/vies/',
    licence: 'Service public européen',
    provides: ['validité de la TVA', 'raison sociale', 'adresse'],
    note: 'Répond sans compte pour les 27 États membres ; valide un numéro, ne cherche pas par nom.',
    verified: {
      status: 200,
      ms: 480,
      evidence: 'réponse isValid (numéro de test invalide)',
    },
  }),

  // ------------------------------------------------------------------- national
  source({
    id: 'annuaire',
    label: 'Annuaire des entreprises',
    operator: 'DINUM / data.gouv.fr',
    scope: 'FR',
    kind: 'api',
    query: 'name',
    endpoint: 'https://recherche-entreprises.api.gouv.fr/search?q={name}',
    probeUrl:
      'https://recherche-entreprises.api.gouv.fr/search?q=chocolatier&per_page=1',
    docs: 'https://recherche-entreprises.api.gouv.fr/docs',
    licence: 'Licence Ouverte 2.0',
    provides: ['SIREN/SIRET', 'siège', 'effectif', 'dirigeants', 'NAF'],
    note: 'La voie sans compte du registre français : l’API Sirene de l’Insee demande une clé, cet annuaire non.',
    verified: { status: 200, ms: 950, evidence: 'L’ATELIER DU CHOCOLATIER' },
  }),
  source({
    id: 'brreg',
    label: 'Enhetsregisteret',
    operator: 'Brønnøysundregistrene',
    scope: 'NO',
    kind: 'api',
    query: 'name',
    endpoint: 'https://data.brreg.no/enhetsregisteret/api/enheter?navn={name}',
    probeUrl:
      'https://data.brreg.no/enhetsregisteret/api/enheter?navn=Equinor&size=1',
    docs: 'https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html',
    licence: 'NLOD 2.0',
    provides: [
      'organisasjonsnummer',
      'adresse',
      'NACE',
      'effectif',
      'site web',
      'statut',
    ],
    note: 'API ouverte, sans clé, sans quota affiché ; les rôles et dirigeants sont sur /roller.',
    verified: { status: 200, ms: 763, evidence: 'EQUINOR ASA' },
  }),
  source({
    id: 'brreg-detail',
    label: 'Enhetsregisteret — fiche par numéro',
    operator: 'Brønnøysundregistrene',
    scope: 'NO',
    kind: 'api',
    query: 'id',
    endpoint: 'https://data.brreg.no/enhetsregisteret/api/enheter/{id}',
    probeUrl: 'https://data.brreg.no/enhetsregisteret/api/enheter/923609016',
    docs: 'https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html',
    licence: 'NLOD 2.0',
    provides: [
      'organisasjonsnummer',
      'dénomination',
      'adresse',
      'NACE',
      'effectif',
      'site web',
      'statut',
      'forme',
    ],
    note: 'La fiche exacte par organisasjonsnummer, sans clé : c’est l’étape de détail que l’agent chaîne après une recherche par nom.',
    verified: { status: 200, ms: 402, evidence: 'enheter/923609016 (Equinor ASA)' },
  }),
  source({
    id: 'brreg-roles',
    label: 'Enhetsregisteret — rôles et dirigeants',
    operator: 'Brønnøysundregistrene',
    scope: 'NO',
    kind: 'api',
    query: 'id',
    endpoint: 'https://data.brreg.no/enhetsregisteret/api/enheter/{id}/roller',
    probeUrl: 'https://data.brreg.no/enhetsregisteret/api/enheter/923609016/roller',
    docs: 'https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html',
    licence: 'NLOD 2.0',
    provides: ['daglig leder', 'styre', 'revisor', 'roller'],
    note: 'Les rôles déclarés, par numéro d’entreprise ; c’est la source des dirigeants norvégiens.',
    verified: {
      status: 200,
      ms: 480,
      evidence: 'rollegrupper de 923609016',
    },
  }),
  source({
    id: 'prh',
    label: 'YTJ / PRH open data',
    operator: 'Patentti- ja rekisterihallitus',
    scope: 'FI',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name={name}',
    probeUrl:
      'https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=Nokia&maxResults=1',
    docs: 'https://avoindata.prh.fi/en/',
    licence: 'CC BY 4.0',
    provides: [
      'business ID',
      'dénomination',
      'adresse',
      'code d’activité',
      'forme',
      'statut',
    ],
    note: 'Sans clé ; la recherche par nom est large (correspondances partielles), le numéro d’entreprise donne la fiche exacte.',
    verified: {
      status: 200,
      ms: 3185,
      evidence: 'totalResults 993 pour Nokia',
    },
  }),
  source({
    id: 'ares',
    label: 'ARES',
    operator: 'Ministerstvo financí / Czech open data',
    scope: 'CZ',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat',
    probeUrl:
      'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/27074358',
    docs: 'https://ares.gov.cz/',
    licence: 'Données ouvertes tchèques',
    provides: [
      'IČO',
      'dénomination',
      'adresse',
      'forme juridique',
      'NACE',
      'TVA',
    ],
    note: 'Recherche par nom en POST JSON, fiche exacte par IČO en GET ; agrège plusieurs registres tchèques.',
    verified: { status: 200, ms: 790, evidence: 'Asseco Central Europe, a.s.' },
  }),
  source({
    id: 'brasilapi',
    label: 'BrasilAPI — CNPJ',
    operator: 'BrasilAPI (open source)',
    scope: 'BR',
    kind: 'api',
    query: 'id',
    endpoint: 'https://brasilapi.com.br/api/cnpj/v1/{cnpj}',
    probeUrl: 'https://brasilapi.com.br/api/cnpj/v1/33000167000101',
    docs: 'https://brasilapi.com.br/docs',
    licence: 'Données publiques brésiliennes',
    provides: [
      'CNPJ',
      'raison sociale',
      'adresse',
      'CNAE',
      'dirigeants',
      'capital',
      'statut',
    ],
    note: 'Fiche complète par CNPJ sans compte ; la Receita fédérale publie aussi le registre entier en fichiers mensuels.',
    verified: { status: 200, ms: 767, evidence: 'PETROBRAS (33000167000101)' },
  }),
  source({
    id: 'krs',
    label: 'KRS — Krajowy Rejestr Sądowy',
    operator: 'Ministerstwo Sprawiedliwości',
    scope: 'PL',
    kind: 'api',
    query: 'id',
    endpoint:
      'https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/{krs}?rejestr=P&format=json',
    probeUrl:
      'https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000123456?rejestr=P&format=json',
    docs: 'https://api-krs.ms.gov.pl/',
    licence: 'Données ouvertes polonaises',
    provides: [
      'KRS',
      'NIP',
      'REGON',
      'dénomination',
      'adresse',
      'forme',
      'capital',
    ],
    note: 'Lecture par numéro KRS sans clé ; pas de recherche par nom dans l’API.',
    verified: { status: 200, ms: 964, evidence: 'odpis KRS 0000123456' },
  }),
  source({
    id: 'borme',
    label: 'BORME — Boletín Oficial del Registro Mercantil',
    operator: 'Boletín Oficial del Estado',
    scope: 'ES',
    kind: 'api',
    query: 'date',
    endpoint: 'https://www.boe.es/datosabiertos/api/borme/sumario/{date}',
    probeUrl: 'https://www.boe.es/datosabiertos/api/borme/sumario/20240102',
    docs: 'https://www.boe.es/datosabiertos/',
    licence: 'Données ouvertes BOE',
    provides: [
      'actes du jour',
      'sociétés citées',
      'province',
      'numéro de registre',
    ],
    note: 'Le bulletin quotidien en XML, sans clé. Le registre mercantile lui-même reste payant : le BORME donne les actes, pas la fiche complète.',
    verified: { status: 200, ms: 691, evidence: 'sumario 2024-01-02' },
  }),
  source({
    id: 'sec',
    label: 'SEC EDGAR',
    operator: 'U.S. Securities and Exchange Commission',
    scope: 'US',
    kind: 'api',
    query: 'name',
    endpoint: 'https://data.sec.gov/submissions/CIK{cik}.json',
    probeUrl: 'https://data.sec.gov/submissions/CIK0000320193.json',
    docs: 'https://www.sec.gov/search-filings/edgar-application-programming-interfaces',
    licence: 'Domaine public',
    provides: ['CIK', 'ticker', 'dénomination', 'dépôts', 'SIC'],
    note: 'Sans compte, mais un User-Agent identifiant est exigé et le débit est limité à 10 requêtes/seconde. Couvre les sociétés cotées, pas toutes les entreprises américaines.',
    verified: { status: 200, ms: 61, evidence: 'Apple Inc. (CIK 320193)' },
  }),
  source({
    id: 'ny-open-data',
    label: 'New York — Active Corporations',
    operator: 'New York State Department of State',
    scope: 'US',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://data.ny.gov/resource/n9v6-gdp6.json?$q={name}&$limit={limit}',
    probeUrl: 'https://data.ny.gov/resource/n9v6-gdp6.json?$limit=1',
    docs: 'https://data.ny.gov/Government-Finance/Active-Corporations-Beginning-1800/n9v6-gdp6',
    licence: 'Open data New York',
    provides: ['DOS ID', 'dénomination', 'date de constitution', 'statut'],
    note: 'Un État, pas les cinquante : les registres américains sont fragmentés, et c’est ici que l’absence de compte se paie en couverture, pas en friction.',
    verified: {
      status: 200,
      ms: 523,
      evidence: 'BUTCHY’S WINE & SPIRITS, INC.',
    },
  }),
  source({
    id: 'rues-co',
    label: 'RUES — Empresas registradas',
    operator: 'Cámaras de Comercio / datos.gov.co',
    scope: 'CO',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://www.datos.gov.co/resource/y69t-3r2t.json?$q={name}&$limit={limit}',
    probeUrl: 'https://www.datos.gov.co/resource/y69t-3r2t.json?$limit=1',
    docs: 'https://www.datos.gov.co/',
    licence: 'Open data Colombie',
    provides: ['NIT', 'raison sociale', 'commune', 'CIIU'],
    note: 'Jeu Socrata du registre des chambres de commerce, sans jeton ; la fraîcheur dépend de la publication.',
    verified: {
      status: 200,
      ms: 841,
      evidence: 'VERAGRO SAS (NIT 9004300063)',
    },
  }),

  // ------------------------------------------------------------- public search
  source({
    id: 'zefix',
    label: 'Zefix — registre du commerce suisse',
    operator: 'Bundesamt für Justiz',
    scope: 'CH',
    kind: 'web',
    query: 'name',
    endpoint: 'https://www.zefix.ch/en/search/entity/list?name={name}',
    probeUrl: 'https://www.zefix.ch/en/search/entity/list?name=Nestle',
    docs: 'https://www.zefix.ch',
    licence: 'Consultation publique',
    provides: ['UID', 'dénomination', 'siège', 'statut', 'but'],
    note: 'La recherche web est libre, mais l’API publique a répondu 401 le 2026-11-12 : ne pas la compter comme keyless.',
    verified: { status: 200, ms: 1281, evidence: 'page de recherche' },
  }),
  source({
    id: 'companieshouse-search',
    label: 'Companies House — recherche publique',
    operator: 'Companies House',
    scope: 'GB',
    kind: 'api',
    query: 'name',
    endpoint:
      'https://find-and-update.company-information.service.gov.uk/search/companies?q={name}',
    probeUrl:
      'https://find-and-update.company-information.service.gov.uk/search/companies?q=Tesco',
    docs: 'https://find-and-update.company-information.service.gov.uk/',
    licence: 'Open Government Licence v3.0',
    provides: [
      'company number',
      'dénomination',
      'statut',
      'forme',
      'date de constitution',
      'adresse',
    ],
    note: 'La recherche du site public répond en JSON (items[]) sans clé, là où api.company-information.service.gov.uk exige une clé gratuite. La SIC est sur la fiche HTML, pas dans cette réponse.',
    verified: {
      status: 200,
      ms: 612,
      evidence: 'items[] pour « Tesco » (TESO PLC, 00445790)',
    },
  }),
  source({
    id: 'handelsregister',
    label: 'Handelsregister',
    operator: 'Justizverwaltungen der Länder',
    scope: 'DE',
    kind: 'web',
    query: 'name',
    endpoint: 'https://www.handelsregister.de/rp_web/welcome.xhtml',
    probeUrl: 'https://www.handelsregister.de/rp_web/welcome.xhtml',
    docs: 'https://www.handelsregister.de',
    licence: 'Consultation publique',
    provides: ['HRB/HRA', 'dénomination', 'siège', 'représentants'],
    note: 'Recherche publique sans compte ; pas d’API officielle, les extraits sont payants.',
    verified: { status: 200, ms: 1016, evidence: 'page d’accueil' },
  }),
  source({
    id: 'kbopub',
    label: 'KBO/BCE — Banque-Carrefour des Entreprises',
    operator: 'SPF Économie',
    scope: 'BE',
    kind: 'web',
    query: 'id',
    endpoint: 'https://kbopub.economie.fgov.be/kbopub/zoeknummerform.html',
    probeUrl:
      'https://kbopub.economie.fgov.be/kbopub/zoeknummerform.html?nummer=0123456789',
    docs: 'https://economie.fgov.be/fr/themes/entreprises/banque-carrefour-des-entreprises',
    licence: 'Consultation publique',
    provides: [
      'numéro d’entreprise',
      'dénomination',
      'adresse',
      'activités',
      'statut',
    ],
    note: 'Consultation par numéro sans compte ; le dump open data complet demande une inscription.',
    verified: { status: 200, ms: 634, evidence: 'formulaire public' },
  }),
  source({
    id: 'ajpes',
    label: 'AJPES — registre slovène',
    operator: 'Agencija Republike Slovenije za javnopravne evidence',
    scope: 'SI',
    kind: 'web',
    query: 'name',
    endpoint: 'https://www.ajpes.si/prs/',
    probeUrl: 'https://www.ajpes.si/prs/',
    docs: 'https://www.ajpes.si/prs/',
    licence: 'Consultation publique',
    provides: ['matična številka', 'dénomination', 'adresse', 'activité'],
    note: 'Recherche publique gratuite ; les données ouvertes AJPES sont téléchargeables sans compte.',
    verified: { status: 200, ms: 1374, evidence: 'page PRS' },
  }),
  source({
    id: 'registroimprese',
    label: 'Registro Imprese',
    operator: 'InfoCamere / Chambres de commerce',
    scope: 'IT',
    kind: 'web',
    query: 'name',
    endpoint: 'https://www.registroimprese.it/',
    probeUrl: 'https://www.registroimprese.it/',
    docs: 'https://www.registroimprese.it/',
    licence: 'Consultation publique, documents payants',
    provides: ['REA', 'dénomination', 'siège', 'activité', 'statut'],
    note: 'La recherche est libre, les certificats et visures sont payants ; pas d’API ouverte.',
    verified: { status: 200, ms: 4848, evidence: 'portail public' },
  }),

  // ----------------------------------------------------------------------- bulk
  source({
    id: 'companieshouse-bulk',
    label: 'Companies House — monthly bulk',
    operator: 'Companies House',
    scope: 'GB',
    kind: 'bulk',
    query: 'country',
    endpoint: 'https://download.companieshouse.gov.uk/en_output.html',
    probeUrl: 'https://download.companieshouse.gov.uk/en_output.html',
    docs: 'https://download.companieshouse.gov.uk/en_output.html',
    licence: 'Open Government Licence v3.0',
    provides: [
      'company number',
      'dénomination',
      'statut',
      'SIC',
      'adresse',
      'date',
    ],
    note: 'Le fichier mensuel complet est gratuit et sans compte (plusieurs centaines de Mo) ; seule l’API temps réel demande une clé gratuite.',
    verified: { status: 200, ms: 403, evidence: 'page de téléchargement' },
  }),
  source({
    id: 'ariregister-open-data',
    label: 'Äriregister — open data',
    operator: 'Registrite ja Infosüsteemide Keskus',
    scope: 'EE',
    kind: 'bulk',
    query: 'country',
    endpoint: 'https://avaandmed.ariregister.rik.ee/en/downloading-open-data',
    probeUrl: 'https://avaandmed.ariregister.rik.ee/en/downloading-open-data',
    docs: 'https://avaandmed.ariregister.rik.ee/en/downloading-open-data',
    licence: 'CC BY 4.0',
    provides: ['registrikood', 'dénomination', 'adresse', 'activité', 'statut'],
    note: 'Téléchargements complets sans compte ; l’API REST, elle, demande une clé.',
    verified: { status: 200, ms: 1119, evidence: 'page de téléchargement' },
  }),

  // ------------------------------------------------------------------ catalogues
  source({
    id: 'data-gouv-fr',
    label: 'data.gouv.fr — catalogue',
    operator: 'DINUM',
    scope: 'FR',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint: 'https://www.data.gouv.fr/api/1/datasets/?q={query}',
    probeUrl:
      'https://www.data.gouv.fr/api/1/datasets/?q=entreprises&page_size=1',
    docs: 'https://www.data.gouv.fr/api/1/swagger.json',
    licence: 'Licence Ouverte 2.0',
    provides: ['jeux de données', 'fichiers', 'producteurs'],
    note: 'Portail de téléchargement : les fichiers Sirene, INPI et annuaire y sont sans compte.',
    verified: { status: 200, ms: 802, evidence: 'catalogue' },
  }),
  source({
    id: 'open-canada',
    label: 'open.canada.ca — catalogue',
    operator: 'Government of Canada',
    scope: 'CA',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint:
      'https://open.canada.ca/data/api/3/action/package_search?q={query}',
    probeUrl:
      'https://open.canada.ca/data/api/3/action/package_search?q=corporations&rows=1',
    docs: 'https://open.canada.ca/data/en/dataset',
    licence: 'Open Government Licence — Canada',
    provides: ['jeux de données', 'fichiers CSV', 'producteurs'],
    note: 'Les données fédérales des sociétés (Corporations Canada) sont téléchargeables sans compte.',
    verified: { status: 200, ms: 416, evidence: 'catalogue' },
  }),
  source({
    id: 'data-gov-au',
    label: 'data.gov.au — catalogue',
    operator: 'Australian Government',
    scope: 'AU',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint: 'https://data.gov.au/data/api/3/action/package_search?q={query}',
    probeUrl:
      'https://data.gov.au/data/api/3/action/package_search?q=abn&rows=1',
    docs: 'https://data.gov.au',
    licence: 'CC BY 3.0 AU',
    provides: ['jeux de données', 'fichiers ABN', 'producteurs'],
    note: 'L’extrait ABN complet est publié en fichier ; l’API ABN Lookup, elle, demande un GUID.',
    verified: { status: 200, ms: 642, evidence: '868 jeux pour « abn »' },
  }),
  source({
    id: 'data-gov-hk',
    label: 'data.gov.hk — catalogue',
    operator: 'Hong Kong Government',
    scope: 'HK',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint:
      'https://data.gov.hk/en-data/api/3/action/package_search?q={query}',
    probeUrl:
      'https://data.gov.hk/en-data/api/3/action/package_search?q=company&rows=1',
    docs: 'https://data.gov.hk',
    licence: 'Open data Hong Kong',
    provides: ['jeux de données', 'fichiers', 'producteurs'],
    note: 'Les registres d’entreprises n’y sont pas tous, mais le catalogue répond sans compte.',
    verified: { status: 200, ms: 715, evidence: '159 jeux pour « company »' },
  }),
  source({
    id: 'data-gov-il',
    label: 'data.gov.il — catalogue',
    operator: 'Israeli Government',
    scope: 'IL',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint: 'https://data.gov.il/api/3/action/package_search?q={query}',
    probeUrl:
      'https://data.gov.il/api/3/action/package_search?q=companies&rows=1',
    docs: 'https://data.gov.il',
    licence: 'Open data Israël',
    provides: ['jeux de données', 'fichiers', 'producteurs'],
    note: 'Le registre des sociétés y est publié par le Registrar of Companies, sans compte pour le téléchargement.',
    verified: { status: 200, ms: 886, evidence: '21 jeux « companies »' },
  }),
  source({
    id: 'data-gov-ua',
    label: 'data.gov.ua — catalogue',
    operator: 'Ukrainian Government',
    scope: 'UA',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint: 'https://data.gov.ua/api/3/action/package_search?q={query}',
    probeUrl:
      'https://data.gov.ua/api/3/action/package_search?q=%D1%94%D0%B4%D1%80&rows=1',
    docs: 'https://data.gov.ua',
    licence: 'Open data Ukraine',
    provides: ['jeux de données', 'fichiers EDR', 'producteurs'],
    note: 'L’extrait du registre unifié (ЄДР) est publié en fichiers ; le portail répond sans compte.',
    verified: { status: 200, ms: 1145, evidence: '180 jeux pour « ЄДР »' },
  }),
  source({
    id: 'datos-gob-cl',
    label: 'datos.gob.cl — catalogue',
    operator: 'Gobierno de Chile',
    scope: 'CL',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint: 'https://datos.gob.cl/api/3/action/package_search?q={query}',
    probeUrl:
      'https://datos.gob.cl/api/3/action/package_search?q=registro%20de%20empresas&rows=1',
    docs: 'https://datos.gob.cl',
    licence: 'Open data Chili',
    provides: ['jeux de données', 'fichiers', 'producteurs'],
    note: 'Le registre des entreprises chilien n’est pas entièrement ouvert, mais les jeux publiés le sont sans compte.',
    verified: {
      status: 200,
      ms: 294,
      evidence: '342 jeux « registro de empresas »',
    },
  }),
  source({
    id: 'data-gov-sg',
    label: 'data.gov.sg — catalogue',
    operator: 'GovTech Singapore',
    scope: 'SG',
    kind: 'catalogue',
    query: 'catalogue',
    endpoint:
      'https://api-production.data.gov.sg/v2/public/api/datasets?query={query}',
    probeUrl:
      'https://api-production.data.gov.sg/v2/public/api/datasets?query=ACRA',
    docs: 'https://guide.data.gov.sg/developer',
    licence: 'Singapore Open Data Licence',
    provides: ['jeux de données', 'fichiers', 'producteurs'],
    note: 'Catalogue sans clé ; les données ACRA complètes restent payantes.',
    verified: { status: 200, ms: 365, evidence: 'recherche de jeux ACRA' },
  }),
]);

/**
 * The sources that answered 401/403, or that document a mandatory key. They are
 * kept so nobody quotes them as "free": the refusal is the evidence.
 */
export const ACCOUNT_REQUIRED = Object.freeze([
  {
    id: 'companieshouse-api',
    label: 'Companies House — API',
    scope: 'GB',
    requires: 'clé gratuite',
    status: 401,
    evidence: '{"error":"Empty Authorization header"}',
    alternative: 'companieshouse-bulk',
  },
  {
    id: 'insee-sirene',
    label: 'API Sirene (Insee)',
    scope: 'FR',
    requires: 'compte Insee + clé',
    status: null,
    evidence: 'clé documentée ; l’appel sans clé a échoué côté réseau',
    alternative: 'annuaire',
  },
  {
    id: 'kvk',
    label: 'KVK — API Handelsregister',
    scope: 'NL',
    requires: 'clé payante',
    status: 401,
    evidence: 'réponse 401 sans corps',
    alternative: null,
  },
  {
    id: 'opencorporates',
    label: 'OpenCorporates — API',
    scope: 'world',
    requires: 'compte + jeton',
    status: 401,
    evidence: '{"error":{"message":"Invalid Api Token…"}}',
    alternative: 'gleif',
  },
  {
    id: 'opensanctions',
    label: 'OpenSanctions — API',
    scope: 'world',
    requires: 'clé API',
    status: 401,
    evidence: '{"detail":"No API key provided."}',
    alternative: null,
  },
  {
    id: 'dart',
    label: 'DART (Corée)',
    scope: 'KR',
    requires: 'clé gratuite',
    status: 200,
    evidence: '{"status":"010","message":"등록되지 않은 인증키입니다."}',
    alternative: null,
  },
  {
    id: 'zefix-api',
    label: 'Zefix — API REST',
    scope: 'CH',
    requires: 'authentification',
    status: 401,
    evidence: 'réponse 401 sur /ZefixPublicREST/api/v1/company/search',
    alternative: 'zefix',
  },
  {
    id: 'abr',
    label: 'ABN Lookup — JSON',
    scope: 'AU',
    requires: 'GUID d’inscription',
    status: null,
    evidence: 'GUID documenté par l’ABR',
    alternative: 'data-gov-au',
  },
  {
    id: 'nzbn',
    label: 'NZBN — API',
    scope: 'NZ',
    requires: 'clé d’abonnement',
    status: null,
    evidence: 'clé documentée par business.govt.nz',
    alternative: null,
  },
]);

/** The 27 member states, for the one regional source (VIES). */
const EU_COUNTRIES = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
]);

/** Sources that need nothing at all for a given country. */
export function keylessSourcesFor(country) {
  const code = String(country || '').toUpperCase();
  return KEYLESS_SOURCES.filter((entry) => {
    if (entry.scope === code || entry.scope === 'world') return true;
    return entry.scope === 'EU' && EU_COUNTRIES.has(code);
  });
}

/** The national, non-global sources of one country. */
export function nationalKeylessSources(country) {
  const code = String(country || '').toUpperCase();
  return KEYLESS_SOURCES.filter((entry) => entry.scope === code);
}

/**
 * Live map layers the same doctrine covers: published feeds that answer with
 * nothing but an HTTP client, a WebSocket or a public broker account. They are
 * kept out of `KEYLESS_SOURCES` because it answers "which register applies to
 * this company", not "what can the globe draw right now"; both lists share the
 * rule that an entry exists only with an observed success (`probe.ok`).
 */
export const LIVE_KEYLESS_SOURCES = Object.freeze(
  keylessLiveSources()
    .filter((entry) => entry.probe?.ok === true)
    .map((entry) =>
      Object.freeze({
        id: entry.id,
        label: entry.name,
        scope: entry.region,
        protocol: entry.protocol,
        endpoint: entry.url,
        licence: entry.license,
        auditedAt: entry.probe.checked_at ?? null,
      }),
    ),
);

/**
 * What the catalogue covers, counted by scope so a global source is not counted
 * as one country's register.
 */
export function keylessCoverage() {
  const countries = {};
  for (const entry of KEYLESS_SOURCES) {
    if (['world', 'EU'].includes(entry.scope)) continue;
    (countries[entry.scope] ||= []).push(entry.id);
  }
  return {
    auditDate: AUDIT_DATE,
    total: KEYLESS_SOURCES.length,
    world: KEYLESS_SOURCES.filter((entry) => entry.scope === 'world').map(
      (entry) => entry.id,
    ),
    regional: KEYLESS_SOURCES.filter((entry) => entry.scope === 'EU').map(
      (entry) => entry.id,
    ),
    countries,
    countriesCount: Object.keys(countries).length,
    accountRequired: ACCOUNT_REQUIRED.length,
    liveLayers: LIVE_KEYLESS_SOURCES.length,
    byKind: KEYLESS_SOURCES.reduce((counts, entry) => {
      counts[entry.kind] = (counts[entry.kind] || 0) + 1;
      return counts;
    }, {}),
  };
}

/**
 * Re-probe the catalogue. The endpoint is only a GET; a source that needs a POST
 * (ARES name search) still has a GET probe URL, so the audit stays comparable.
 * Failures are reported, never hidden.
 */
export async function probeKeylessSources({
  fetchImpl = fetch,
  timeoutMs = 12_000,
  now = () => Date.now(),
} = {}) {
  const started = now();
  const results = await Promise.all(
    KEYLESS_SOURCES.map(async (entry) => {
      const at = now();
      try {
        const response = await fetchImpl(entry.probeUrl, {
          headers: {
            Accept: 'application/json, application/xml, text/html, */*',
            'User-Agent':
              'Sextant/1.0 (keyless register audit; https://sextant.app)',
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        await response.text().catch(() => '');
        return {
          id: entry.id,
          ok: response.ok,
          status: response.status,
          ms: now() - at,
          error: null,
        };
      } catch (error) {
        return {
          id: entry.id,
          ok: false,
          status: null,
          ms: now() - at,
          error: String(error.message || error).slice(0, 200),
        };
      }
    }),
  );
  return {
    auditDate: AUDIT_DATE,
    probedAt: new Date(started).toISOString(),
    timeoutMs,
    reachable: results.filter((result) => result.ok).length,
    total: results.length,
    results,
  };
}
