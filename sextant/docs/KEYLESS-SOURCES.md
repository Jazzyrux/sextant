# Sources without an account

An agent cannot fill in a signup form at three in the morning. This page is the
list of company sources that answer with nothing but an HTTP client, and the
method that keeps the list honest.

## The rule

A source enters `services/starnet/agents/keylessSources.js` only if **all** of these hold:

1. it answered from this machine on the audit date, and the HTTP status is stored
   with the entry (`verified.status`);
2. it needs no account, no key and no approval queue — a public web search counts,
   a "free API after registration" does not;
3. its licence and what it publishes are known, and its limits are written down.

The opposite list, `ACCOUNT_REQUIRED`, keeps the refusals we actually saw (401,
"no API key", an invalid key message). Those sources are not silently dropped:
they are named, with their evidence, so nobody quotes them as free.

## What is verified — 12 November 2026

28 sources answer without an account: 13 APIs, 5 public search pages, 2 bulk
downloads and 8 open-data catalogues, covering 23 countries plus two worldwide
sources and one European one.

### Worldwide and European

| Source              | Kind | Query             | Entry point                                                                  |
| ------------------- | ---- | ----------------- | ---------------------------------------------------------------------------- |
| GLEIF — LEI records | API  | name, country     | `https://api.gleif.org/api/v1/lei-records?filter[entity.legalName]=…`        |
| Wikidata — SPARQL   | API  | name, identifiers | `https://query.wikidata.org/sparql`                                          |
| VIES — EU VAT       | API  | VAT number        | `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/{country}/vat/{vat}` |

GLEIF is the reason the strategy works at all: about 2.5 million legal entities
in more than 200 jurisdictions, one endpoint, no account. Wikidata adds the
cross-identifiers (LEI, SIREN, Companies House, CNPJ) and the big groups. Neither
is an exhaustive company register — a company without an LEI is absent from
GLEIF — but together they make the world reachable before any national account
exists.

### National APIs

| Country | Source                       | Query                  | Fields                                         |
| ------- | ---------------------------- | ---------------------- | ---------------------------------------------- |
| FR      | Annuaire des entreprises     | name                   | SIREN/SIRET, siège, effectif, dirigeants, NAF  |
| NO      | Enhetsregisteret (Brreg)     | name                   | org. number, address, NACE, employees, website |
| FI      | YTJ / PRH                    | name, business ID      | business ID, address, activity code, form      |
| CZ      | ARES                         | name (POST), IČO (GET) | IČO, address, legal form, NACE, VAT            |
| BR      | BrasilAPI                    | CNPJ (14 digits)       | CNPJ, address, CNAE, partners, capital         |
| PL      | KRS                          | KRS number             | KRS, NIP, REGON, address, capital              |
| ES      | BORME                        | date                   | daily acts, companies, province                |
| US      | SEC EDGAR                    | name, ticker           | CIK, ticker, filings, SIC                      |
| US      | New York Active Corporations | name                   | DOS ID, name, incorporation date               |
| CO      | RUES — Empresas registradas  | name, NIT              | NIT, name, municipality, CIIU                  |

The runner exposes five of them as connectors (`brreg`, `prh`, `ares`,
`brasilapi`, `sec`); the French directory and GLEIF were already there. The other
rows are catalogue-only: their query model does not fit a company-name search
(KRS and BORME take an identifier and a date), so they are reported, not faked.

### Public search pages

Zefix (CH), Handelsregister (DE), KBO/BCE (BE), AJPES (SI) and Registro Imprese
(IT) publish a free search page without an account. They have no usable open API
— Zefix's REST endpoint answered 401 on the audit date — so the swarm reads them
only through their public pages, and the catalogue says `kind: web`.

### Bulk downloads

Companies House (GB) publishes its full monthly file for free, no account; only
the real-time API needs a key. Äriregister (EE) publishes full open-data
downloads; its REST API needs a key. Both are `kind: bulk`: useful for a scheduled
import, not for a one-company lookup.

### Open-data catalogues

