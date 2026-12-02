/**
 * Company registers that publish a complete file, not just a search box.
 *
 * The keyless catalogue answers "which source answers a name right now". This
 * file answers the other question a collector asks at 3 a.m.: "which register
 * can I download once and own locally?". The unit is a *file product*: a stable
 * page, a direct URL, or an API that returns the whole register. A source that
 * only offers a per-company search page does not belong here.
 *
 * Every entry names its licence and its access route. `access` is operational:
 *  - `direct`    a file URL answers without a session or a key
 *  - `page`      a public page links the current file; the filename rotates
 *  - `api`       a public endpoint returns the full dataset (possibly paged)
 *
 * `download.type` tells the resolver how to find the current URL:
 *  - `direct`    use `url` as-is
 *  - `page`      parse the page at `url` and follow the newest file link
 *  - `datagouv`  ask the data.gouv.fr dataset API for its current resources
 *  - `datagovsg` ask the data.gov.sg poll-download endpoint for a signed URL
 *  - `gleif`     use the Golden Copy publishing index
 *  - `manual`    the page changes too often to resolve safely; open it by hand
 *
 * Nothing here downloads on import and nothing claims a file exists because a
 * blog said so: `verified` records the audit date and what was actually seen.
 */

// The date of the last full catalogue audit: individual directories may be
// re-verified later, and the newest of those dates is the catalogue's.
export const BULK_AUDIT_DATE = '2026-11-30';

const directory = (entry) => Object.freeze({ ...entry });

