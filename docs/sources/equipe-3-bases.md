# Équipe 3 — bases ouvertes branchées dans ATLAS

Relevé du **15 décembre 2026**, depuis la machine de build de cette session.
Chaque ligne du tableau vient d'une requête réellement exécutée ; le code HTTP,
la taille de la réponse et le nombre d'objets rendus sont écrits tels quels. Une
base refusée porte sa cause, jamais un « à vérifier ».

Méthode : `fetch` HTTP avec l'en-tête `Origin` du site publié
(`https://sextant-application-wgbp6l.freebuff.site`) pour lire la règle CORS ; un
client PostgreSQL minimal (protocole de démarrage + `Q`, TLS accepté) pour la
seule base qui n'écoute pas en HTTP ; les volumes annoncés par une source
(`numberMatched`, `file:size`, `pages`) sont distingués des volumes mesurés.

## 1. Ce qui a été branché — quatre couches dans la liste unique

| Couche | Base | Lecture mesurée | Ce que la carte en fait |
| --- | --- | --- | --- |
| `ouvert-postgis-railways` | CARTO SQL API v2 sur PostgreSQL/PostGIS (`public.carto.com`) | 25 413 lignes lues, 1 396 480 sommets, 29 931 154 octets, 3,0 s | polygones fermés ? non : **polylignes complètes**, jamais un point |
| `ouvert-gisco-nuts` | Eurostat GISCO, NUTS 2024 | 1 798 régions (39 + 115 + 299 + 1 345), 52 495 sommets, 2 960 803 octets | contours complets, quatre niveaux réunis |
| `ouvert-wikidata-centrales` | Wikidata Query Service (SPARQL) | 1 088 lignes lues, 1 060 objets distincts géolocalisés | points, un par centrale (P625) |
| `ouvert-banque-mondiale-population` | Banque mondiale, WDI (`SP.POP.TOTL`) | 17 556 valeurs pays-année, 3 528 198 octets ; 211 pays placés | point dérivé du pays publié par la Banque |

Aucune de ces lectures n'a de plafond : la page suivante reprend au dernier
identifiant reçu, jusqu'à ce que la base rende moins que la page demandée. Le
compteur affiché est le compte lu, pas un total déclaré.

