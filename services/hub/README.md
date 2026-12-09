# Sextant Hub — le seul accès aux données

Sextant (le site, le globe, les agents) ne lit plus aucun fichier de données. Il
connaît **une URL**. Derrière cette URL, ce service interroge les bases et les
API déclarées dans un dossier de données qui vit **hors du dépôt** :

```
.gev/hub/                       (HUB_DATA_DIR, à la racine du dépôt)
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
| `POST /api/v1/query` | `{connection, sql, params}` — SELECT uniquement |
| `POST /api/v1/refresh` | reconstruit les compteurs d'une connexion |

`HUB_TOKEN` (facultatif) exige `Authorization: Bearer <jeton>`.
`HUB_ALLOW_ORIGINS` liste les origines autorisées (CORS).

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

## Migration

`node scripts/hub-seed-catalog.mjs --write` exporte une dernière fois le
catalogue codé dans le dépôt vers `sources.json`. C'est un pont, pas une
dépendance : une fois exécuté, le hub ne relit plus le code du dépôt.
