# Annuaires en masse — catalogue et téléchargeur

La route `/api/businesses/keyless` répond « quelle source interroger maintenant ».
Ce document répond « quel fichier complet puis-je posséder ». Le code vit dans
`services/starnet/agents/bulkDirectories.js`, la commande dans `scripts/directories.mjs`.

## Commandes

```bash
node scripts/directories.mjs list
node scripts/directories.mjs resolve companieshouse
node scripts/directories.mjs download companieshouse --max-bytes=600000000
node scripts/directories.mjs download ny-active --url='https://data.ny.gov/resource/n9v6-gdp6.csv?$limit=200'
node scripts/directories.mjs watch
node scripts/directories.mjs status
```

- `download` écrit dans `.gev/directories/<id>/` (gitignoré), d’abord en
  `.part`, puis renomme. Chaque fichier reçoit un SHA-256 et une entrée de
  manifeste avec sa licence, sa source et sa date.
- Le nom vient de `Content-Disposition` quand le serveur le fournit : Brreg
  renvoie par exemple `enheter_….csv.gz`. Le fichier reste compressé ; le
  décompresser avec `gunzip -k` avant de l’importer.
- Le plafond par défaut est **512 Mo**. `--max-bytes` l’augmente explicitement.
  Un fichier annoncé au-delà du plafond est refusé avant le premier octet.
- HTTPS uniquement, cinq redirections maximum, `User-Agent` identifiable.
- `resolve` suit la page ou l’API pour trouver le fichier courant. Les noms
  mensuels (Companies House, Sirene, CNPJ) ne sont jamais codés en dur.
- `watch` interroge les 24 entrées en six requêtes parallèles et écrit
  `.gev/directories/watch.json`. `--fail-on-error` sort en code 1 si une source
  ne répond pas, ce qui en fait un cron utile.

## Du recensement au carnet de l’application

Un produit importé atterrit dans `.gev/census.sqlite`, pas dans la base que lit
la carte. La promotion est une étape à part, sans plafond par défaut :

```bash
node scripts/promote-census.mjs --apply                   # tout, reprise possible
node scripts/promote-census.mjs --apply --source sirene   # un produit
node scripts/promote-census.mjs --apply --keep-indexes    # garde les index pendant la copie
node scripts/promote-census.mjs --reindex                 # reconstruit les index seuls
```

- Le curseur vit dans `.gev/census-promotion-state.json` : une passe interrompue
  reprend au `rowid` suivant au lieu de recopier depuis zéro.
- Sans `--keep-indexes`, les index secondaires sont supprimés le temps de la
  copie (~36 000 lignes/s contre ~1 500 avec les index) puis reconstruits à la
  fin ; `--keep-indexes` garde la base lisible pendant toute la passe.
- Le garde-fou `--min-free-bytes` (4 Go par défaut) arrête la copie avant de
  remplir le disque ; le reçu `.gev/census-promotion.json` dit où elle s’est
  arrêtée et combien de lignes sont passées.
- La complétude mesurée (recensé vs promu, par source, avec les plafonds
  d’import) est écrite dans `source_coverage`, servie par
  `GET /api/businesses/completeness` et publiée dans `docs/DATASET-COVERAGE.md`
  par `node scripts/business-coverage-report.mjs`.

## Ce que le catalogue contient

24 produits dans 20 pays, dont **10 téléchargeables directement** :