Code : `public/atlas/open-bases.js` (les quatre lecteurs, un par base),
`public/atlas/live-layers.js` (la liste unique : les bases ouvertes y sont des
lignes comme les relevés du dépôt), `index.html` (l'ordre de chargement).

## 2. Inventaire — 34 bases testées

### 2.1 Bases PostgreSQL / PostGIS publiques

| Base | Connexion | Identifiants | Licence | Couverture / volume | Fraîcheur | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Open SGID (Utah, UGRC) | `opensgid.ugrc.utah.gov:5432`, base `opensgid`, schémas par thème | `agrc` / `agrc`, publiés dans la doc ; aucun compte | CC BY 4.0 (couche OSM Places en ODbL) | 27 thèmes ; `cadastre` 75 tables, `environment` 30, `boundaries` 27, `society` 24 | par couche, exemple OSM Places déc. 2026 | **testé** : `SELECT PostGIS_Version()` → `3.6 USE_GEOS=1 USE_PROJ=1 USE_STATS=1` ; puis 12 schémas comptés. Refusé comme couche : Postgres n'est pas joignable depuis un navigateur, et le site publié est statique. |
| CARTO `public` (SQL API v2 sur PostGIS) | `https://public.carto.com/api/v2/sql?q=…&format=json` | aucune clé pour un `SELECT` public | non publiée par CARTO ; Natural Earth = domaine public | `ne_10m_railroads_public` 25 413 lignes, 138 801 743 o à 9 décimales / 29 931 154 o à 5 | données du compte de démonstration, ~6 ans | **testé et branché** |
| PostgREST (auto-hébergé) | — | — | — | — | — | **refusé** : aucun hôte de démonstration public publié, seulement `localhost` dans la doc |
| Supabase (REST public) | `https://<projet>.supabase.co/rest/v1/…` | `apikey` obligatoire à chaque requête | par projet | par projet | par projet | **refusé** : clé requise, donc hors de la doctrine « sans compte » |
| CARTO SQL API v3 | `https://<région>/v3/sql/<connexion>/query` | jeton Bearer obligatoire | par projet | par projet | par projet | **refusé** : jeton obligatoire |

### 2.2 Entreprises spatiales en HTTP

| Base | Connexion | Identifiants | Licence | Couverture / volume | Fraîcheur | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| IGN Géoplateforme — BD TOPO, WFS | `https://data.geopf.fr/wfs/ows` (WFS 2.0, `CRS:84`) | aucune | Licence Ouverte 2.0 (Etalab) | `BDTOPO_V3:cours_d_eau` : 1 objet en 4 757 o ; volume annoncé 155 748 objets, ~1,35 Go mesuré par le dépôt | BD TOPO trimestrielle | **testé** (200, `MultiLineString`). Refusé comme couche : 1,35 Go de géométrie, pas un fichier raisonnable pour un navigateur. |
| IGN — ADMINEXPRESS communes | même WFS, `ADMINEXPRESS-COG-CARTO.LATEST:commune` | aucune | Licence Ouverte 2.0 | 34 946 communes (annuaire IGN) ; 1 objet = 8 388 o | millésime ADMINEXPRESS | **testé** (200, `MultiPolygon`). Non branché : doublon avec les contours déjà servis. |
| IGN Géorisques WFS | `https://www.georisques.gouv.fr/services` | aucune | Licence Ouverte 2.0 | `GetCapabilities` 329 299 o | continu | **testé** (200). Déjà servi par la couche `france-georisques`. |
| IGN apicarto cadastre | `https://apicarto.ign.fr/api/cadastre/parcelle?code_insee=75101` | aucune | Licence Ouverte 2.0 | réponse 147 o | continu | **refusé** : `numberMatched: 0` pour une commune réelle, 8,7 s de latence |
| BAN — api-adresse | `https://api-adresse.data.gouv.fr/search/` | aucune | Licence Ouverte 2.0 | recherche, 2 objets en 945 o | continu | **testé** (200, CORS `*`). Recherche ponctuelle, pas une couche. |
| data.gouv.fr (CKAN) | `https://www.data.gouv.fr/api/1/datasets/` | aucune | Licence Ouverte selon jeu | 2 jeux en 20 427 o | continu | **testé** (200, CORS `*`) |
| data.gov.au (CKAN) | `https://data.gov.au/data/api/3/action/package_search` | aucune | CC BY selon jeu | — | — | **refusé** : aucun octet reçu, délai dépassé à 12 s puis à 60 s |
| Geoscience Australia (ArcGIS) | `https://services.ga.gov.au/gis/services/geology/MapServer` | aucune | CC BY 4.0 | — | — | **refusé** : `HTTP 400 ArcGIS Server Error` sur `f=pjson` et sur `WFSServer` |
| ABS Data API (Australie) | `https://api.data.abs.gov.au/dataflow` | aucune | CC BY 4.0 | — | — | **refusé** : résolution DNS en échec (`fetch failed`) |
| Bureau of Meteorology (Australie) | `http://www.bom.gov.au/fwo/…json` | aucune | CC BY 3.0 AU | — | — | **refusé** : `HTTP 403 Access Denied` |
| EEA — discodata SQL | `https://discodata.eea.europa.eu/sql?query=…` | aucune | CC BY 4.0 | — | — | **refusé** : `HTTP 503`, page « Temporary disruption to European Environment Agency online services » |
| EEA — GeoServer WFS | `https://gis.eea.europa.eu/geoserver/ows` | aucune | CC BY 4.0 | — | — | **refusé** : `HTTP 503`, même page de panne |
| Copernicus Data Space — STAC | `https://catalogue.dataspace.copernicus.eu/stac/collections` | aucune pour le catalogue | Copernicus, libre | 44 113 o de collections | quotidien | **testé** (200, CORS `*`). Refusé comme couche : les actifs demandent un jeton par collection. |
| Copernicus DEM 30 m (S3) | `https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/…` | aucune | Copernicus, libre | — | — | **refusé** : la clé d'objet essayée rend `404 NoSuchKey` ; aucune clé n'a été vérifiée, donc rien n'est promis |

### 2.3 OpenStreetMap, Wikidata, contours

| Base | Connexion | Identifiants | Licence | Couverture / volume | Fraîcheur | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Wikimedia Wikidata — SPARQL | `https://query.wikidata.org/sparql` | aucune | CC0 1.0 | 1 060 centrales (P31 `Q159719` + P625), 1 088 lignes ; 1 228 canaux (`Q12284` + P402) | continu | **testé et branché** |
| OSM — Overpass API | `https://overpass-api.de/api/interpreter` | aucune | ODbL 1.0 | — | temps réel | **refusé** : `HTTP 502` « server is currently at capacity » ; le 13 décembre, `overpass-api.de` répondait un bannissement permanent et quatre miroirs étaient vides ou fermés |
| OSM — API 0.6 | `https://api.openstreetmap.org/api/0.6/relation/<id>/full.json` | aucune | ODbL 1.0 | géométrie entière d'un objet | minute | **testé** (200, géométrie complète d'une relation) |
| OSM — Nominatim | `https://nominatim.openstreetmap.org/search` | aucune | ODbL 1.0 | 1 objet en 414 o | continu | **testé** (200, CORS `*`) |
| Overture Maps — STAC | `https://stac.overturemaps.org/catalog.json` | aucune | ODbL 1.0 (base, divisions), CDLA-Permissive (places) | version `2026-11-18.0`, 10 979 o de catalogue | mensuel (deux versions gardées) | **testé** (200, CORS `*`) |
| Overture Maps — Parquet (S3/Azure) | `https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-11-18.0/theme=divisions/type=division_area/part-…parquet` | aucune | ODbL 1.0 | `division_area` partie 00000 : 782 295 969 o | mensuel | **testé** via l'URL du STAC ; **refusé comme couche** : Parquet zstd, aucun lecteur dans le bundle |
| Source Cooperative — geoBoundaries CGAZ | `https://data.source.coop/portolan-mirrors/geoboundaries-catalog/adm0/cgaz_adm0.parquet` | aucune | CC BY 4.0 | 104 201 824 o, 218 pays | par version CGAZ | **testé** (200, CORS `*`) ; **refusé comme couche** : Parquet |
| geoBoundaries — API | `https://www.geoboundaries.org/api/current/gbOpen/<ISO3>/<ADM>/` | aucune | CC BY 4.0 | FRA ADM1 : 2 091 o ; AUS ADM0 : 2 256 o | par version | **testé** (200, CORS `*`). Métadonnées seulement : le tracé est un fichier séparé. |
| GADM 4.1 | `https://geodata.ucdavis.edu/gadm/gadm4.1/json/gadm41_FRA_1.json.zip` | aucune | **non commercial**, rediffusion interdite | 127 583 o pour le niveau 1 France | v4.1 | **testé** (200) ; **refusé** : la licence interdit l'usage produit |
| Natural Earth 1:10m | `https://naciscdn.org/naturalearth/10m/physical/ne_10m_rivers_lake_centerlines.zip` | aucune | domaine public | 2 079 507 o | 1:10m, édition stable | **testé** (200, ZIP). Le même fichier en `.geojson` direct rend `403 AccessDenied`. |
| Eurostat GISCO — NUTS 2024 | `https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_<n>.geojson` | aucune | © UE, réutilisation libre | niveaux 0 à 3 : 39 / 115 / 299 / 1 345 objets, 2 960 803 o | millésime 2024 | **testé et branché** |
| Eurostat GISCO — archive complète | `https://gisco-services.ec.europa.eu/distribution/v2/nuts/download/ref-nuts-2024-20m.geojson.zip` | aucune | © UE | 6 590 760 o (ZIP, projection 3035) | millésime 2024 | **testé** (200). Non branché : le ZIP est en EPSG:3035, la carte lit du 4326. |

