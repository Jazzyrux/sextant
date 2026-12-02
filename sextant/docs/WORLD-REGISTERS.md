# The world's registers

Every country publishes a company register. They do not publish it the same way,
and that difference is the first thing the collector has to know.

`services/starnet/agents/worldRegisters.js` is the directory: **67 jurisdictions**, each with
the register's name, operator, official entry point, what it publishes, its
licence, and one operational label.

| Label        | Meaning                                          | Agent 1 does                                         |
| ------------ | ------------------------------------------------ | ---------------------------------------------------- |
| `open-bulk`  | A complete dataset can be downloaded, no key     | Pull the dataset, ingest                             |
| `open-api`   | A documented API answers, free, maybe with a key | Call the API (key if declared)                       |
| `search`     | A public search exists, no bulk or API           | Research one company; never paginate the search page |
| `paid`       | Official data is sold                            | Request the licence, or use BRIS/OpenCorporates      |
| `fragmented` | One register per state, province or emirate      | Collect under-jurisdiction by under-jurisdiction     |

The counts today: 3 downloadable, 18 free APIs, 25 search-only, 17 paid, 3
fragmented. Those are the directory's labels, not a claim that every endpoint
answers from every network — that is what the scout measures.

## Agent 1: the register scout

The harvester's old unit was a _source_ (OpenStreetMap, GLEIF, the French
directory). The right unit is a _country_: its register decides what is possible.

`services/starnet/agents/registerScout.js` walks the directory, oldest probe first, and
records one of three verdicts per country in `register_probes`:

- `reachable` — the official open entry point answered a `HEAD` from this machine;
- `unreachable` — it did not (timeout, DNS, firewall). The directory entry stays
  true; the access attempt is what failed;
- `blocked` — no machine access exists by design (search-only, paid, fragmented).
  Nothing is probed, and the recorded note says which request would unblock it.

It never submits a search, never paginates a result list and never calls a paid
endpoint. A probe costs one request with an 8-second timeout.

`collectionPlan()` turns the directory into the runner's actual order of work:
download first (order 1), free APIs next (2), licence requests (3), research-only
countries (4), fragmented jurisdictions (5).

## Agent 2: the swarm

`services/starnet/agents/swarm.js` is agent 2 at swarm pace: six lanes (configurable), each
with a **mandate** — identity, reachability, people, footprint. A company is
claimed by one lane only and worked once per pass. Every field written back
carries its provenance in `evidence.swarm`: lane, mandate, source, timestamp and a
per-field confidence derived from **how** the field was obtained (company page or
register = high, search snippet = medium, derived figure = low).

The rules of the single agent still hold: LinkedIn, Facebook and Instagram are
never crawled, a social URL is only recorded when the company publishes it, and
every revenue figure keeps its `reported` / `estimated` basis.

Starting the swarm pauses the sequential enricher — one queue, one owner.

## The account-free route

The directory's `access` label answers "is this register open?", not "can this
server call it tonight?". Those are different questions: an open API behind a
signup is not usable by an agent, and creating one account per country is not a
collection strategy.

`services/starnet/agents/keylessSources.js` answers the second question. It carries the 28
sources that answered from this machine without an account or a key, each with
the status observed on the audit date, plus the nine frequently cited sources
that refused (401, invalid key) or documented a mandatory key. GLEIF and Wikidata
cover the world; 23 countries add a national API, a public search page or a bulk
file. `GET /api/businesses/keyless` returns the catalogue, `?probe=1` re-runs the
audit, and each country in `GET /api/businesses/registers` lists its keyless
source ids.

The full table, the method and the refusals are in
[KEYLESS-SOURCES.md](KEYLESS-SOURCES.md). One consequence for the directory: a
country whose official API needs a key can still be collectable, and a country
whose API is closed can still be searchable — the note says which, with the date.

## From a gap to a filed request

A blocked register is not a dead end. The unlock path the directory computes can
be filed as a real request in the platform's queue, where it is triaged, planned
and marked shipped like any other capability:

- in the chat, « débloque le Portugal » resolves the register, finds the blocker
  (licence), and files `Accès Registo Comercial — Portugal` as a `registry`
  request, deduplicated by title; an open register files nothing;
- `POST /api/businesses/registers/request { country }` does the same for a UI;
- the request appears in the Extensions console, with its reason and its votes.

The loop is therefore: directory → gap → demand → access → collection plan. No
step is implied by the previous one.

## Duplicates

Registers overlap, so the book will hold the same company twice. `GET
/api/businesses/duplicates` and the chat (« où sont les doublons ? ») report the
groups, normalised across accents, case, punctuation, legal forms and country.
A group also needs a shared place or contact point (city, postal code, website,
phone): five unrelated French companies are legitimately called "CONSEIL" in
five different towns. Nothing is merged automatically: a merge chooses an
address, a phone and a source, and that is an operator decision.

## API

| Route                                    | Purpose                                                   |
| ---------------------------------------- | --------------------------------------------------------- |
| `GET /api/businesses/registers`          | directory + coverage + gaps + plan + probes + swarm state |
| `POST /api/businesses/scout`             | `{ country }` or `{ limit, countries }` to probe now      |
| `POST /api/businesses/swarm`             | `{ action: "start" \| "stop" \| "cycle" }`                |
| `GET /api/businesses/keyless`            | keyless catalogue, `?probe=1` to audit it live            |
| `GET /api/businesses/lookup`             | one keyless connector: `?source=brreg&q=Equinor`          |
| `GET /api/businesses/duplicates`         | duplicate groups, reported only                           |
| `POST /api/businesses/registers/request` | file the access request for a country                     |

The first read of `/registers` starts the scout and keeps it walking every 90
seconds. Set `GEV_REGISTER_SCOUT=0` to keep the machine quiet.

## What this deliberately does not do

- It does not call a register "available" because a directory lists it. Only a
  probe says `reachable`, and the label is per machine, not per country.
- It does not scrape a search-only register at volume. Germany, Kenya or Morocco
  are answered by research, one company at a time, or by a filed request.
- It does not merge a paid register's data without a licence.
- It does not claim global coverage: the directory is 67 countries (Ukraine joined
  on the 2026-11-12 audit), and adding one is one entry plus its coordinates.

## Adding a country

Add an entry to `WORLD_REGISTERS` with the register's official URL, its access
label, the fields it publishes and a one-line note. If it is machine-readable,
the platform registry derives a connector from it automatically — there is no
second list to update.
