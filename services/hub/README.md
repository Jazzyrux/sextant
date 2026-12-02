# Sextant Hub — le seul accès aux données

Sextant (le site, le globe, les agents) ne lit plus aucun fichier de données. Il
connaît **une URL**. Derrière cette URL, ce service interroge les bases et les
API déclarées dans un dossier de données qui vit **hors du dépôt** :

```
D:/sextant-hub/                 (HUB_DATA_DIR)
  connections.json              bases SQLite/PostgreSQL/MySQL + API amont
  sources.json                  catalogue des sources (pays, licence, requêtes)
  layers.json                   couches servies (SQL, HTTP ou fichier)
  snapshots/<connexion>.json    compteurs mesurés, avec leur date
```

```
npm run hub:init     # crée le dossier de données s'il manque
npm run hub          # http://127.0.0.1:4310
```

## Règle

Aucun pays, aucun registre, aucun chiffre n'est écrit dans ce service. Ajouter
un pays, une base ou une API se fait en éditant `connections.json`,
`sources.json` ou `layers.json`. Le code ne change pas.

## PostgreSQL comme connexion

Une connexion `kind: postgres` lit une base migrée sans passer par SQLite :

```json
{
  "id": "business-pg",
  "kind": "postgres",
  "urlEnv": "HUB_POSTGRES_URL",
  "entity": "companies",
  "sourceColumn": "source"
}
```

L'URL n'est jamais codée en dur : `url` (dans le fichier), sinon la variable
nommée par `urlEnv`, sinon `HUB_POSTGRES_URL`. Le SQL du hub écrit ses
paramètres `?` ; ils deviennent `$1…$n` côté PostgreSQL, et les `?` en chaîne
littérale restent des données.

Les mêmes chemins qu'en SQLite servent Postgres : `/api/v1/query`, les couches
`sql` (worker `query-worker`) et la mesure d'une connexion
(`/api/v1/refresh`, worker `snapshot-worker`, comptage fait côté serveur).
Les couches `point`/monde restent réservées à SQLite (voir
[../docs/DB-MIGRATION.md](../docs/DB-MIGRATION.md)).

```bash
npm run pg:local -- status        # cluster local de migration
HUB_POSTGRES_URL=postgres://postgres@127.0.0.1:55432/sextant_migrated npm run hub
```

## Lecture seule, un seul écrivain

Le hub ouvre chaque base SQLite en lecture seule (`query_only = 1`) : il ne
bloque jamais un import et ne peut pas le corrompre. Le fichier reste en mode
WAL, donc les lectures continuent pendant une écriture. Les écritures (imports
de registres, cycles census) passent par un verrou `<base>.import.lock` : un
seul écrivain à la fois, un second import échoue avec un message qui nomme le
détenteur. Détail et sortie vers PostgreSQL :
[../docs/DB-MIGRATION.md](../docs/DB-MIGRATION.md).

## Surface

| Route | Réponse |
| --- | --- |
| `GET /health` | état du hub, dossier de données, mesures en cours |
| `GET /api/v1/connections` | connexions déclarées + vivacité mesurée |
| `GET /api/v1/sources` | catalogue + lignes par source (SQL) |
| `GET /api/v1/sources/:id` | lignes, clés distinctes, statuts d'une source |
| `GET /api/v1/aggregates` | agrégats officiels datés, lus par requête |
| `GET /api/v1/datasets` | instantané complet (202 tant que la mesure tourne) |
| `GET /api/v1/layers` | catalogue des couches |
| `GET /api/v1/layers/:id` | GeoJSON / JSON d'une couche |
| `GET /api/v1/layers/:id/coverage` | pays servis + lignes mesurées (couche tabulaire) |
| `POST /api/v1/query` | `{connection, sql, params}` — SELECT uniquement |
| `POST /api/v1/refresh` | reconstruit les compteurs d'une connexion |

`HUB_TOKEN` (facultatif) exige `Authorization: Bearer <jeton>`.
`HUB_ALLOW_ORIGINS` liste les origines autorisées (CORS). Toute origine
loopback `http`/`https` (`127.0.0.1`, `localhost`, port libre) est acceptée
sans configuration : un serveur de développement qui change de port ne doit pas
casser la couche.

## Déclarer une source

```json
{
  "id": "xx-registre",
  "label": "Registre national",
  "country": "XX",
  "kind": "register",
  "connection": "census",
  "licence": "CC BY 4.0",
  "url": "https://…",
  "distinct": "identifiant_national",
  "statusColumn": "status"
}
```