### 2.4 Statistiques et entrepôts interrogeables

| Base | Connexion | Identifiants | Licence | Couverture / volume | Fraîcheur | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Banque mondiale — WDI | `https://api.worldbank.org/v2/country/all/indicator/SP.POP.TOTL` | aucune | CC BY 4.0 | 17 556 valeurs, 3 528 198 o ; `lastupdated` 2026-11-11 | annuel | **testé et branché** |
| Banque mondiale — pays | `https://api.worldbank.org/v2/country?format=json` | aucune | CC BY 4.0 | 296 pays, latitude et longitude publiées ; 211 points utilisables | annuel | **testé** (200, CORS `*`) |
| Eurostat — JSON-stat | `https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_pjan` | aucune | © UE, réutilisation libre | `geo=FR&time=2023` : 9 285 o | mensuel | **testé** (200, CORS `*`). Série sans géométrie : elle demande une jointure NUTS, non branchée. |
| UNHCR — population | `https://api.unhcr.org/population/v1/population/` | aucune | CC BY 4.0 | 2 objets en 584 o, 38 pages | annuel | **testé** (200, CORS `*`) ; pas de coordonnées publiées |
| FAO FAOSTAT | `https://fenixservices.fao.org/faostat/api/v1/en/data/QCL` | aucune | CC BY 4.0 | — | — | **refusé** : délai dépassé à 12 s |
| USGS — séismes | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson` | aucune | domaine public | 234 objets en 166 966 o | temps réel | **testé** (200, CORS `*`). Déjà servi. |
| HDX (CKAN) | `https://data.humdata.org/api/3/action/package_search` | aucune | selon jeu | 73 568 o | continu | **testé** (200, CORS `*`) |
| GeoNames | `https://secure.geonames.org/searchJSON` | `username` obligatoire | CC BY 4.0 | — | — | **refusé** : `HTTP 401`, compte requis |
| Protomaps — PMTiles planétaire | `https://build.protomaps.com/20261210.pmtiles` | aucune | ODbL 1.0 (dérivé OSM) | 130,71 Gio, 1 024 o lus par requête `Range` | quotidien | **testé** (`206`, `Accept-Ranges: bytes`) ; **refusé comme couche** : PMTiles sans en-tête CORS et sans lecteur dans le bundle |
| Geofabrik — extrait Australie | `https://download.geofabrik.de/australia-oceania/australia-latest.osm.pbf` | aucune | ODbL 1.0 | — | quotidien | **refusé** : délai dépassé à 12 s (fichier de plusieurs Go) |
| USGS ScienceBase | `https://www.sciencebase.gov/catalog/items` | aucune | domaine public | — | — | **refusé** : `HTTP 404` sur le chemin essayé |

