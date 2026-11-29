# Intelligence layer

Each subject gets its own context, built on demand: a graph of what is known, a
feature vector a model can consume, the dimensions no source covers yet, and the
entities that resemble it. Around that, three computations the commercial work
asks for constantly — sectorisation, route planning and the comparison of the
real footprint against the population or GDP it should serve.

```
services/starnet/intel/
  reference.js   population and GDP-per-capita series, distribution comparison
  graph.js       per-subject graph, features, similarity
  studyModel.js  quantitative and qualitative study models
  territory.js   map cells, concentration, coverage gaps
  tour.js        ordered route over located stops
  store.js       graphs, dedicated studies and counters, sources, facts
  index.js       one object: graphify, createStudy, studies, territory, reference, tour, sources
services/starnet/providers/intel.js   /api/intel/*
```

## One context per subject, versioned

`POST /api/intel/graph` with a subject builds and stores it:

| Subject   | Example                                             | What it anchors on                                                |
| --------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| `company` | `{type:'company', id}` or `{name}`                  | a row of the book                                                 |
| `sector`  | `{type:'sector', sector:'food'}`                    | every row of that sector                                          |
| `city`    | `{type:'city', city:'Lyon'}`                        | every row of that city                                            |
| `custom`  | `{type:'custom', name, city?, sector?, employees?}` | an entity submitted for study, linked to the book when it matches |

The graph holds nodes (company, sector, city, country, person, product, public
link, each attached dimension) and edges that carry their **basis**:
`observed` (a field of the book), `derived` (computed here), `declared` (a
source or the caller said so). Re-running a study bumps its `revision` instead
of overwriting it, so a study made before a dataset was attached stays
retrievable at `/api/intel/graph/<subjectKey>`.

Every graph also carries its **ML context**: `ml.features` with a numeric
`vector`, the dimensions covered, and `labelSlots` (`market_share`, `churn`,
`growth`) that stay empty. Nothing is trained or predicted here — the vector is
the input a model would take, and `labels` stays empty until real labels exist.

`POST /api/intel/similar` ranks the closest entities by a cosine over that
vector, weighted with sector, city and distance. The answer says so.

## Études quantitatives et qualitatives

Les graphes restent le contexte d’un sujet. Une **étude dédiée** est un modèle
persisté à part, avec sa propre table et son propre compteur :

```http
POST /api/intel/studies
{ "kind": "quantitative", "subject": { "type": "sector", "sector": "food" } }

POST /api/intel/studies
{ "kind": "qualitative", "subject": { "type": "company", "id": "..." } }
```

- **Quantitative** : comptages, effectifs, revenus, moyennes, médianes,
  distributions et couverture. Aucune valeur manquante n’est extrapolée ; le
  revenu ne porte que sur les lignes renseignées.
- **Qualitative** : profils déclarés, descriptions, produits, services,
  dirigeants, contacts et termes observés. Aucun sentiment, aucune intention et
  aucune croissance ne sont déduits.

Les deux modèles excluent les fiches de démonstration (`demo`) et les comptent
séparément. Chaque étude reçoit un identifiant `study_…`, une révision par
`subjectKey + kind`, et reste lisible après redémarrage.

| Route                             | Réponse                                                     |
| --------------------------------- | ----------------------------------------------------------- |
| `GET /api/intel/studies?kind=`    | Liste des études et `counters` dédiés                       |
| `GET /api/intel/studies/counters` | `quantitative`, `qualitative`, `total`, dernier identifiant |
| `GET /api/intel/studies/<id>`     | Une étude persistée                                         |

Le stockage se fait dans `.gev/intel.sqlite` : tables `studies` et
`study_counters`. Le quota commercial `studies` reste le garde-fou global ; les
compteurs `quantitative` / `qualitative` sont les compteurs dédiés du modèle et
ne sont pas dérivés de l’interface.