export const BULK_DIRECTORIES = Object.freeze([
  directory({
    id: 'companieshouse',
    label: 'Companies House — Free Company Data Product',
    operator: 'Companies House',
    country: 'GB',
    coverage: 'Sociétés actives du Royaume-Uni',
    format: 'ZIP → CSV (~55 colonnes)',
    cadence: 'Mensuelle, publiée dans les 5 jours ouvrés',
    size: '≈ 470 Mo compressé',
    licence: 'Open Government Licence v3.0',
    access: 'page',
    url: 'https://download.companieshouse.gov.uk/en_output.html',
    download: {
      type: 'page',
      url: 'https://download.companieshouse.gov.uk/en_output.html',
      pattern: 'BasicCompanyDataAsOneFile-\\d{4}-\\d{2}-\\d{2}\\.zip',
    },
    fields: [
      'company number',
      'dénomination',
      'statut',
      'date de constitution',
      'forme',
      'siège',
      'SIC',
      'comptes',
    ],
    note: 'Le fichier mensuel complet est gratuit et sans compte ; l’API temps réel demande une clé gratuite. Les dirigeants et les PSC sont des produits séparés.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'BasicCompanyDataAsOneFile-2026-11-01.zip (471 Mo) visible',
    },
  }),
  directory({
    id: 'brreg-enheter',
    label: 'Brønnøysund — Enhetsregisteret (entités)',
    operator: 'Brønnøysundregistrene',
    country: 'NO',
    coverage: 'Toutes les entités norvégiennes enregistrées',
    format: 'CSV / JSON / XLSX',
    cadence: 'Quotidienne',
    size: 'Plusieurs centaines de Mo',
    licence: 'NLOD 2.0',
    access: 'direct',
    url: 'https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv',
    download: {
      type: 'direct',
      url: 'https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv',
    },
    fields: [
      'organisasjonsnummer',
      'dénomination',
      'forme',
      'adresse',
      'NACE',
      'effectif',
      'statut',
    ],
    note: 'Le téléchargement complet est documenté sans inscription ; les rôles et dirigeants sont dans /roller, les sous-entités dans /underenheter.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'endpoint documenté dans l’API Brreg, non rejoué ici',
    },
  }),
  directory({
    id: 'brreg-underenheter',
    label: 'Brønnøysund — sous-entités',
    operator: 'Brønnøysundregistrene',
    country: 'NO',
    coverage: 'Établissements secondaires norvégiens',
    format: 'CSV / JSON / XLSX',
    cadence: 'Quotidienne',
    size: 'Plusieurs centaines de Mo',
    licence: 'NLOD 2.0',
    access: 'direct',
    url: 'https://data.brreg.no/enhetsregisteret/api/underenheter/lastned/csv',
    download: {
      type: 'direct',
      url: 'https://data.brreg.no/enhetsregisteret/api/underenheter/lastned/csv',
    },
    fields: ['organisasjonsnummer', 'nom', 'adresse', 'NACE', 'entité mère'],
    note: 'À charger avec le fichier des entités : une société peut avoir plusieurs établissements.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'endpoint documenté dans l’API Brreg, non rejoué ici',
    },
  }),
  directory({
    id: 'prh-ytj',
    label: 'PRH / YTJ — toutes les entreprises finlandaises',
    operator: 'Patentti- ja rekisterihallitus',
    country: 'FI',
    coverage: 'Entreprises du registre du commerce finlandais',
    format: 'ZIP → JSON',
    cadence: 'Quotidienne',
    size: 'Quelques centaines de Mo',
    licence: 'CC BY 4.0',
    access: 'direct',
    url: 'https://avoindata.prh.fi/opendata-ytj-api/v3/all_companies',
    download: {
      type: 'direct',
      url: 'https://avoindata.prh.fi/opendata-ytj-api/v3/all_companies',
    },
    fields: [
      'business ID',
      'dénomination',
      'forme',
      'siège',
      'adresse',
      'statut',
      'activité',
    ],
    note: 'Un seul GET renvoie l’archive complète, sans clé. Les indépendants, municipalités et sociétés fiscales n’y sont pas.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'archive complète documentée par PRH, non rejouée ici',
    },
  }),
  directory({
    id: 'sirene',
    label: 'Sirene — base complète (Insee)',
    operator: 'Insee / data.gouv.fr',
    country: 'FR',
    coverage: 'Unités légales et établissements français',
    format: 'ZIP → CSV, Parquet',
    cadence: 'Mensuelle',
    size: '≈ 1 Go (unités) à 3 Go (établissements)',
    licence: 'Licence Ouverte 2.0',
    access: 'page',
    url: 'https://www.data.gouv.fr/fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret/',
    download: {
      type: 'datagouv',
      url: 'https://www.data.gouv.fr/api/1/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret/',
    },
    fields: [
      'SIREN',
      'SIRET',
      'dénomination',
      'catégorie juridique',
      'NAF',
      'adresse',
      'effectif',
      'état',
    ],
    note: 'Les URL des ressources changent chaque mois : le résolveur interroge l’API data.gouv.fr au lieu de coder un nom de fichier. Le CSV est annoncé en fin de vie au profit du Parquet.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'page dataset et ressources ZIP/Parquet visibles',
    },
  }),
  directory({
    id: 'cnpj',
    label: 'Receita Federal — CNPJ (données ouvertes)',
    operator: 'Receita Federal do Brasil',
    country: 'BR',
    coverage: 'Toutes les personnes morales brésiliennes',
    format: 'ZIP → CSV (point-virgule)',
    cadence: 'Mensuelle',
    size: '≈ 7–8 Go compressé, ~37 fichiers',
    licence: 'CC BY',
    access: 'page',
    url: 'https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj',
    download: {
      // Receita Federal moved the monthly files behind a public Nextcloud
      // share. The share token is public; WebDAV lists the month directories
      // and serves the Empresas ZIPs without a login.
      type: 'webdav',
      url: 'https://arquivos.receitafederal.gov.br/public.php/webdav/',
      shareToken: 'YggdBLfdninEJX9',
    },
    fields: [
      'CNPJ',
      'raison sociale',
      'nature juridique',
      'capital',
      'CNAE',
      'adresse',
      'téléphone',
      'email',
      'associés',
    ],
    note: 'Le catalogue dados.gov.br renvoie 200 et reste la voie stable ; l’ancien index Apache arquivos.receitafederal.gov.br a répondu 404 le 12/11/2026. Les fichiers sont Empresas, Estabelecimentos, Socios et les tables de référence.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence:
        'catalogue dados.gov.br joignable ; index Apache 404 ce jour-là',
    },
  }),
  directory({
    id: 'estonia-ariregister',
    label: 'Äriregister — open data',
    operator: 'Registrite ja Infosüsteemide Keskus',
    country: 'EE',
    coverage: 'Entités estoniennes actives, en liquidation ou faillite',
    format: 'CSV / XML / JSON',
    cadence: 'Quotidienne',
    size: 'Quelques centaines de Mo',
    licence: 'Conditions du registre (attribution)',
    access: 'page',
    url: 'https://avaandmed.ariregister.rik.ee/en/downloading-open-data',
    download: {
      type: 'page',
      url: 'https://avaandmed.ariregister.rik.ee/en/downloading-open-data',
    },
    fields: [
      'registrikood',
      'dénomination',
      'adresse',
      'forme',
      'capital',
      'dirigeants',
      'actionnaires',
      'bénéficiaires',
    ],
    note: 'Huit jeux téléchargeables après acceptation des conditions, sans compte. L’API REST, elle, demande un contrat gratuit.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'page officielle listant huit jeux, non rejouée ici',
    },
  }),
  directory({
    id: 'ukraine-edr',
    label: 'ЄДР — registre unifié ukrainien',
    operator: 'Ministère de la Justice',
    country: 'UA',
    coverage: 'Personnes morales, entrepreneurs et divisions',
    format: 'ZIP → XML',
    cadence: 'Hebdomadaire (reprise en janvier 2026)',
    size: 'Plusieurs Go',
    licence: 'Open data Ukraine (attribution)',
    access: 'page',
    url: 'https://data.gov.ua/dataset/03cc1239-3988-4451-aa0d-aadb77448714',
    download: {
      // The three public archives (FSU/FOP/UO) are linked from the page.
      type: 'page',
      url: 'https://data.gov.ua/dataset/03cc1239-3988-4451-aa0d-aadb77448714',
    },
    fields: [
      'EDRPOU',
      'dénomination',
      'adresse',
      'activité',
      'fondateurs',
      'bénéficiaires',
      'statut',
    ],
    note: 'La publication a repris le 19 janvier 2026 après suspension ; la complétude et certains champs peuvent encore varier.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'dataset officiel identifié, téléchargement non rejoué',
    },
  }),
  directory({
    id: 'taiwan-tax',
    label: 'Taïwan — registre national des affaires',
    operator: 'Ministry of Finance, Fiscal Information Agency',
    country: 'TW',
    coverage: 'Entreprises actives enregistrées fiscalement',
    format: 'CSV',
    cadence: 'Quotidienne',
    size: '≈ 100 Mo',
    licence: 'Open Government Data License 1.0',
    access: 'direct',
    url: 'https://eip.fia.gov.tw/data/BGMOPEN1.csv',
    download: {
      type: 'direct',
      url: 'https://eip.fia.gov.tw/data/BGMOPEN1.csv',
    },
    fields: [
      'numéro unifié',
      'dénomination',
      'adresse',
      'capital',
      'date de création',
      'forme',
      'code d’activité',
    ],
    note: 'Fichier direct confirmé le 12/11/2026 ; l’API officielle data.gcis.nat.gov.tw demande une notification et une liste blanche d’IP.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence:
        'BGMOPEN1.csv et BGMOPEN1.zip visibles sur data.gov.tw/dataset/9400',
    },
  }),
  directory({
    id: 'canada-federal',
    label: 'Corporations Canada — sociétés fédérales',
    operator: 'ISED / Corporations Canada',
    country: 'CA',
    coverage: 'Sociétés constituées au niveau fédéral',
    format: 'CSV (quatre sous-ensembles, EN/FR)',
    cadence: 'Quotidienne',
    size: '≈ 100 Mo par fichier',
    licence: 'Open Government Licence — Canada',
    access: 'direct',
    url: 'https://d4bf66bykfyaf.cloudfront.net/corporations-active-cbca-en.csv',
    download: {
      type: 'direct',
      url: 'https://d4bf66bykfyaf.cloudfront.net/corporations-active-cbca-en.csv',
    },
    fields: [
      'numéro de société',
      'dénomination',
      'statut',
      'loi constitutive',
      'siège',
      'activité',
    ],
    note: 'Quatre fichiers : actives CBCA, actives hors CBCA, inactives CBCA, inactives hors CBCA. Les registres provinciaux restent séparés.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'fichier CloudFront listé sur open.canada.ca, non rejoué ici',
    },
  }),
  directory({
    id: 'australia-abn',
    label: 'ABN Bulk Extract',
    operator: 'Australian Business Register',
    country: 'AU',
    coverage: 'Entités avec un Australian Business Number',
    format: 'ZIP → XML, fichiers hebdomadaires',
    cadence: 'Hebdomadaire',
    size: 'Plusieurs centaines de Mo',
    licence: 'CC BY 3.0 AU',
    access: 'page',
    url: 'https://data.gov.au/data/dataset/abn-bulk-extract',
    download: {
      type: 'page',
      url: 'https://data.gov.au/data/api/3/action/package_show?id=abn-bulk-extract',
    },
    fields: [
      'ABN',
      'statut',
      'type d’entité',
      'noms',
      'état et code postal',
      'ACN',
      'GST',
    ],
    note: 'L’extrait complet est public ; l’API ABN Lookup, elle, demande un GUID gratuit. Les trading names ne sont plus mis à jour depuis 2012. À ne pas confondre : l’ABN est le registre des identifiants fiscaux (y compris fermés), l’ASIC le registre des sociétés, et l’ABS ne publie qu’une statistique agrégée (2 814 778 entreprises actives au 30/06/2026), pas des entités téléchargeables.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'jeu data.gov.au identifié, téléchargement non rejoué',
    },
  }),
  directory({
    id: 'australia-asic',
    label: 'ASIC — registre des sociétés',
    operator: 'Australian Securities and Investments Commission',
    country: 'AU',
    coverage: 'Sociétés enregistrées auprès d’ASIC',
    format: 'CSV mensuel',
    cadence: 'Mensuelle (rafraîchie chaque semaine)',
    size: '≈ 380 Mo',
    licence: 'CC BY 3.0 AU',
    access: 'page',
    url: 'https://data.gov.au/data/dataset/asic-companies',
    download: {
      type: 'page',
      url: 'https://data.gov.au/data/api/3/action/package_show?id=asic-companies',
    },
    fields: ['nom', 'ACN', 'type', 'classe', 'statut', 'dates', 'état', 'ABN'],
    note: 'Le fichier est daté (company_YYYYMM.csv), remplacé chaque mois, tabulé malgré l’extension .csv ; les documents ASIC restent payants. C’est le registre des sociétés proprement dit (~4,45 M de lignes, ~3,3 M de sociétés uniques), distinct de l’ABN (identifiants fiscaux) et des comptages ABS (statistique agrégée).',
    verified: {
      date: '2026-11-23',
      status: 200,
      evidence: 'company_202611.csv publié sur data.gov.au (464 Mo, CC BY 3.0 AU) ; import complet rejoué le 30/11/2026',
    },
  }),
  directory({
    id: 'newcaledonia-ridet',
    label: 'RIDET — entreprises actives (ISEE)',
    operator: 'ISEE — Institut de la statistique et des études économiques',
    country: 'NC',
    coverage: 'Entreprises actives au RIDET (liste nominative)',
    format: 'JSON / CSV via l’API Opendatasoft',
    cadence: 'Trimestrielle',
    size: '≈ 40 500 entreprises actives',
    licence: 'Licence Ouverte v2.0',
    access: 'api',
    url: 'https://data.gouv.nc/explore/dataset/entreprises-actives-au-ridet/',
    download: {
      type: 'api',
      url: 'https://data.gouv.nc/api/explore/v2.1/catalog/datasets/entreprises-actives-au-ridet/exports/json',
    },
    fields: [
      'RIDET (rid7)',
      'dénomination',
      'forme juridique',
      'NAF / APE',
      'commune',
      'province',
    ],
    note: 'Registre statistique des entreprises actives tenu par l’Isee ; le registre légal reste le RCS tenu par la DECAT. La liste diffusée ne porte pas de dirigeant ni d’adresse personnelle.',
    verified: {
      date: '2026-11-30',
      status: 200,
      evidence:
        'total_count=40 469 lu sur /records (API Opendatasoft v2.1), licence Ouverte v2.0 affichée sur le jeu',
    },
  }),
  directory({
    id: 'japan-nta',
    label: 'NTA — numéros de société japonais',
    operator: 'National Tax Agency',
    country: 'JP',
    coverage: 'Toutes les sociétés enregistrées au Japon',
    format: 'ZIP → CSV / XML',
    cadence: 'Mensuelle + deltas quotidiens sur 40 jours',
    size: '≈ 242 Mo (CSV national)',
    licence: 'Usage libre, y compris commercial, avec attribution',
    access: 'page',
    url: 'https://www.houjin-bangou.nta.go.jp/download/zenken/index.html',
    download: {
      // The national CSV is behind a POST form, but the form is public and
      // carries a one-time token. The resolver reads it from the page.
      type: 'page',
      url: 'https://www.houjin-bangou.nta.go.jp/download/zenken/index.html',
    },
    fields: [
      'numéro de société',
      'dénomination',
      'adresse',
      'préfecture',
      'code postal',
      'dates',
      'successeur',
    ],
    note: 'Le fichier national et les archives par préfecture sont libres ; l’API Web demande un identifiant d’application (délai de quelques semaines).',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'page de téléchargement officielle identifiée',
    },
  }),
  directory({
    id: 'singapore-acra',
    label: 'ACRA — entités enregistrées',
    operator: 'Accounting and Corporate Regulatory Authority / data.gov.sg',
    country: 'SG',
    coverage: '≈ 2,1 millions d’entités',
    format: 'CSV (27 fichiers A–Z)',
    cadence: 'Mensuelle (le 16)',
    size: '≈ 223 Mo pour le fichier simple',
    licence: 'Singapore Open Data Licence',
    access: 'page',
    url: 'https://data.gov.sg/datasets/d_3f960c10fed6145404ca7b821f263b87/view',
    download: {
      type: 'datagovsg',
      url: 'https://api-open.data.gov.sg/v1/public/api/datasets/d_3f960c10fed6145404ca7b821f263b87/poll-download',
    },
    fields: [
      'UEN',
      'statut',
      'dénomination',
      'type',
      'date d’enregistrement',
      'adresse',
      'code postal',
    ],
    note: 'Le fichier simple ne contient que huit colonnes ; les 27 CSV de la collection ACRA en ont 53. Les sociétés gazetted ont des champs retirés.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'jeu data.gov.sg identifié, téléchargement non rejoué',
    },
  }),
  directory({
    id: 'netherlands-kvk',
    label: 'KVK — open data set',
    operator: 'Kamer van Koophandel',
    country: 'NL',
    coverage: 'Seulement les BV et NV',
    format: 'ZIP → CSV (point-virgule)',
    cadence: 'Périodique',
    size: 'Quelques dizaines de Mo',
    licence: 'CC BY 4.0 (pas de ré-identification)',
    access: 'page',
    url: 'https://www.kvk.nl/producten-bestellen/kvk-handelsregister-open-data-set',
    download: {
      type: 'manual',
      url: 'https://www.kvk.nl/producten-bestellen/kvk-handelsregister-open-data-set',
    },
    fields: [
      'date de début',
      'actif',
      'insolvabilité',
      'forme',
      'région postale',
      'SBI',
    ],
    note: 'Gratuit et sans abonnement, mais volontairement limité aux BV/NV et sans données personnelles ; le code postal est réduit à deux chiffres.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'page produit KVK identifiée',
    },
  }),
  directory({
    id: 'germany-offeneregister',
    label: 'OffeneRegister — dump allemand',
    operator: 'Open Knowledge Foundation Deutschland',
    country: 'DE',
    coverage: 'Sociétés allemandes (collection 2017–2019, incomplète)',
    format: 'JSONL.bz2 / SQLite.gz',
    cadence: 'Statique, non rafraîchie',
    size: '≈ 250 Mo (JSONL) / 740 Mo (SQLite)',
    licence: 'CC BY 4.0 (sources officielles sous réserve)',
    access: 'direct',
    url: 'https://daten.offeneregister.de/de_companies_ocdata.jsonl.bz2',
    download: {
      type: 'direct',
      url: 'https://daten.offeneregister.de/de_companies_ocdata.jsonl.bz2',
    },
    fields: [
      'numéro de registre',
      'dénomination',
      'siège',
      'dirigeants',
      'inscriptions liées',
    ],
    note: 'Utile comme socle historique, pas comme registre vivant : le Handelsregister officiel n’a pas de bulk et limite l’accès automatisé à 60 consultations/heure.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'fichiers listés par OffeneRegister, non rejoués ici',
    },
  }),
  directory({
    id: 'spain-borme',
    label: 'BORME — actes publiés au bulletin',
    operator: 'Boletín Oficial del Estado',
    country: 'ES',
    coverage: 'Actes déposés au registre mercantile espagnol',
    format: 'XML / JSON / PDF par jour',
    cadence: 'Quotidienne (jours ouvrés)',
    size: 'Quelques Mo par jour',
    licence: 'Conditions de réutilisation du BOE',
    access: 'api',
    url: 'https://www.boe.es/datosabiertos/api/borme/sumario/20240102',
    download: {
      type: 'direct',
      url: 'https://www.boe.es/datosabiertos/api/borme/sumario/20240102',
      headers: { Accept: 'application/xml' },
    },
    fields: [
      'sociétés citées',
      'province',
      'numéro de registre',
      'type d’acte',
      'date',
    ],
    note: 'Ce n’est pas un snapshot : il faut cumuler les jours pour reconstruire l’état. La fiche complète du registre reste payante.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'sumario XML du 2024-01-02',
    },
  }),
  directory({
    id: 'mexico-denue',
    label: 'INEGI DENUE — répertoire économique',
    operator: 'INEGI',
    country: 'MX',
    coverage: 'Établissements économiques mexicains',
    format: 'ZIP → CSV',
    cadence: 'Annuelle',
    size: 'Plusieurs centaines de Mo',
    licence: 'Términos de libre uso INEGI',
    access: 'direct',
    url: 'https://www.inegi.org.mx/contenidos/masiva/denue/denue_00_71_csv.zip',
    download: {
      type: 'direct',
      url: 'https://www.inegi.org.mx/contenidos/masiva/denue/denue_00_71_csv.zip',
    },
    fields: [
      'nom',
      'raison sociale',
      'activité SCIAN',
      'adresse',
      'effectif',
      'téléphone',
      'email',
      'site',
      'coordonnées',
    ],
    note: 'Répertoire statistique d’établissements, pas le registre mercantile : pas de RFC comme clé, et la couverture privilégie les établissements visibles.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'archive nationale listée par l’INEGI, non rejouée ici',
    },
  }),
  directory({
    id: 'colombia-rues',
    label: 'RUES — registre des chambres de commerce',
    operator: 'Confecámaras / datos.gov.co',
    country: 'CO',
    coverage: '≈ 9,2 millions de lignes, 36 colonnes',
    format: 'CSV via Socrata',
    cadence: 'Mensuelle',
    size: '≈ 1 Go',
    licence: 'CC BY-SA 4.0',
    access: 'direct',
    url: 'https://www.datos.gov.co/api/views/c82u-588k/rows.csv?accessType=DOWNLOAD',
    download: {
      type: 'direct',
      url: 'https://www.datos.gov.co/api/views/c82u-588k/rows.csv?accessType=DOWNLOAD',
    },
    fields: [
      'chambre',
      'numéro d’enregistrement',
      'dénomination',
      'NIT',
      'type',
      'statut',
      'activité',
      'commune',
      'adresse',
    ],
    note: 'Le miroir open data est la voie sans compte ; le rapport complet de RUES demande un NIT et un jeton par email.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'jeu Socrata c82u-588k identifié',
    },
  }),
  directory({
    id: 'chile-res',
    label: 'Registro de Empresas y Sociedades',
    operator: 'Ministerio de Economía',
    country: 'CL',
    coverage: 'Sociétés constituées sous le régime simplifié (Ley 20.659)',
    format: 'CSV annuel',
    cadence: 'Mensuelle / annuelle',
    size: '≈ 21 Mo pour 2026',
    licence: 'CC BY',
    access: 'page',
    url: 'https://datos.gob.cl/dataset/registro-de-empresas-y-sociedades',
    download: {
      // The dataset page is resolved through its public CKAN API; the files
      // are the annual simplified-regime constitutions.
      type: 'page',
      url: 'https://datos.gob.cl/dataset/registro-de-empresas-y-sociedades',
    },
    fields: [
      'RUT',
      'raison sociale',
      'dates de constitution',
      'région',
      'commune',
      'forme',
    ],
    note: 'Couverture partielle : seulement les sociétés du régime simplifié, sans adresse de rue ni activité économique.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: null,
      evidence: 'jeu datos.gob.cl identifié',
    },
  }),
  directory({
    id: 'ny-active',
    label: 'New York — Active Corporations',
    operator: 'New York State Department of State',
    country: 'US',
    coverage: '≈ 4,3 millions de sociétés actives à New York',
    format: 'CSV / JSON via Socrata',
    cadence: 'Mensuelle',
    size: '≈ 1 Go',
    licence: 'Open data New York (licence non explicite)',
    access: 'direct',
    url: 'https://data.ny.gov/resource/n9v6-gdp6.csv',
    download: {
      type: 'direct',
      url: 'https://data.ny.gov/resource/n9v6-gdp6.csv',
    },
    fields: [
      'DOS ID',
      'dénomination',
      'date de dépôt',
      'comté',
      'juridiction',
      'type',
      'adresse',
    ],
    note: 'Un État, pas les cinquante : les registres américains sont fragmentés. La licence commerciale n’est pas explicitement écrite, à vérifier avant revente.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'corps CSV renvoyé par data.ny.gov',
    },
  }),
  directory({
    id: 'gleif',
    label: 'GLEIF — Golden Copy',
    operator: 'Global Legal Entity Identifier Foundation',
    country: 'world',
    coverage: '≈ 3,5 millions d’entités avec LEI, plus de 200 juridictions',
    format: 'XML / CSV / JSON, ZIP',
    cadence: 'Trois fois par jour + deltas',
    size: '≈ 914 Mo (XML complet)',
    licence: 'CC0 1.0 (conditions d’accès séparées)',
    access: 'api',
    url: 'https://www.gleif.org/en/lei-data/gleif-golden-copy',
    download: {
      type: 'api',
      url: 'https://api.gleif.org/api/v1/lei-records',
    },
    fields: [
      'LEI',
      'dénomination',
      'adresse',
      'juridiction',
      'forme',
      'statut',
      'relations parentales',
    ],
    note: 'Registre d’identifiants légaux (LEI) adossés aux registres nationaux : ce n’est pas un registre d’entreprises et il ne couvre que les entités qui ont demandé un LEI. Il fournit la clé de raccordement et les relations de groupe.',
    verified: {
      date: '2026-11-30',
      status: 200,
      evidence:
        'API /lei-records mesurée par pays (AU 54 034, NZ 4 152, MH 3 016, WS 920, VU 165) ; golden copy CSV 488,76 Mo / 3 511 034 LEI confirmée sur publishes/lei2',
    },
  }),
  directory({
    id: 'sec-edgar',
    label: 'SEC EDGAR — full-index',
    operator: 'U.S. Securities and Exchange Commission',
    country: 'US',
    coverage: 'Sociétés qui déposent auprès de la SEC',
    format: 'Z / GZ / ZIP / IDX',
    cadence: 'Quotidienne, index trimestriels',
    size: 'Plusieurs Go',
    licence: 'Domaine public (travaux du gouvernement fédéral)',
    access: 'direct',
    url: 'https://www.sec.gov/Archives/edgar/full-index/master.zip',
    download: {
      type: 'direct',
      url: 'https://www.sec.gov/Archives/edgar/full-index/master.zip',
      headers: { 'User-Agent': 'Sextant/1.0 (contact@sextant.app)' },
    },
    fields: [
      'CIK',
      'dénomination',
      'formulaire',
      'date de dépôt',
      'accession',
      'période',
    ],
    note: 'Couvre les déposants, pas toutes les entreprises américaines. Un User-Agent identifiant est exigé et le débit est limité à 10 requêtes/seconde.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'master.zip, company.zip et xbrl.zip visibles à la racine',
    },
  }),
  directory({
    id: 'ireland-cro',
    label: 'CRO — open data (CKAN)',
    operator: 'Companies Registration Office',
    country: 'IE',
    coverage: 'Sociétés irlandaises, snapshot quotidien',
    format: 'ZIP → CSV (snapshot complet)',
    cadence: 'Quotidienne',
    size: '≈ 47 Mo compressé',
    licence: 'CC BY 4.0',
    access: 'direct',
    url: 'https://opendata.cro.ie/dataset/bf6f837d-0946-4c14-9a99-82cd6980c121/resource/3fef41bc-b8f4-4b10-8434-ce51c29b1bba/download/companies.csv.zip',
    download: {
      type: 'direct',
      url: 'https://opendata.cro.ie/dataset/bf6f837d-0946-4c14-9a99-82cd6980c121/resource/3fef41bc-b8f4-4b10-8434-ce51c29b1bba/download/companies.csv.zip',
    },
    fields: [
      'company_num',
      'company_name',
      'company_status',
      'company_type',
      'registration date',
      'address',
      'NACE',
    ],
    note: 'Le snapshot CSV complet est téléchargeable sans clé ; l’API datastore reste disponible mais n’est pas nécessaire. Les images de documents restent payantes.',
    verified: {
      date: BULK_AUDIT_DATE,
      status: 200,
      evidence: 'companies.csv.zip visible via resource_show',
    },
  }),
]);