Une source `register` compte les lignes `WHERE source = '<id>'`.
Une source `aggregate` porte une requête et une date :

```json
{
  "id": "xx-agregat",
  "kind": "aggregate",
  "connection": "census",
  "label": "Entreprises actives (officiel)",
  "country": "XX",
  "unit": "entreprises actives",
  "sql": "SELECT value, as_of, published_at, url, licence FROM reference_aggregates WHERE id = '…'"
}
```

Si la table de référence n'existe pas encore, l'agrégat revient en erreur
explicite — jamais en valeur inventée.

## Déclarer une couche

```json
{ "id": "…", "kind": "sql",  "connection": "business", "sql": "SELECT … lat, lon FROM …" }
{ "id": "…", "kind": "http", "connection": "pipeline", "path": "/api/pipeline/layers" }
{ "id": "…", "kind": "file", "file": "layers/routes.geojson" }
```

`sql` est converti en `FeatureCollection` (colonne `geometry`, ou `lat`/`lon`).

### Une adresse se plote (`point`)

Une couche qui déclare `point` pose chaque ligne sur la carte à partir de son
adresse, sans se limiter aux lignes qui portent déjà des coordonnées :

```json
{
  "id": "entreprises-monde",
  "kind": "sql",
  "connection": "census",
  "format": "geojson",
  "point": { "lat": "lat", "lon": "lon", "address": "address", "city": "city", "country": "country" },
  "filters": ["country", "source", "sector", "status"],
  "search": ["name"],
  "pageSize": 2000,
  "maxPageSize": 20000,
  "sql": "SELECT id, source, name, country, city, address, lat, lon FROM companies"
}
```

Quatre précisions, dans cet ordre, et le point les porte toujours :

| `precision` | Point | Origine |
| --- | --- | --- |
| `address` | coordonnée du registre sur une ligne qui porte aussi une adresse | colonnes `lat`/`lon` (`pointSource: register`) |
| `exact` | coordonnée du registre | colonnes `lat`/`lon` de la ligne (`pointSource: register`) |
| `city` | centre de la ville | moyenne mesurée des lignes géolocalisées de la même ville et du même pays (`pointSource: companies`), sinon la commune du gazetteer (`pointSource: gazetteer`) |
| `country` | centre du pays | moyenne mesurée des lignes géolocalisées du pays (`pointSource: companies`), sinon point de libellé Natural Earth (`pointSource: natural-earth`) |

Une ligne sans coordonnée, sans ville mesurable et sans pays reste **non
placée** : elle est comptée dans `properties.unplotted`, jamais posée à
(0, 0). `properties.precisions` donne le compte de chaque précision, et
`properties` au niveau de la collection porte `plotted`, `unplotted`,
`precisions`, `limit`, `offset`, `filters`, `hasMore`, `nextOffset`.

Les centres viennent d'une mesure à part, `places/<connexion>.json`, qui ne lit
que les lignes déjà géolocalisées (quelques secondes) et se refait à la demande
toutes les `HUB_PLACES_TTL_MS` (24 h par défaut). Le décompte du carnet entier
reste dans `snapshots/<connexion>.json`, refait au-delà de
`HUB_SNAPSHOT_TTL_MS` (6 h par défaut) : une page ne l'attend pas. Tant que les
centres ne sont pas mesurés, la couche rend les seules coordonnées exactes et
le dit (`places: {ready: false, building: true}`).

Un pays dont aucun registre n'a encore de coordonnée (cas de la France, de
l'Australie, de l'Ukraine : seuls le Mexique et OSM portent des points) reste
plaçable au point de libellé Natural Earth, exporté une fois hors du dépôt :

```
npm run hub:places      # places/countries.json (240 pays, domaine public)
```

Ce fichier est une référence géographique versionnée, pas un chiffre : chaque
point porte `pointSource` (`register`, `companies`, `gazetteer` ou
`natural-earth`).

