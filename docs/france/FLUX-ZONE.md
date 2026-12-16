# Flux par zone — BAN, cadastre, DVF, Géorisques et découverte générique

> Étape 11 (entreprises, population, permis, géocodage/itinéraire/matrice) : voir [FLUX-ZONE-B2B.md](FLUX-ZONE-B2B.md).

Mesure du 16 décembre 2026. Les quatre grosses couches françaises ne sont plus
interrogées par téléchargement global : chaque demande porte la seule `bbox`
visible, les réponses sont filtrées et dessinées en entier, et les replis
locaux existants restent en place sans être modifiés.

## Routes

- `GET /api/atlas/zone-flux?layer=ban|cadastre|dvf|georisques&bbox=w,s,e,n&zoom=…`
  — flux par zone, cache HTTP `public, max-age=60`, en-tête
  `X-Zone-Flux-Cache: hit|miss`.
- `GET /api/atlas/zone-sources?country=fr&bbox=w,s,e,n&q=WFS&limit=30&maxProbes=8`
  — découverte générique des sources interrogeables pour un pays et une bbox.
- Les deux routes sont branchées dans `scripts/site-worker.mjs` et autorisées
  dans `scripts/atlas-http.mjs` pour le dev/preview.

## Ce qui est interrogé par zone

| Couche | Source par zone | Découverte dynamique | Repli local conservé |
| --- | --- | --- | --- |
| BAN adresses (`fr-ban-adresses`) | WFS `data.geopf.fr/wfs/ows`, `GetFeature` bbox lon/lat, GeoJSON, pagination `numberMatched` | `FeatureType` choisi par titre « Base Adresse Nationale » et édition dans `GetCapabilities` | `fr-ban-adresses.json` + 5 morceaux |
| Cadastre parcelles (`fr-cadastre-parcels`) | API Etalab par commune : `/communes/{code}/geojson/parcelles`, parcelles filtrées sur la bbox, anneaux complets | Base API lue dans l’annuaire `www.data.gouv.fr/api/1/dataservices/?q=cadastre` ; communes par WFS Admin Express (titre, jamais de `typeName`) ; arrondissements Paris/Lyon/Marseille par `geo.api.gouv.fr` avec filtre d’intersection polygone/bbox | `fr-cadastre-parcels.json` |
| DVF ventes (`fr-dvf-sales`) | Fichiers CSV ciblés `latest/csv/{millésime}/communes/{dept}/{insee}.csv`, millésimes lus dans l’index HTML, communes par Admin Express ; lignes sans coordonnées comptées dans `unplaced` | Aucun millésime ni code commune écrit en dur ; arrondissements découverts si la commune publiée renvoie 404 | `fr-dvf-sales.json` |
| Géorisques dangers (`fr-georisques-risks`) | WFS `www.georisques.gouv.fr/services`, `GetFeature` bbox **lat,lon**, `SRSNAME=urn:ogc:def:crs:EPSG::4326`, `OUTPUTFORMAT=application/json; subtype=geojson; charset=utf-8`, pagination `STARTINDEX` (500 par page) | 9 familles trouvées par titres dans `GetCapabilities` (177 FeatureType) : sismique, cavités, mouvements de terrain, nucléaire, établissements pollueurs, canalisations gaz/hydrocarbures/produits chimiques, TRI ; les FeatureType TRI hors bbox sont écartés par leur bbox déclarée | `fr-georisques-risks.json` |

Aucun `typeName`, aucun code commune et aucune URL de couche ne sont écrits en
dur dans `src/layers/franceIgn/zoneFlux.js` ni dans `zoneDiscovery.js`. Seuls
les points d’entrée de service et des règles de titres sont connus.

## Mesures réelles (cache vidé)

`objets` = objets localisés dans la zone ; `pages` = pages WFS ou fichiers
ciblés lus ; `octets` = octets des appels de données de la zone ; `latence` =
somme des appels de données (GetCapabilities, annuaire et Admin Express sont
mis en cache 10 minutes). Un second appel identique touche le cache court TTL
5 min en 0 ms.

| Couche | Zone `bbox` (lon/lat) | Objets | Pages | Octets | Latence | Cache (même zone) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| BAN | `-0.58,44.83,-0.576,44.834` | 474 / 474 annoncés | 1 | 316 951 | 251 ms | 0 ms |
| Cadastre (nbval) | `2.345,48.855,2.355,48.86` | 457 (3 254 lues, 2 arrondissements) | 2 | 2 015 289 | 4 885 ms | 0 ms |
| Cadastre (mono-page) | `2.336,48.859,2.34,48.861` | 10 (1 482 lues, 1 arrondissement) | 1 | 970 135 | 1 083 ms | 0 ms |
| DVF | `2.336,48.858,2.342,48.862` | 139 ventes (50 lignes sans coordonnée comptées) | 10 fichiers = 5 millésimes × 2 communes | 3 114 244 | 9 753 ms | 0 ms |
| Géorisques | `2.3,48.84,2.36,48.87` | 41 objets (9 familles) | 9 = 1 par famille | 604 513 | 6 508 ms | 0 ms |