data.gouv.fr (FR), open.canada.ca (CA), data.gov.au (AU), data.gov.hk (HK),
data.gov.il (IL), data.gov.ua (UA), datos.gob.cl (CL) and data.gov.sg (SG) are
CKAN-style portals that answer without a key. They are where the bulk files of
the countries whose live API is closed can still be downloaded — a catalogue is
not a company API, and the entry says so.

## What still needs an account

| Source                   | What it asks        | Evidence                                 |
| ------------------------ | ------------------- | ---------------------------------------- |
| Companies House API (GB) | free key            | `401 Empty Authorization header`         |
| API Sirene (FR)          | Insee account + key | documented key; use the Annuaire instead |
| KVK (NL)                 | paid key            | `401`                                    |
| OpenCorporates           | account + token     | `401 Invalid Api Token`                  |
| OpenSanctions            | key                 | `401 No API key provided`                |
| DART (KR)                | free key            | `status 010`, unregistered key           |
| Zefix REST (CH)          | authentication      | `401`                                    |
| ABN Lookup JSON (AU)     | GUID                | documented; use the data.gov.au extract  |
| NZBN API (NZ)            | subscription key    | documented                               |

That is nine accounts for the sources people cite most, not two hundred. The
worldwide routes (GLEIF, Wikidata) cover every country first; a national API is
an improvement, not a prerequisite.

## Using it

```bash
# the catalogue, grouped by scope, with the audit date
curl -s localhost:3001/api/businesses/keyless | jq '.countriesCount, .byKind'

# a live audit: one GET per source, ten-minute cache, failures reported
curl -s 'localhost:3001/api/businesses/keyless?probe=1' | jq '.probe.reachable, .probe.results[] | select(.ok == false)'

# query one keyless connector, normalised to the book's company shape
curl -s 'localhost:3001/api/businesses/lookup?source=brreg&q=Equinor&limit=2' | jq '.companies[].name'
```

In the chat: « quelles sources marchent sans compte ? » answers from the same
catalogue — world sources, national APIs, the account-required list and the
audit date. The registers endpoint attaches each country's keyless source ids
(`coverage.countries[].keyless`), so the coverage layer and the panel can show a
country as reachable without a signup.


## Couches live sans compte

Le même principe s'applique aux flux cartographiques : seule une source dont
l'audit a observé un succès (`probe.ok`) entre ici. Elles sont tenues hors de
`KEYLESS_SOURCES` — qui répond « quel registre s'applique à cette entreprise » —
mais exposées par la même doctrine sous `LIVE_KEYLESS_SOURCES`, avec leur jeton
de couche et leur licence.

**44 couches branchées** (11 135 sources : 1 133 flux uniques + 10 000 capteurs citoyens openSenseMap), collecte réelle du 2026-12-02 ; deux lignes
restent documentées non branchées parce qu'elles refusent l'accès sans compte
(`aisstream`, `openaq`). Chaque couche a non seulement répondu, mais rendu au
moins un objet via `collectSnapshot` du dépôt : 424 flux GTFS-RT, 672 systèmes
GBFS et 39 autres flux. Détail complet :
[LIVE-SOURCES.md](LIVE-SOURCES.md) et `src/live/sources.json`.

| Famille | Couches |
|---|---|
| Capacités et disponibilités | 673 |
| Mobilité terrestre | 430 |
| Météo et aléas | 21 |
| Événements et contraintes | 4 |
| Observation terrestre | 4 |
| Maritime et ports | 1 |
| Aviation et logistique | 1 |
| Énergie et réseaux | 1 |

```bash
npm run live:audit     # rejoue la sonde, écrit .gev/live-sources/audit.json
npm run live:demo -- --id pegelonline --id gtfsrt-adelaide-metro-1772 \
  --id gbfs-voi-paris-voi-paris
```

## Adding a source

Add it to `KEYLESS_SOURCES` with its endpoint template, a `probeUrl` that returns
data (not a documentation page), its licence, its fields, and the status you just
observed. Add the country to `WORLD_REGISTERS` if it is missing. If the source
needs an account, put it in `ACCOUNT_REQUIRED` instead — with the refusal. Run
`node --test services/starnet/agents/keylessSources.test.mjs`; the test refuses an entry
without an https endpoint, a unique id, a 200 audit or a licence note.
