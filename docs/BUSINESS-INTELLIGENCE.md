# Business intelligence

Two continuous agents write a commercial book that the globe, the chat bar and
`/api/businesses/*` read.

| Agent         | Loop                                       | Writes                                      |
| ------------- | ------------------------------------------ | ------------------------------------------- |
| 1 — harvester | one due task per cycle (20 s)              | companies from public registries            |
| 2 — enricher  | up to two queued companies per cycle (8 s) | contacts, socials, products, staff, revenue |

Both are single-flight, paced and resumable: the queue is a table, so a restart
continues where the process stopped instead of starting from zero.

## Where the data comes from

| Registry                 | Coverage                                                         | Credential                |
| ------------------------ | ---------------------------------------------------------------- | ------------------------- |
| OpenStreetMap (Overpass) | physical businesses, worldwide, with address/phone/website/hours | none                      |
| GLEIF (LEI)              | legal entities in ~200 jurisdictions                             | none                      |
| Annuaire des entreprises | France: SIREN/SIRET, siège, staff band, officers                 | none                      |
| OpenCorporates           | worldwide company registrations                                  | `OPENCORPORATES_API_KEY`  |
| Companies House          | United Kingdom                                                   | `COMPANIES_HOUSE_API_KEY` |

`GET /api/businesses/registries` reports which of them are live.

## What enrichment does, and does not

It fetches **the company's own website** (public HTTP only), reads the page and
its schema.org JSON-LD, and stores the facts — never the page. Social profiles
are recorded as links when the company publishes them. Instagram, Facebook and
LinkedIn are **not** crawled: those pages need a signed-in session and forbid
automated collection, so the agent stops at the public link.

A search provider is optional. With `SERPER_API_KEY`, `BRAVE_SEARCH_API_KEY` or
`SEARXNG_URL` set, the agent also reads public result snippets (for example a
`linkedin.com/company` result) and records the snippet URL as evidence.

Every figure states its basis:

- `reported` — the source states it (a page or a snippet mentions the revenue);
- `estimated` — derived from staff count and the sector's revenue-per-employee
  ratio in `services/starnet/agents/sectors.js`.

The agent refuses non-public addresses (loopback, private, link-local, CGNAT)
on every redirect hop, because every URL it follows came from a third party.

## The chat bar

`src/ui/views/BusinessChatView.vue` is the bar over the globe. It docks to the
right as soon as a conversation starts.

- `je cherche les chocolatiers de ma ville` — sector + place. "Ma ville" is the
  camera's position resolved against the gazetteer in `services/starnet/agents/sectors.js`.
  If the book is empty for that sector, the chat runs one live OpenStreetMap
  query so the first question still answers, and queues the task for Agent 1.
- `je suis une entreprise qui vend du chocolat, qui sont mes cibles ?` — the
  buyer graph in `services/starnet/agents/sectors.js` (`BUYER_GRAPH`) supplies the target
  segments with a fit weight and a reason; individual companies are scored by
  sector fit, distance from the profile's HQ and record completeness.
- `combien d'entreprises par secteur à Lyon ?` — aggregates, revenue proxy and
  data coverage.

Answers are computed from stored rows, never from a language model's memory, so
every count in a reply can be traced back to the book.

## Environment

| Variable                                                  | Default                                   | Effect                                                                              |
| --------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| `GEV_BUSINESS_DB`                                         | `.gev/business.sqlite`                    | SQLite file                                                                         |
| `GEV_BUSINESS_AGENTS`                                     | on                                        | `0` keeps the agents stopped until `POST /api/businesses/agents {"action":"start"}` |
| `GEV_BUSINESS_DEMO`                                       | on                                        | `0` stops the labelled DÉMO rows being seeded into an empty book                    |
| `GEV_BUSINESS_OVERPASS_URL`                               | `https://overpass-api.de/api/interpreter` | Overpass endpoint for the harvester                                                 |
| `OPENCORPORATES_API_KEY`                                  | —                                         | enables that registry                                                               |
| `COMPANIES_HOUSE_API_KEY`                                 | —                                         | enables that registry                                                               |
| `SERPER_API_KEY` / `BRAVE_SEARCH_API_KEY` / `SEARXNG_URL` | —                                         | enables search snippets during enrichment                                           |

## Publishing the map without a Node process

The agents cannot run on a static host. Export the book and let the layer read
it:

```bash
npm run business:snapshot   # writes public/business-snapshot.json
npm run build
```

The layer calls `/api/businesses/companies` first and falls back to
`/business-snapshot.json`, and its status line says which one it is showing.
A published build therefore shows a point-in-time book; contacts and revenue
are as fresh as the last export.

## API

| Route                                                       | Purpose                                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /status`                                               | agents, queue, book counters, logs                                           |
| `GET /companies?limit=&sector=&country=&city=&bbox=w,s,e,n` | mapped companies                                                             |
| `GET /stats`                                                | aggregates for a scope                                                       |
| `GET /registries`                                           | registry availability and the sector legend                                  |
| `GET /export`                                               | the book as GeoJSON                                                          |
| `GET /bulk`                                                 | the 24-directory catalogue, licences and access coverage                     |
| `GET /bulk/resolve?id=`                                     | resolve one directory's current download URL                                 |
| `GET /model`                                                | sector-model metrics, classes, version and licence                           |
| `POST /classify`                                            | `{ name }` → sector, confidence, margin, model version                       |
| `POST /chat`                                                | `{ message, at: { lat, lon } }`                                              |
| `POST /agents`                                              | `{ action: start\|stop\|harvest\|enrich\|queue\|seed, sector?, city?, at? }` |

## The dataset and its model

The served book (`.gev/business.sqlite`) holds 31,167,912 records from 27 sources,
promoted from the census in `.gev/census.sqlite` without a per-source ceiling:
Australia (9,425,723), Japan (5,850,621), the United Kingdom (5,711,779),
Singapore (2,133,906), Colombia (1,329,387), Norway (1,296,236), France
(2,007,030, from a SIRENE import explicitly capped at 2,000,000 rows) and twenty
more. Each source carries only the fields its register publishes. The exporter
(`scripts/export-business-dataset.mjs`) streams the book to CSV and JSONL with a
manifest and a completion tier; `docs/DATASET-COVERAGE.md` gives the measured
census-versus-book count, filled fields, homonyms and last error per source. See
`docs/DATA-PRODUCT.md`.

The sector fallback is a multinomial Naive Bayes trained on names from the same
register (933,759 train / 103,836 validation, 50.5% accuracy, 41.7% macro-F1
against a 29.0% majority baseline). It is used only when the NACE code maps to
`other` and the prediction passes `confidence >= 0.6` and `margin >= 1`; the
prediction and its version are stored in `evidence.sectorModel`, so a row never
pretends the registry supplied the sector. See `training/MODEL-CARD.md`.