Un registre qui ne donne ni coordonnée ni adresse mais une ville descend au
niveau commune via un gazetteer construit hors réseau depuis les packs déjà
versionnés (`populated_places.json` + `countries.json`), point-dans-polygone et
homonymes ambigus écartés (même pays, plus de 0,2° d'écart) :

```
npm run hub:seed-gazetteer   # places/gazetteer.json (communes, hors dépôt)
```

Aucun géocodeur de voie n'existe dans le dépôt : `city` est le niveau le plus
fin pour une ligne sans coordonnée, et c'est le hub qui le dit, pas la couche.

```
GET /api/v1/layers/entreprises-monde?country=NC&limit=500
GET /api/v1/layers/entreprises-monde?country=FR&q=Air
GET /api/v1/layers/entreprises-monde?country=NC&format=rows&limit=100
GET /api/v1/layers/entreprises-monde?perCountry=120
GET /api/v1/layers/entreprises-monde?perCountry=5&format=rows
```

`?perCountry=N` sert une page de N lignes pour **chaque pays présent en base**,
fusionnées en une seule réponse : c'est la requête monde de la carte (aucune
liste de pays n'est écrite ni dans le code ni dans l'appel). Le détail par pays
reste lisible dans `properties.countries`, et chaque feature garde sa
`precision` et son `pointSource`.

`?format=rows` rend le même extrait paginé en tableau (pour un RAG textuel) :
chaque ligne porte alors `point: {lat, lon, precision, source}`, et la réponse
`plotted: {precisions, unplotted}`. `total` n'est calculé qu'avec `count=1`
(un COUNT sur des dizaines de millions de lignes peut dépasser le plafond) ;
`hasMore`/`nextOffset` suffisent à paginer. `q` est un préfixe sur les
colonnes `search`.

`GET /api/v1/layers/:id/coverage` répond, sans rien scanner, la couverture
de la couche : pays servis, lignes par pays, sources et date de la mesure. Les
pays viennent du catalogue et les compteurs de l'instantané de la connexion —
aucune liste de pays n'existe dans le code. Deux postes séparés empêchent la
couverture de promettre plus qu'elle ne mesure : `unassigned` (registres
déclarés sans pays, par exemple un registre mondial) et `undeclared` (lignes
présentes en base sans entrée de catalogue). `covered` + `unassigned` +
`undeclared` doivent recomposer `total`.

### Le monde entier (`/world`)

Une page par pays reste un extrait. Le mode monde sert **toutes les lignes
plaçables** d'une couche, une fois, dans un format que la carte dessine d'un
seul trait :

```
GET /api/v1/layers/:id/world              # méta (200) ou construction en cours (202)
GET /api/v1/layers/:id/world/positions.bin
GET /api/v1/layers/:id/world/meta.bin
```

La construction tourne en fond, une seule fois par couche, dans
`world-worker.mjs` : elle scanne la table en streaming et résout chaque point
avec **le même code que le serveur** (`point-resolver.mjs`). Rien n'est
échantillonné : `total` est le nombre de lignes lues, `count` le nombre de
points placés, `unplotted` le reste, et `countries` liste tous les codes vus
avec leur nombre de lignes. Le résultat est daté et gardé
`HUB_WORLD_TTL_MS` (24 h par défaut) dans `<DATA_DIR>/world/`.

Format des tampons (largeur fixe `8192` texels, hauteur = `ceil(count/8192)`) :

| fichier | octets | contenu |
| --- | --- | --- |
| `positions.bin` | `width*height*4` | RGBA8 : `round((lat+90)/180*65535)` sur RG, `round((lon+180)/360*65535)` sur BA |
| `meta.bin` | `width*height` | `precision<<2 \| source` ; précision `address=0, exact=1, city=2, country=3`, provenance `register=0, companies=1, gazetteer=2, natural-earth=3` |

Les texels au-delà de `count` sont nuls et ne portent aucun point. La méta
(`<DATA_DIR>/world/<id>.json`) porte `total`, `count`, `unplotted`, `width`,
`height`, `countries`, `unassigned` (lignes sans pays) et `precisions` ; la
somme de `precisions` vaut `count`, et `count + unplotted` vaut `total`.

Toute couche `sql`, carte ou tableau, s'exécute dans un worker : un balayage
lent ne gèle ni `/health` ni les autres lectures. Plafonds :
`HUB_LAYER_PAGE_SIZE` (défaut 100), `HUB_LAYER_MAX_PAGE` (5000),
`HUB_LAYER_TIMEOUT_MS` (45 000). `pageSize`/`maxPageSize`/`timeoutMs` peuvent
être déclarés par couche.

## Migration

`node scripts/hub-seed-catalog.mjs --write` exporte une dernière fois le
catalogue codé dans le dépôt vers `sources.json`. C'est un pont, pas une
dépendance : une fois exécuté, le hub ne relit plus le code du dépôt.