La console **Intelligence** expose les deux boutons `Quantitatif` et
`Qualitatif` sous le formulaire de sujet. Ils créent l’étude dédiée et affichent
ses compteurs ; le rapport consolidé les compte séparément des graphes
historiques.

## Real footprint vs reference

`GET /api/intel/reference?sector=&country=&weight=population|gdp` compares the
share of the book (or of one sector) per city with the share that city's
population — or its population weighted by national GDP per capita — would
predict. Each row carries `points` (gap in percentage points) and `index`
(1 = exactly its weight, 2 = twice it), plus the over- and under-represented
lists.

Both series are published orders of magnitude and labelled as such
(`reference.label`), and the GDP weight is marked `estimated`: a national
constant applied to a population, never a measured local income. A city without
a reference series is excluded from the ranking rather than guessed.

## Sectorisation

`GET /api/intel/territory?sector=&country=&cellKm=` cuts the located rows into a
global degree grid (stable keys, comparable across runs), aggregates count,
revenue, employees and dominant sector per cell, and reports:

- `hhi` and `concentration` (`concentrée` / `équilibrée` / `dispersée`);
- `topCells` and `core` (centre and radius holding 80 % of the points);
- `gaps.emptyCities`, the reference cities with no record at all;
- `unlocated`: rows counted but never placed, because they have no coordinates.

## Routes

`POST /api/intel/tour` with `{ids|sector|city, start?, speedKmH?, maxStops?, returnToStart?}`
orders the located stops (nearest neighbour then 2-opt) and returns the ordered
stops, the legs, the total distance and an estimated duration at the stated
speed. Distances are great-circle, so the distance is a lower bound and the
duration an estimate — the response says so in `note` and `basis`.

## Your own APIs and databases

`POST /api/intel/sources` declares a dataset once:

```json
{
  "kind": "sqlite",
  "label": "Paie",
  "dimension": "hr",
  "config": {
    "path": "/data/paie.sqlite",
    "query": "SELECT company, city, headcount FROM paie"
  },
  "mapping": {
    "name": "company",
    "city": "city",
    "metrics": { "headcount": "headcount" }
  }
}
```

- `kind: "sqlite"` opens the file **read-only** and only accepts a single
  `SELECT`.
- `kind: "http"` performs a `GET` on an `http(s)` URL whose JSON is an array (or
  `{rows|data: []}`). A token is read from the environment variable named in
  `config.tokenEnv` — a credential is never stored in the row.
- `mapping.metrics` maps `metric → column` (or `{field, unit}`).

`POST /api/intel/sources/:id/analyze` reads the dataset, replaces that source's
facts, matches them to the book by normalised name, and reports
`entities` / `matchedInBook` / `unmatchedRows`. Dimensions: `hr`, `logistics`,
`finance`, `product`, `commercial`, `mobility`, `custom`. Once a dimension has
facts, it stops appearing in a study's `missing` list and shows on the graph as
an attached dimension.

`GET /api/intel/facts?entity=<name>` returns the facts for one entity.

## In the chat

The engine recognises these before the generic intents:

| Phrase                                   | Intent      |
| ---------------------------------------- | ----------- |
| « graphify X », « le contexte de X »     | `graph`     |
| « qui me ressemble », « similaires à X » | `similar`   |
| « planifie une tournée à Lyon »          | `tour`      |
| « sectorise les chocolatiers »           | `territory` |
| « part de marché vs population »         | `reference` |

A sector filter is applied only when the sentence names exactly one sector
(whole words, plural tolerant): "sectorise le marché" would otherwise be read as
"commerce de détail" because of a passing word. Otherwise the answer covers all
sectors and says so.

## Limits

- No road network, no traffic, no timetable: routes are great-circle estimates.
- No model is trained; similarity and features are deterministic.
- Quantitative studies aggregate observed fields; qualitative studies read
  declared text and never infer sentiment.
- Reference series are rounded published figures, used for shares only.
- Attached datasets are read on demand; nothing is polled in the background.