/**
 * Bulk products that exist but cannot be collected for free: a fee, a login, a
 * negotiated licence, or no machine access at all. They are listed so the
 * catalogue never pretends the gap is smaller than it is, and so the owner can
 * decide which account is worth opening for every user of this instance.
 */
export const BULK_BLOCKED = Object.freeze([
  {
    id: 'california-sos',
    label: 'California SOS — bulk business entities',
    country: 'US',
    requires:
      'compte + 100 $ pour le master, gratuit mais connecté pour le hebdomadaire',
    env: ['CA_SOS_BULK_ACCOUNT'],
    note: 'Le registre de Californie n’a pas de dump anonyme ; le bulk est vendu ou réservé aux comptes.',
  },
  {
    id: 'ireland-cro-bulk',
    label: 'CRO Ireland — bulk complet',
    country: 'IE',
    requires: 'licence payante',
    env: ['CRO_BULK_LICENCE'],
    note: 'Le snapshot CKAN est gratuit ; le registre complet et les images de documents sont sous licence payante.',
  },
  {
    id: 'belgium-kbo-full',
    label: 'KBO/BCE — réutilisation complète',
    country: 'BE',
    requires: '30 000 €/an pour la réutilisation commerciale complète',
    env: ['KBO_REUSE_LICENCE'],
    note: 'La consultation publique reste libre ; le dump open data gratuit demande une inscription et exclut certains usages.',
  },
  {
    id: 'india-mca',
    label: 'MCA — Company Master Data',
    country: 'IN',
    requires: 'compte data.gov.in, données arrêtées fin 2023',
    env: ['DATA_GOV_IN_API_KEY'],
    note: 'Le catalogue indique une souscription connectée et un arrêt de mise à jour ; à ne pas présenter comme courant.',
  },
  {
    id: 'hongkong-cr',
    label: 'Hong Kong Companies Registry — bulk',
    country: 'HK',
    requires: 'licence négociée',
    env: ['HK_CR_BULK_LICENCE'],
    note: 'Pas de fichier complet gratuit ; ICRIS est payant à la fiche et le Bulk Data Transfer Service est sous contrat.',
  },
  {
    id: 'switzerland-zefix-bulk',
    label: 'Zefix — API REST',
    country: 'CH',
    requires: 'identifiants délivrés par l’Office fédéral de la justice',
    env: ['ZEFIX_USERNAME', 'ZEFIX_PASSWORD'],
    note: 'L’API a répondu 401 sans identifiants ; pas de bulk public, seulement une recherche web.',
  },
  {
    id: 'germany-handelsregister',
    label: 'Handelsregister — accès automatisé',
    country: 'DE',
    requires: '60 consultations/heure maximum, pas d’API',
    env: ['NORTH_DATA_API_KEY'],
    note: 'Le registre officiel n’a ni bulk ni API ; les dumps commerciaux (OpenRegister, North Data) sont payants.',
  },
  {
    id: 'italy-registro',
    label: 'Registro Imprese — données officielles',
    country: 'IT',
    requires: 'documents payants, pas de bulk gratuit',
    env: ['REGISTRO_IMPRESE_API_KEY'],
    note: 'La recherche est libre, les visures et états financiers sont vendus à l’acte.',
  },
  {
    id: 'luxembourg-rcs',
    label: 'LBR / RCS — API',
    country: 'LU',
    requires: 'demande motivée + contrat',
    env: ['LBR_API_KEY'],
    note: 'Pas d’API publique ; l’accès machine s’obtient par accord avec le Luxembourg Business Registers.',
  },
  {
    id: 'singapore-acra-api',
    label: 'ACRA API Marketplace',
    country: 'SG',
    requires: 'appels achetés par paquets',
    env: ['ACRA_API_KEY'],
    note: 'Le fichier open data reste gratuit ; l’API temps réel est facturée à l’appel.',
  },
  {
    id: 'opencorporates',
    label: 'OpenCorporates — API',
    country: 'world',
    requires: 'jeton payant (offre gratuite réservée aux projets open data)',
    env: ['OPENCORPORATES_API_TOKEN'],
    note: 'La couverture est excellente mais la licence commerciale n’est pas gratuite ; GLEIF reste l’alternative mondiale sans compte.',
  },
]);

