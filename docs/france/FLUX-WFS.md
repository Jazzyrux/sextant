# Flux WFS par zone — routes, cours d'eau, lacs et limites France

Mesure du 16 décembre 2026. Le WFS reste la source : aucun jeu entier n'est
téléchargé, versionné ni publié. Chaque demande porte la seule zone visible
(`bbox` + `zoom`), page par page, et le front dessine les tracés complets reçus.

## Découverte dynamique (GetCapabilities)

Endpoint public : `https://data.geopf.fr/wfs/ows` (relayé aussi par
`https://data.geopf.fr/wfs`). `GetCapabilities` fait 5 537 478 octets, 885
`FeatureType`, en 2 053 ms environ. Le module ne contient aucun `typeName` : il
choisit le `FeatureType` par titre et édition, lit le CRS, le format JSON,
`CountDefault` (5 000) et le total par `resultType=hits`.

| Couche | `typeName` découvert | Titre | CRS | Total annoncé |
| --- | --- | --- | --- | ---: |
| Cours d'eau | `BDTOPO_V3:cours_d_eau` | BD TOPO® : Cours d'eau | `urn:ogc:def:crs:EPSG::4326` | 155 748 |
| Lacs | `BDTOPO_V3:surface_hydrographique` | BD TOPO® : Surfaces hydrographiques | `urn:ogc:def:crs:EPSG::4326` | 992 259 |
| Routes | `BDTOPO_V3:troncon_de_route` | BD TOPO® : Tronçons de route | `urn:ogc:def:crs:EPSG::4326` | 20 569 083 |
| Limites | `LIMITES_ADMINISTRATIVES_EXPRESS.LATEST:departement` | Limites administratives mises à jour en continu — département | `urn:ogc:def:crs:EPSG::4326` | 101 |

Aucune couche linéaire administrative actuelle distincte n'est proposée par le
WFS IGN : `BDCARTO_ETAT-MAJOR...a_1_limite_administrative` est un relevé du
19e siècle, écarté. La couche départementale Admin Express courante (MultiPolygon,
édition 2026-12-15) est donc choisie par titre, et ses anneaux sont convertis en
lignes complètes (`asLines: true`), jamais en points. Pour un autre pays ou un
autre service WFS autorisé, `layerId` + `title` (ou `title` seul) déclenche la
même découverte ; aucun `typeName` n'est deviné.

## Mesures par zone

Requêtes réelles du 16 décembre 2026, cache vidé avant chaque première mesure.
`octets` = octets GetFeature reçus pour la seule zone ; la latence est celle des
appels GetFeature (la découverte GetCapabilities/DescribeFeatureType/hits est
mise en cache 10 minutes).

| Couche | Zone `bbox` (lon/lat) | Objets = annoncés | Pages | Octets zone | Latence | Cache (même zone) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Cours d'eau | `2.25,48.82,2.40,48.90` | 16 / 16 | 1 | 925 382 | 352 ms | 0 ms |
| Lacs | `2.25,48.82,2.40,48.90` | 134 / 134 | 1 | 299 383 | 231 ms | 0 ms |
| Routes | `2.30,48.85,2.305,48.853` | 38 / 38 | 1 | 25 804 | 247 ms | 0 ms |
| Limites | `1.5,48.5,3.5,49.2` | 14 / 14 | 1 | 4 164 852 | 746 ms | 0 ms |