**Bilan : 34 bases testées, 4 branchées, 30 refusées avec leur cause.**

## 3. Requêtes essayées, mot pour mot

```sql
-- Utah Open SGID (PostgreSQL/PostGIS), client minimal
SELECT PostGIS_Version();                     -- 3.6 USE_GEOS=1 USE_PROJ=1 USE_STATS=1
SELECT table_schema, count(*) FROM information_schema.tables
 WHERE table_schema NOT IN ('pg_catalog','information_schema')
 GROUP BY 1 ORDER BY 2 DESC LIMIT 12;          -- cadastre 75, environment 30, …
```

```sql
-- CARTO (PostGIS), une page de 4 000 lignes, reprise au dernier identifiant
SELECT cartodb_id, ST_AsGeoJSON(the_geom, 5) AS g, rwdb_rr_id, mult_track,
       electric, featurecla, continent, part
  FROM ne_10m_railroads_public
 WHERE cartodb_id > 4000 ORDER BY cartodb_id ASC LIMIT 4000;
-- 25 413 lignes au total, 1 396 480 sommets, 29 931 154 octets
```

```sparql
# Wikidata : une requête sans LIMIT, tous les objets qui publient un point
SELECT ?item ?itemLabel ?coord ?pays ?paysLabel WHERE {
  ?item wdt:P31 wd:Q159719; wdt:P625 ?coord.
  OPTIONAL { ?item wdt:P17 ?pays. }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". }
}
# 1 088 lignes, 1 060 objets distincts
```

```text
# Banque mondiale, toutes les pages
GET /v2/country/all/indicator/SP.POP.TOTL?format=json&per_page=20000&page=1
→ total 17 556, pages 1, lastupdated 2026-11-11

# Eurostat GISCO, quatre niveaux
GET /distribution/v2/nuts/geojson/NUTS_RG_20M_2024_4326_LEVL_{0,1,2,3}.geojson
→ 39 + 115 + 299 + 1 345 = 1 798 régions, 52 495 sommets

# IGN BD TOPO, une page
GET https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature
    &TYPENAMES=BDTOPO_V3:cours_d_eau&COUNT=1&SRSNAME=CRS:84&OUTPUTFORMAT=application/json
→ 200, geometry.type = MultiLineString
```

## 4. Ce qui est refusé, et pourquoi (résumé)

- **Postgres hors navigateur** : Utah Open SGID répond en SQL, mais le site
  publié est statique ; aucune couche ne peut ouvrir un socket 5432. Le test
  reste la preuve que la base est ouverte.
- **Volumes qui ne tiennent pas dans un écran** : cours d'eau BD TOPO (1,35 Go),
  routes BD TOPO (9,58 Go), Overture Parquet (782 Mo par partie), PMTiles
  planétaire (130,71 Gio). Rien n'est coupé pour tenir : ces bases restent hors
  des couches.
- **Services en panne ou fermés** : data.gov.au (délai), Geoscience Australia
  (400), ABS (DNS), BoM (403), EEA (503), FAO (délai), Geofabrik (délai).
- **Clés et comptes** : Supabase, CARTO v3, GeoNames, Copernicus (jeton par
  collection).
- **Licence** : GADM interdit la rediffusion et l'usage commercial.
- **Overpass** : capacité dépassée ce jour (502) ; le refus permanent du 13
  décembre reste écrit dans `SOURCES-LINEAIRES-OSM.md`.

## 5. Règle tenue

Un fichier par couche logique : `public/atlas/open-bases.js` porte les quatre
lecteurs, chacun avec sa base, sa licence et son compte. `public/data/layers`
n'est pas touché, `services/pipeline` non plus. Les gestes, le relief, le fondu
DVF et les parcelles gardent leur code : la seule écriture dans le panneau est
une ligne de plus dans la liste, avec la même case et le même dessin.

Le dessin ne plafonne pas : `live-layers.js` projette chaque objet chargé, et
une géométrie linéaire passe par `parts`, donc par une polyligne complète, tous
sommets compris. Un point n'apparaît que lorsque la base ne publie qu'un point.