/**
 * Paid or account-bound products, with the environment variables the owner sets
 * once so every user of this instance benefits. Values are never returned: the
 * route reports only whether a name is configured.
 */
export function bulkAccounts(env = process.env) {
  return BULK_BLOCKED.map((entry) => ({
    id: entry.id,
    label: entry.label,
    country: entry.country,
    requires: entry.requires,
    env: entry.env || [],
    configured: (entry.env || []).every((name) => Boolean(env[name])),
    funding: 'owner',
  }));
}

/** Entries whose file can be fetched without opening a browser. */
export function isDirectBulk(entry) {
  return entry?.access === 'direct' || entry?.download?.type === 'datagouv';
}

/** The bulk products covering a country, plus the worldwide one. */
export function bulkDirectoriesFor(country) {
  const code = String(country || '').toUpperCase();
  return BULK_DIRECTORIES.filter(
    (entry) => entry.country === code || entry.country === 'world',
  );
}

/** Counts for the panel and the chat, never a claim of complete coverage. */
export function bulkCoverage() {
  const countries = {};
  for (const entry of BULK_DIRECTORIES) {
    if (entry.country === 'world') continue;
    (countries[entry.country] ||= []).push(entry.id);
  }
  return {
    auditDate: BULK_AUDIT_DATE,
    total: BULK_DIRECTORIES.length,
    countries: Object.keys(countries).sort(),
    countriesCount: Object.keys(countries).length,
    direct: BULK_DIRECTORIES.filter((entry) => entry.access === 'direct')
      .length,
    pages: BULK_DIRECTORIES.filter((entry) => entry.access === 'page').length,
    apis: BULK_DIRECTORIES.filter((entry) => entry.access === 'api').length,
    world: BULK_DIRECTORIES.filter((entry) => entry.country === 'world').map(
      (entry) => entry.id,
    ),
    blocked: BULK_BLOCKED.length,
    byCountry: countries,
  };
}