| Pays  | Produit                          | Accès             | Licence                           |
| ----- | -------------------------------- | ----------------- | --------------------------------- |
| GB    | Companies House, fichier mensuel | page → ZIP        | OGL v3.0                          |
| NO    | Brreg entités et sous-entités    | direct CSV        | NLOD 2.0                          |
| FI    | PRH / YTJ, archive complète      | direct ZIP        | CC BY 4.0                         |
| FR    | Sirene, unités et établissements | data.gouv API     | Licence Ouverte 2.0               |
| BR    | Receita Federal CNPJ             | catalogue         | CC BY                             |
| EE    | Äriregister, huit jeux           | page + conditions | conditions du registre            |
| UA    | ЄДР, registre unifié             | dataset           | open data Ukraine                 |
| TW    | registre fiscal national         | direct CSV        | OGDL 1.0                          |
| CA    | Corporations Canada              | direct CSV        | OGL Canada                        |
| AU    | ABN Bulk Extract, ASIC           | page              | CC BY 3.0 AU                      |
| JP    | NTA, numéros de société          | page              | usage commercial avec attribution |
| SG    | ACRA via data.gov.sg             | page → URL signée | Singapore Open Data Licence       |
| NL    | KVK open data (BV/NV seulement)  | page              | CC BY 4.0                         |
| DE    | OffeneRegister (2017–2019)       | direct JSONL      | CC BY 4.0                         |
| ES    | BORME quotidien                  | API XML           | conditions BOE                    |
| MX    | INEGI DENUE                      | direct ZIP        | libre usage avec attribution      |
| CO    | RUES via Socrata                 | direct CSV        | CC BY-SA 4.0                      |
| CL    | Registro de Empresas             | page              | CC BY                             |
| US    | New York Active Corporations     | direct CSV        | open data NY                      |
| US    | SEC EDGAR full-index             | direct ZIP        | domaine public                    |
| IE    | CRO open data                    | API CKAN          | CC BY 4.0                         |
| monde | GLEIF Golden Copy                | API d’index       | CC0 + conditions d’accès          |

**11 produits sont bloqués** et listés comme tels : Californie (compte + 100 $),
CRO Ireland bulk (licence), KBO Belgique (30 000 €/an), MCA Inde (compte, données
arrêtées), Hong Kong (licence), Zefix (identifiants), Handelsregister (60/h, pas
d’API), Registro Imprese (documents payants), LBR Luxembourg (contrat), ACRA API
(appels achetés), OpenCorporates (jeton payant).

## Licences et réutilisation

Le catalogue porte la licence de chaque produit, mais trois règles priment :

1. **La licence du fichier n’est pas la licence de la plateforme.** Un portail
   open data peut héberger des jeux aux licences différentes (Brésil, Colombie).
2. **Attribution et date de mise à jour.** Licence Ouverte, OGL, CC BY et NLOD
   demandent toutes un crédit et, pour la Licence Ouverte, la date de dernière
   mise à jour. Le manifeste les enregistre.
3. **Données personnelles.** Les dirigeants, bénéficiaires effectifs et
   entrepreneurs individuels restent des personnes : base légale, minimisation
   et droit d’opposition s’appliquent même quand le registre est public. Les
   registres UBO de l’UE ne sont pas redistribution libre depuis l’arrêt CJUE
   de 2022.

Les sources non commerciales (OpenSanctions en CC BY-NC, OSM en ODbL avec
partage à l’identique) ne doivent pas être mélangées à un produit payant sans
licence séparée. Voir `docs/VISION.md`.

## Clés d’organisation

`bulkAccounts()` expose, pour chaque produit bloqué, les variables à définir une
fois (`OPENCORPORATES_API_TOKEN`, `ZEFIX_USERNAME`, `ZEFIX_PASSWORD`,
`NORTH_DATA_API_KEY`, etc.) et un booléen `configured`. La route
`/api/businesses/bulk` ne renvoie **jamais** la valeur, seulement le nom et
l’état. Une clé posée dans `.env` ou dans les secrets de l’hébergeur profite à
tous les utilisateurs de l’instance, ce qui est le principe demandé ; l’abonnement
lui-même reste un acte du propriétaire, avec son moyen de paiement.

## Veille

Un cron quotidien suffit pour détecter un nouveau fichier mensuel et une source
tombée :

```cron
15 4 * * * cd /srv/sextant && node scripts/directories.mjs watch --fail-on-error >> .gev/directories/watch.log 2>&1
```

Le rapport contient le statut, la latence et, pour Companies House et le CNPJ, le
fichier ou le dossier le plus récent détecté.