Pour comparaison, la route HTTP réelle `GET
/api/atlas/wfs-zone?layer=waterways&bbox=2.30,48.85,2.31,48.855&zoom=500`
répond 200, `Cache-Control: public, max-age=60`, 2 objets (« la Seine »),
1 page, 686 763 octets, 266 ms. Une requête de zone ne lit qu'une page utile
quand la zone tient sous `CountDefault=5000` ; le jeu entier (20,5 M routes,
155 k cours d'eau, 992 k surfaces, 101 départements) n'est jamais parcouru.

## Garde-fous

- **Pagination complète** : `numberMatched` et `numberHits` guident
  `startIndex`/`count` ; une page vide avant le total annoncé ou un compte
  différent lève `WfsFluxError`. Aucune troncature silencieuse.
- **Plafonds explicites** : 100 000 objets, 100 pages, 64 Mo par zone. Les
  dépasser lève un blocage chiffré (`objectsRead`, `matched`, `request`,
  `responseStatus`, `response`, `bytes`, `latencyMs`, `pages`, `limit`), jamais
  une couche coupée. Une erreur réseau ou HTTP est remontée de la même façon.
- **Cache court par zone** : mémoire, TTL 5 minutes, 24 entrées au plus
  (LRU), clé `couche|endpoint|bbox arrondie 4 décimales|zoom`. Jamais le jeu
  entier. La réponse HTTP porte aussi `max-age=60`.
- **Repli local** : si le WFS échoue, `waterways` retombe sur
  `public/data/layers/rivers.json` et `lakes` sur `public/data/layers/lakes.json`,
  filtrés à la bbox sans couper les lignes, avec le blocage chiffré dans
  `blocked`. `roads` et `limites` n'ont pas d'équivalent local : réponse 503
  chiffrée (`fallbackLayer: null`). Les fichiers locaux existants ne sont pas
  modifiés.
- **Jamais de gros jeux publiés** : `france-waterways`, `france-lakes` et
  `france-roads` restent absents de `public/data/layers/` et ne sont ni
  versionnés ni publiés (1,43 Go / 1,01 Go / 6,78 Go évités).

## Branchement

- Cœur : `src/layers/franceIgn/wfsFlux.js` (découverte, pagination, cache,
  conversion GeoJSON → tracés complets, blocages chiffrés).
- Serveur : `scripts/atlas-wfs-zone.mjs` → `GET /api/atlas/wfs-zone`,
  branché dans `scripts/site-worker.mjs` (hôte `data.geopf.fr`) et autorisé
  dans `scripts/atlas-http.mjs` (dev/preview).
- Front canvas ATLAS : `public/atlas/wfs-flux.js` + `public/atlas/live-layers.js`
  + `index.html` ; l'app Cesium passe par `src/layers/worldFeeds/lines.js`
  (option `flux`) et ses manifestes (`geometryManifest.js`, `constructCatalog.js`,
  `layerNames.js`, `voice/layerManifest.js`).
- Tests : `tests/atlas-etape9-flux-wfs.test.mjs` — découverte dynamique et
  zéro `typeName` en dur, pagination complète, plafond chiffré, cache court,
  route + repli local, preuve d'une seule page utile, et **nbval 100/100 sur
  les objets français des 4 couches** (400 tirages vérifiés : lignes/anneaux
  complets, jamais un point, `vertices` = somme des sommets, coordonnées en
  France, objets intersectant la zone).

## Étape 18 — quatre niveaux administratifs linéaires, toujours sans typeName en dur

Le WFS Géoplateforme porte désormais quatre niveaux Admin Express découverts
par titre : département (`limites`, déjà présent), région (`limitesRegions`),
EPCI (`limitesEpci`) et commune (`limitesCommunes`). Chaque niveau est converti
en lignes complètes (`asLines: true`), avec les alias `limites-*` et
`limitesDepartements` dans `WFS_LAYER_ALIASES` / `resolveWfsFluxLayer`.

Mesures live du 17 décembre 2026 (bbox France, cache vidé) :

| Couche | Zone `bbox` (lon/lat) | Objets = annoncés | Pages | Octets zone | Latence |
| --- | --- | ---: | ---: | ---: | ---: |
| `limitesRegions` | `1.5,42.0,7.0,49.2` | 10 / 10 | 1 | 37 974 907 | 4 146 ms |
| `limites` (départements) | `1.5,48.5,3.5,49.2` | 14 / 14 | 1 | 4 164 852 | 653 ms |
| `limitesEpci` | `2.25,48.82,2.40,48.90` | 8 / 8 | 1 | 391 244 | 187 ms |
| `limitesCommunes` | `2.30,48.85,2.31,48.86` | 1 / 1 | 1 | 37 810 | 117 ms |

La suite `tests/atlas-etape9-flux-wfs.test.mjs` tire **100 nbval par couche
sur les 7 couches** (700 tirages) : lignes/anneaux complets, jamais un point,
coordonnées en France. Le catalogue front expose les 4 couches administratives
(`lignes-france-limites`, `-regions`, `-epci`, `-communes`) ; aucune ligne
n'est réduite à ses centroïdes.

## Étape 21 — streaming WFS borné sur Workers, limites chiffrées

La réponse WFS des couches administratives linéaires (`asLines`) passe par
`queryZoneStream` (`src/layers/franceIgn/wfsFlux.js`) et la route
`GET /api/atlas/wfs-zone` (`scripts/atlas-wfs-zone.mjs`) :

- **Découverte allégée** : `GetCapabilities` + `DescribeFeatureType` seulement
  (pas de `resultType=hits` ; `numberMatched` vient de la première page
  GetFeature), pour rester sous le budget observé de 20 sous-requêtes par
  invocation Worker.
- **Avant toute réponse** : première page `count=1` (sans `JSON.parse` de la
  géométrie), extraction de `numberMatched`, contrôle du plafond d’objets
  (`maxObjects`) et estimation d’octets (`octets première page × numberMatched`).
  Un dépassement lève un **503 JSON chiffré** (`blocked.reason`,
  `matched`, `objectsRead`, `limit`, `response`), jamais un 502.
- **Flux paginé** : pages suivantes adaptatives (cible 8 Mio, moyenne glissante
  `(moyenne dernière page + moyenne cumulée) / 2`, plafond 18 pages), réponse
  `X-WFS-Stream: 1` streamée feature par feature en JSON complet, chaque
  feature convertie et libérée avant la suivante (`reuse: true`), sans jamais
  parser toute la collection. Le JSON final porte `ok:true`, `streamed:true`,
  `complete:true`, `objects`, `matched`, `objectsRead`, `placed`, `unplaced`,
  `pages`, `bytes`, `latencyMs`. Une erreur en cours de flux ferme proprement
  le JSON avec `ok:false`, `complete:false` et un `blocked` chiffré (jamais de
  troncature muette).
- **Plafonds techniques explicites** : `WFS_STREAM_MAX_BYTES = 160 Mio` et
  `WFS_STREAM_MAX_OBJECTS = 250` features streamées par réponse (budget
  temps/CPU du Worker). La limite technique est documentée et remontée avant
  le flux, avec compteurs mesurés.

### Vérification live sur l’emprise France entière (`bbox=1.5,42.0,7.0,49.2`)

Mesures du 17 décembre 2026 sur le Worker publié, cache vidé, réponse lue en
entier et parsée en JSON :

| Niveau (`layer`) | Statut | Objets | Pages | Octets amont | Réponse | Latence | Constat |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Régions (`limitesRegions`) | 200 | 10 / 10 | 7 | 37 982 057 | 37 976 440 o | 7 541 ms | `complete:true`, `geometryKind:line`, 10 features |
| Départements (`limites`) | 200 | 65 / 65 | 6 | 44 567 839 | 44 574 030 o | 7 441 ms | `complete:true`, `geometryKind:line`, 65 features |
| EPCI (`limitesEpci`) | 503 | 1 lu / 694 annoncés | — | 155 467 o (préflight) | 849 o | 1 432 ms | `Plafond technique d’objets WFS atteint`, `limit.maxObjects=250`, `matched=694`, `objectsRead=1` |
| Communes (`limitesCommunes`) | 503 | 1 lu / 17 464 annoncés | — | 24 210 o (préflight) | 973 o | 6 427 ms | `Plafond technique d’octets WFS atteint`, `limit.maxBytes=167772160`, `estimatedBytes=422803440`, `matched=17464` |

Contrôle complémentaire EPCI sur petite emprise (`2.25,48.82,2.40,48.90`) :
**200**, 8 / 8 objets, 2 pages, 392 812 o amont, 394 967 o de réponse,
3 159 ms, `complete:true`.

L’échec initial (`limites-regions` France entière, 37,97 Mo, 502/terminated) est
corrigé : le flux complet répond 200 avec le JSON valide et les 10 régions. Pour
l’EPCI France entière (694 objets, ~100 Mo), le Worker coupe un flux trop long
(~70 Mo / ~13 s mesurés) : plutôt qu’une troncature silencieuse, la route
refuse **avant** le flux avec un 503 chiffré (`maxObjects=250`, `matched=694`).
Les communes France entière (17 464 objets, ~423 Mo estimés) sont refusées de
la même façon par le plafond d’octets (`estimatedBytes=422803440`). Aucun 502,
aucune donnée partielle servie comme complète.
