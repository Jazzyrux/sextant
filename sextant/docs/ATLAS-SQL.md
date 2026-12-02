# Atlas CKAN en SQLite — outil d'intégration

Le catalogue atlas est la vérité mesurée ; cette base en est la matérialisation
locale pour le **tracé**. Elle ne concerne que les données non temps réel :
l'atlas CKAN change au rythme des crawls, pas à la seconde.

Objectif : au moment d'afficher une couche, lire des lignes indexées dans
SQLite au lieu de rejouer des appels par lots vers le pipeline ou les portails.

État mesuré de la base livrée :

| | |
| --- | ---: |
| Fichier | `.gev/pipeline/atlas.sqlite` |
| Indicateurs mondiaux | **49** |
| Jeux sources | **84** |
| Points | **91 051** |
| Taille | 183 631 872 octets (~184 Mo) |
| Ingestion | 2026-11-28T07:51:12.810Z |

## Commandes

```bash
# Matérialise les 49 indicateurs mondiaux depuis les snapshots mesurés
node scripts/atlas-sql.mjs ingest

# Force une relecture des sources avant matérialisation
node scripts/atlas-sql.mjs ingest --force

# État de la base
node scripts/atlas-sql.mjs status

# Requête par couche, avec filtres et pagination
node scripts/atlas-sql.mjs query --layer waste-dumps --limit 5
node scripts/atlas-sql.mjs query --layer statistical-observations --country FR --limit 10
```

Variables : `GEV_ATLAS_DB` change le chemin de la base (défaut
`.gev/pipeline/atlas.sqlite`). L'ingestion est **atomique** : si une couche est
vide ou incohérente, tout le lot est annulé et une base nouvellement créée est
supprimée.

## Outil MCP `pipeline_sqlite`

L'outil d'intégration est exposé par le MCP du pipeline, à côté de
`pipeline_atlas` :

```json
{
  "name": "pipeline_sqlite",
  "arguments": { "action": "ingest" }
}
```

| Action | Effet |
| --- | --- |
| `ingest` | Écrit les couches et points mesurés dans SQLite. `force: true` relit les sources. |
| `status` | Chemin, nombre de couches, nombre de points, date d'ingestion, taille. |
| `query` | Lit une couche (`layer` requis), filtres `country`, `theme`, `category`, `bbox`, `limit`, `offset`. |

Exemple de requête :

```json
{
  "name": "pipeline_sqlite",
  "arguments": {
    "action": "query",
    "layer": "graffiti",
    "limit": 3
  }
}
```

La réponse `query` garde le schéma `layer-point/1`, avec `storage: "sqlite"`,
`total` (points publiés de la couche) et `plotted` (lignes renvoyées).

## Lecture par le tracé

La route de points de l'atlas lit SQLite de façon transparente :

```
GET /api/pipeline/atlas/<id>/points?limit=50000
```

- si la couche existe dans SQLite avec **exactement** le comptage publié par
  `/api/pipeline/atlas`, la réponse est servie depuis SQLite et porte
  `"storage": "sqlite"` ;
- sinon (base absente, couche non ingérée, comptage divergent), la réponse
  retombe sur le snapshot JSON et porte `"storage": "json"`.

Un cache partiel ne peut donc jamais remplacer le catalogue. Le client atlas
demande 50 000 points : toutes les données publiées sont chargées, y compris
`waste-dumps` (32 471) et `graffiti` (8 832). Lorsqu'un indicateur a plusieurs
niveaux, la carte peut n'en dessiner qu'une partie au dézoom ; l'API et SQLite
conservent toujours tous les points.

Toutes les ressources ponctuelles de l’inventaire de découverte sont
matérialisées : 43 ressources sur 43, réparties en 80 jeux sources. La troisième
vague ajoute 2 507 points (dont 18 versés dans `planning-applications`) ; les
zones sont publiées à leur centroïde et les tracés à leur milieu, signalés comme
estimés. La couche entreprises n'est plus matérialisée ici : le carnet Business
Intelligence est sa seule source, et l'atlas ne duplique plus ses 51 971
entreprises dans un second indicateur.

Les autres consolidations suivent la même règle : `ev-charging` (GB + CH),
`microclimate-stations` (CH + DE + FR), `public-properties` (3 jeux HK),
`green-space-access` (GB + NO), `waste-collection-points` (AU + NO),
`cultural-venues` (2 jeux IE), `administrative-areas` (AR + CA + NO),
`air-quality-observations` (CA + US) et `population` (3 niveaux de Boston).
Trois indicateurs auparavant mono-source ont reçu une seconde source réelle :
`schools` (Trafford GB + Paris FR, 465 points), `public-parking` (Bâle CH +
Paris FR, 140) et `bike-share` (Rogaland NO + Vélib’ Paris FR, 1 781). Le
nombre de couches reste 49 ; seuls les sources et les points augmentent.
Deux indicateurs distincts restent deux couches (`carbon-storage-licences` et
`petroleum-licences`).

Chaque point conserve `sourceLayerId`, `sourceLayerLabel`, `level`,
`levelLabel`, `country`, `source` et `licence`. La table `atlas_layers` porte
`country = 'WORLD'` pour l'indicateur ; les pays restent dans
`atlas_points.country`, donc `--country FR` filtre les observations françaises
sans créer de couche France.

Le réseau climat de Bâle était auparavant trois couches pays ; il est
maintenant une seule couche `microclimate-stations` (CH 171, DE 15, FR 2).
L'ingestion SQLite conserve ces trois pays sur les points.

Mesure locale : `waste-dumps` (32 471 points) répond en ~1,0 s via SQLite,
aller-retour HTTP et sérialisation JSON compris.

## Schéma

```sql
atlas_meta(key TEXT PRIMARY KEY, value TEXT);
atlas_layers(
  id TEXT PRIMARY KEY, label TEXT, country TEXT, country_label TEXT,
  theme TEXT, area TEXT, points INTEGER, fetched_at TEXT,
  ingested_at TEXT, metadata TEXT
);
atlas_points(
  layer_id TEXT, seq INTEGER, lat REAL, lon REAL,
  country TEXT, theme TEXT, category TEXT, json TEXT,
  PRIMARY KEY (layer_id, seq)
);
```

Index : `(layer_id)`, `(country)`, `(theme)`, `(category)`, `(lat, lon)`.
`json` conserve le point `layer-point/1` complet (nom, rue, code postal,
provenance, licence, `positionEstimated`, notes, métriques) : une requête SQL
rend le même objet que le snapshot, sans reconstruction partielle.

## Portée

- La base ne remplace pas le catalogue : `/api/pipeline/atlas`, le MCP
  `pipeline_atlas` et `docs/ATLAS-CKAN.md` restent la source des comptages.
- Les sources temps réel (transit, vols, navires, séismes) ne passent pas par
  cette base.
- Les portails déjà rejetés (HTTP 000/403, GeoJSON inexploitable) ne sont pas
  retentés par l'ingestion : elle ne lit que les snapshots publiés.