/** The newest UK monthly file, from the public download page. */
export function companiesHouseLatest(html) {
  const matches = [
    ...String(html || '').matchAll(
      /BasicCompanyDataAsOneFile-(\d{4}-\d{2}-\d{2})\.zip/g,
    ),
  ];
  if (!matches.length) return null;
  const dates = matches.map((match) => match[1]).sort();
  const date = dates[dates.length - 1];
  return {
    date,
    url: `https://download.companieshouse.gov.uk/BasicCompanyDataAsOneFile-${date}.zip`,
  };
}

/** The newest monthly directory in the Brazilian open-data index. */
export function brazilLatest(html) {
  const months = [...String(html || '').matchAll(/href="(\d{4}-\d{2})\/?"/g)]
    .map((match) => match[1])
    .sort();
  const month = months[months.length - 1];
  if (!month) return null;
  return {
    month,
    url: `https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/${month}/`,
  };
}

const USER_AGENT = 'Sextant/1.0 (bulk directory resolver; contact@sextant.app)';

function webdavHrefs(xml) {
  return [...String(xml || '').matchAll(/<d:href>([\s\S]*?)<\/d:href>/gi)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

async function listWebdav(url, { token, fetchImpl, timeoutMs = 15_000 }) {
  const auth = Buffer.from(`${token}:`).toString('base64');
  const response = await fetchImpl(url, {
    method: 'PROPFIND',
    headers: {
      Accept: 'application/xml',
      Authorization: `Basic ${auth}`,
      Depth: '1',
      'User-Agent': USER_AGENT,
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!response.ok && response.status !== 207)
    throw new Error(`WebDAV: HTTP ${response.status}`);
  const body = await response.text();
  return webdavHrefs(body).map((href) => {
    const clean = decodeURIComponent(href);
    return {
      href: clean,
      name: clean.replace(/\/$/, '').split('/').pop(),
      directory: /\/$/.test(clean),
    };
  });
}

async function resolveWebdav({ id, entry, fetchImpl, timeoutMs }) {
  const base = entry.download.url.endsWith('/')
    ? entry.download.url
    : `${entry.download.url}/`;
  const root = await listWebdav(base, {
    token: entry.download.shareToken,
    fetchImpl,
    timeoutMs,
  });
  const months = root
    .filter((item) => item.directory && /^\d{4}-\d{2}$/.test(item.name))
    .map((item) => item.name)
    .sort();
  const month = months[months.length - 1];
  if (!month) throw new Error(`${id}: no monthly WebDAV directory`);
  const directory = await listWebdav(new URL(`${month}/`, base).toString(), {
    token: entry.download.shareToken,
    fetchImpl,
    timeoutMs,
  });
  const files = directory
    .filter((item) => !item.directory && /^Empresas\d*\.zip$/i.test(item.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => ({
      url: new URL(
        `${month}/${encodeURIComponent(item.name)}`,
        base,
      ).toString(),
      name: item.name,
      bytes: null,
    }));
  if (!files.length) throw new Error(`${id}: no Empresas ZIP in ${month}`);
  return {
    id,
    kind: 'index',
    month,
    files,
    auth: Buffer.from(`${entry.download.shareToken}:`).toString('base64'),
    resolvedAt: new Date().toISOString(),
  };
}

function assertHttps(value, label) {
  const url = new URL(value);
  if (url.protocol !== 'https:')
    throw new Error(`${label} must use https, got ${url.protocol}`);
  return url;
}

/**
 * Resolve the current file for one entry. Network failures are returned, not
 * hidden: the caller decides whether a stale URL is better than no file.
 */
export async function resolveBulkDownload(
  id,
  {
    fetchImpl = fetch,
    timeoutMs = 15_000,
    preferFormat = null,
    resourcePattern = null,
  } = {},
) {
  const entry = BULK_DIRECTORIES.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`Unknown bulk directory: ${id}`);
  const type = entry.download?.type || 'direct';
  // Un export d'API se résout sans requête : l'URL est le fichier lui-même.
  // Un `/records` paginé plafonne souvent à 100 lignes ; l'export sert le lot.
  if (type === 'api') {
    return {
      id,
      kind: 'api',
      url: entry.download.url || entry.url,
      resolvedAt: new Date().toISOString(),
    };
  }
  if (type === 'webdav') {
    return resolveWebdav({ id, entry, fetchImpl, timeoutMs });
  }
  if (type === 'direct' || type === 'manual') {
    return {
      id,
      kind: type,
      url: entry.download.url || entry.url,
      resolvedAt: new Date().toISOString(),
    };
  }
  const response = await fetchImpl(entry.download.url, {
    headers: {
      Accept: 'application/xml, application/json, text/html, */*',
      'User-Agent': USER_AGENT,
      ...(entry.download.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`resolve ${id}: HTTP ${response.status}`);
  if (type === 'page') {
    const body = await response.text();
    if (id === 'companieshouse') {
      const latest = companiesHouseLatest(body);
      if (!latest)
        throw new Error('Companies House: no monthly file on the page');
      return {
        id,
        kind: 'file',
        ...latest,
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'cnpj') {
      const latest = brazilLatest(body);
      if (!latest) throw new Error('CNPJ: no monthly directory in the index');
      return {
        id,
        kind: 'index',
        ...latest,
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'estonia-ariregister') {
      const match =
        /href="([^"]*ettevotja_rekvisiidid__lihtandmed\.csv\.zip)"/i.exec(body);
      if (!match) throw new Error('Estonia: basic CSV ZIP not found');
      return {
        id,
        kind: 'file',
        url: new URL(match[1], entry.download.url).toString(),
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'australia-asic') {
      const payload = JSON.parse(body);
      const resources = payload?.result?.resources || [];
      const resource = resources
        .filter((candidate) => /zip/i.test(candidate.format || ''))
        .sort((a, b) =>
          String(b.last_modified || '').localeCompare(
            String(a.last_modified || ''),
          ),
        )[0];
      if (!resource?.url) throw new Error('ASIC: no ZIP resource');
      return {
        id,
        kind: 'file',
        url: resource.url,
        title: resource.name,
        format: resource.format,
        bytes: resource.size ?? null,
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'chile-res') {
      const api = await fetchImpl(
        'https://datos.gob.cl/api/3/action/package_show?id=registro-de-empresas-y-sociedades',
        {
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'follow',
        },
      );
      if (!api.ok) throw new Error(`Chile: HTTP ${api.status} sur CKAN`);
      const payload = await api.json();
      const files = (payload?.result?.resources || [])
        .filter((resource) => /csv/i.test(resource.format || ''))
        .filter((resource) => /^https:\/\//.test(resource.url || ''))
        .sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || '')),
        )
        .map((resource) => ({
          url: resource.url,
          name: resource.name,
          bytes: resource.size ?? null,
        }));
      if (!files.length) throw new Error('Chile: no CSV resources');
      return {
        id,
        kind: 'index',
        files,
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'japan-nta') {
      const tokenName =
        /name="(jp\.go\.nta\.houjin_bangou[^"]*request\.token)"\s+value="([^"]+)"/i.exec(
          body,
        );
      const fileNo = /doDownload\((\d+)\)/.exec(body);
      if (!tokenName || !fileNo)
        throw new Error('Japan NTA: token or download file id not found');
      return {
        id,
        kind: 'post',
        url: entry.download.url,
        tokenName: tokenName[1],
        token: tokenName[2],
        fileNo: fileNo[1],
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'ukraine-edr') {
      const matches = [
        ...String(body).matchAll(
          /https:\/\/data\.gov\.ua\/[^"']+\/download\/(fsu|fop|uo)\.zip/gi,
        ),
      ];
      const files = [...new Set(matches.map((match) => match[0]))].map(
        (url) => ({
          url,
          name: url.split('/').pop(),
          bytes: null,
        }),
      );
      if (!files.length) throw new Error('Ukraine EDR: no ZIP resources');
      return {
        id,
        kind: 'index',
        files,
        resolvedAt: new Date().toISOString(),
      };
    }
    if (id === 'australia-abn') {
      const payload = JSON.parse(body);
      const files = (payload?.result?.resources || [])
        .filter(
          (candidate) =>
            /zip/i.test(candidate.format || '') &&
            /^https:\/\//.test(candidate.url || '') &&
            /public_split_/i.test(
              `${candidate.name || ''} ${candidate.url || ''}`,
            ),
        )
        .sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || '')),
        )
        .map((candidate) => ({
          url: candidate.url,
          name: candidate.name,
          bytes: candidate.size ?? null,
        }));
      if (!files.length) throw new Error('ABN: no split ZIP resources');
      return {
        id,
        kind: 'index',
        files,
        resolvedAt: new Date().toISOString(),
      };
    }
    throw new Error(`resolve ${id}: no page parser for this entry`);
  }
  if (type === 'datagouv') {
    const body = await response.json();
    const resources = (body.resources || [])
      .filter((resource) => /^https:\/\//.test(resource.url || ''))
      // Documentation files are CSV too. Never let a variable dictionary win
      // over the actual stock file just because it was modified more recently.
      .filter(
        (resource) =>
          !/documentation|description|liste[- ]csv|dessin[- ]de[- ]fichier/i.test(
            `${resource.title || ''} ${resource.url || ''}`,
          ),
      )
      .filter((resource) =>
        resourcePattern
          ? new RegExp(resourcePattern, 'i').test(
              `${resource.title || ''} ${resource.url || ''}`,
            )
          : true,
      )
      .sort((a, b) =>
        String(b.last_modified || '').localeCompare(
          String(a.last_modified || ''),
        ),
      );
    const wanted = String(preferFormat || '').toLowerCase();
    const resource =
      (wanted
        ? resources.find(
            (candidate) =>
              String(candidate.format || '').toLowerCase() === wanted,
          )
        : null) ||
      resources.find((candidate) => /parquet/i.test(candidate.format || '')) ||
      resources[0];
    if (!resource) throw new Error('data.gouv.fr: dataset has no resources');
    return {
      id,
      kind: 'file',
      url: resource.url,
      title: resource.title,
      format: resource.format,
      bytes: resource.filesize ?? null,
      resolvedAt: new Date().toISOString(),
    };
  }
  if (type === 'datagovsg') {
    const body = await response.json();
    const url = body?.data?.url || body?.url;
    if (!url) throw new Error('data.gov.sg: no signed download URL');
    return { id, kind: 'file', url, resolvedAt: new Date().toISOString() };
  }
  if (type === 'gleif') {
    const body = await response.json();
    const publishes = Array.isArray(body)
      ? body
      : body.data || body.publishes || [];
    const latest = publishes
      .filter((publish) => publish && (publish.files || publish.downloadUrl))
      .sort((a, b) =>
        String(b.publishDate || b.date || '').localeCompare(
          String(a.publishDate || a.date || ''),
        ),
      )[0];
    return {
      id,
      kind: latest ? 'index' : 'api-index',
      url: latest?.downloadUrl || entry.download.url,
      publish: latest || null,
      resolvedAt: new Date().toISOString(),
    };
  }
  throw new Error(`resolve ${id}: unsupported download type ${type}`);
}

/** Reject a redirect chain that leaves https or exceeds five hops. */
export async function fetchHttps(url, options = {}) {
  let current = assertHttps(url, 'download').toString();
  const follow = options.redirect === 'follow';
  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(current, { ...options, redirect: 'manual' });
    if (!follow || ![301, 302, 303, 307, 308].includes(response.status))
      return response;
    const location = response.headers.get('location');
    if (!location) return response;
    current = new URL(location, current).toString();
    assertHttps(current, 'redirect');
  }
  throw new Error('download: more than five redirects');
}