Ordre de grandeur évité : 91 Mo pour le repli BAN, 29 Go de morceaux cadastraux
(94,8 M parcelles), 21,6 M ventes DVF, 255 Mo / 116 206 polygones Géorisques.
La DVF lit un fichier par millésime et par commune ciblée (aucun fichier
départemental ou global) ; 5 requêtes 404 sur `75056` (Paris publiée) sont
remontées dans `missingYears`, puis les arrondissements sont utilisés.

## Découverte générique par pays et bbox

`discoverZoneSources()` interroge l’annuaire européen
`https://data.europa.eu/api/hub/search/search` avec `filters=dataset` et
`facets={"country":["fr"]}` (le pays peut être un code ou un nom résolu dans
l’annuaire). Les distributions HTTPS sont sondées : d’abord WFS
(`GetCapabilities`, couches filtrées sur leur bbox), puis OGC API Features
(landing + `/collections`, collections filtrées sur `extent.spatial.bbox`).
Seules les sources ayant au moins une couche intersectant la bbox sont
retenues, avec `protocol`, `endpoint`, `layers[]` (`id`, `title`, `bbox`,
`intersectsBbox`, `queryable`) et `itemsUrl` pour OGC API. Aucune liste de pays
n’est écrite dans le code.

Mesure réelle : `country=fr`, bbox métropole `[-5,41,10,52]`, `queries=['WFS']`,
`limit=30`, `maxProbes=8` → 6 137 ms, 61 223 résultats d’annuaire dont 30
examinés (plafond chiffré), 17 candidats dont 8 sondés (plafond chiffré),
2 sources WFS interrogeables (`datacarto.geopal.org`, 1 couche chacune), 6
sondes échouées chiffrées ; second appel en cache 0 ms.

## Limites explicites et blocages chiffrés

- Flux par zone : 20 000 objets, 20 pages, 32 Mo, 32 communes par défaut ;
  cache court TTL 5 min, 24 entrées LRU. Tout dépassement lève une
  `ZoneFluxError` avec `reason`, `request`, `responseStatus`, `response`,
  `objectsRead`, `matched`, `pages`, `bytes`, `latencyMs`, `limit`, `layer`,
  `provider`, `typeName` (quand connu). Jamais de coupe silencieuse.
- DVF : une année ou une commune absente (404) est listée dans `missingYears`
  / `missing` ; une ligne sans coordonnée valide est comptée dans `unplaced`,
  jamais posée à `(0,0)`. Les lignes hors bbox sont simplement hors zone.
- Découverte : plafonds `maxDirectoryResults`, `maxProbes`, `timeoutMs`,
  `maxProbeBytes` ; chaque résultat non examiné, sonde échouée ou sonde
  retirée par plafond figure dans `blocked[]` avec ses chiffres ; `complete`
  passe à `false` dès qu’un plafond d’annuaire/sonde est atteint.
- Repli : en cas d’échec du flux, la route lit le fichier local existant
  (manifeste + morceaux éventuels), filtre sur la bbox et renvoie
  `fallback:true`, `fallbackLayer` et `blocked` chiffré ; si le repli n’a rien
  dans la zone, la réponse reste 200 avec 0 objet de repli et le blocage.

## Branchement et vérification

- Cœur : `src/layers/franceIgn/zoneFlux.js`,
  `src/layers/franceIgn/zoneDiscovery.js`.
- Serveur : `scripts/atlas-zone-flux.mjs` ; `scripts/site-worker.mjs`,
  `scripts/atlas-http.mjs`.
- Front : `public/atlas/zone-flux.js`, `public/atlas/live-layers.js`,
  `index.html`. Au-delà du zoom de détail (BAN/DVF 250, cadastre 180,
  Géorisques 120), la couche charge le flux live ; en dessous, la heatmap par
  zones existante reste utilisée ; le rendu gère les points et les polygones
  mêlés de Géorisques.
- Tests : `tests/atlas-etape10-zone-flux.test.mjs` — zéro `typeName`/URL de
  couche en dur, BAN une page + cache TTL, cadastre annuaire + une page,
  DVF fichiers ciblés + sans-coordonnée, Géorisques 9 familles par titre +
  pagination 2 pages + bbox lat/lon, route + repli local chiffré, découverte
  WFS/OGC API avec plafonds, front, puis **nbval 100/100 sur chacune des
  4 couches** (400 tirages) et preuve d’une seule page utile par couche
  (une page WFS BAN, une page de parcelles cadastre mono-arrondissement, un
  fichier ciblé par millésime/commune DVF, une page par famille Géorisques).
  Test de découverte réelle par pays : au moins une source WFS interrogeable.
