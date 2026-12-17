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
- **Plafonds explicites** : 100 000 objets, 100 pages, 64 Mo par zone pour le flux simple (`queryZone`) ; le flux streamé des couches administratives linéaires est plafonné à 18 pages par défaut (100 000 objets, sans plafond d'octets, cible de page 512 Mio). Les dépasser lève un blocage chiffré (`objectsRead`, `matched`, `request`, `responseStatus`, `response`, `bytes`, `latencyMs`, `pages`, `limit`), jamais une couche coupée. Une erreur réseau ou HTTP est remontée de la même façon. **La couche `roads` n'utilise plus ces chemins** : elle passe par le relais brut multi-pages sans plafond d'objets, de pages ni d'octets (voir étape 30).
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
- **Flux paginé** : pages suivantes adaptatives (cible 20 Mio, moyenne glissante
  `(moyenne dernière page + moyenne cumulée) / 2`), avec un budget minimal
  `ceil(remaining / (maxPages - pages))` pour tenir en 18 pages. La première
  page streamée est plafonnée à 64 objets (la première feature seule ne permet
  pas d'estimer la taille moyenne) ; les suivantes visent la cible 20 Mio.
  Réponse `X-WFS-Stream: 1` streamée feature par feature en JSON complet ; les
  géométries `Polygon` sont recopiées et mesurées directement depuis le JSON
  brut (sans `JSON.parse` de la collection de coordonnées) pour limiter la
  mémoire, les autres types passent par `featureToRecord`. Le JSON final porte
  `ok:true`, `streamed:true`, `complete:true`, `objects`, `matched`,
  `objectsRead`, `placed`, `unplaced`, `pages`, `bytes`, `latencyMs`. Une
  erreur en cours de flux ferme proprement le JSON avec `ok:false`,
  `complete:false` et un `blocked` chiffré (jamais de troncature muette).
- **Plafonds techniques retirés (étape 23)** : `WFS_STREAM_MAX_OBJECTS =
  FLUX_MAX_OBJECTS` (50 000 objets) et `WFS_STREAM_MAX_BYTES = Infinity`.
  EPCI (694 objets) et communes France entière (17 464 objets) ne sont plus
  refusés avant le flux ; seul le plafond de pages (18) ou d’objets (50 000)
  produit un 503 chiffré avant/après nivellement, avec compteurs mesurés.
  Le Worker redémarre chaque page via `fetch` ; les réponses amont sont lues
  en flux puis libérées (`releaseLock`).

### Étape 28 — cause réelle (CPU Worker), relais brut paginé et normalisation client

Mesures du 17 décembre 2026 :

- **Ce n’est pas la mémoire, c’est le CPU du Worker** : une boucle pure
  (`/__loop`, 200 M itérations) passe en ~1,15 s et 400 M échoue en 502 à
  ~2,44 s ; une boucle de streaming (`/__streamloop`) est coupée vers 2,3–3 s
  même avec `setTimeout(0)` ; un relais brut sans transformation
  (`/__relay?count=694`, 100 317 442 o) passe en 11,8 s. Le runtime Worker
  coupe donc toute transformation JS feature par feature au-delà de ~2–3 s CPU.
  Les routes de diagnostic temporaires ont été supprimées de
  `scripts/site-worker.mjs`.
- **Plafond amont Géoplateforme** : `count=6000` et `maxFeatures=6000`
  renvoient `numberReturned=5000`, `numberMatched=17464` ; la pagination par
  pages de 5 000 est obligatoire (4 pages pour les 17 464 communes).
- **Fallback Worker** : pour `limitesEpci` et `limitesCommunes`, la route
  `/api/atlas/wfs-zone` utilise le relais brut GeoJSON :
  - `queryZoneDirect` (régions 10, départements 65, EPCI 694 : une seule page
    chacun) relaie le corps amont sans copie JS, en-tête `X-WFS-Mode: raw-direct`.
  - `queryZoneRaw` (communes, pages de 5 000) compte via `resultType=hits`,
    reprend les suffixes `],"totalFeatures"` / `],"numberMatched"` /
    `],"numberReturned"`, tamponne la sortie par blocs de 512 Kio et expose
    `rawRelay:true`, en-tête `X-WFS-Mode: raw-relay`.
  - Le client `public/atlas/wfs-flux.js` normalise les features brutes
    (`geometry.coordinates`) en records `parts/vertices/bounds/title`.
- **Node et tests** : `queryZoneStream` reste le chemin transformé complet
  (régions, départements et tous les tests Node) avec scanner numérique
  optimisé, `ringSlices` zéro-copie, `coordsEnd` natif et
  `WFS_STREAM_TARGET_PAGE_BYTES = 512 Mio` (EPCI : préflight + 64 + 629).

### Vérification au 17 décembre 2026 (`bbox=1.5,42.0,7.0,49.2`, cache désactivé)

| Niveau (`layer`) | Mode | Objets | Pages | Octets | Durée | Constat |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Régions (`limitesRegions`) | live Worker relais direct | 10 / 10 | 1 | 37 979 970 | 8,2 s (relevé transformé antérieur) | Node transformé `ok:true`, `complete:true` ; Géoplateforme throttlée en fin de séance (0 octet en 35 s) pour le relais direct final |
| Départements (`limites`) | live Worker relais direct | 65 / 65 | 1 | 44 564 294 | 6,9 s (relevé transformé antérieur) | Node transformé `ok:true`, `complete:true` ; relais direct interrompu par curl à 35 s (22 078 759 o) sous throttling Géoplateforme |
| EPCI (`limitesEpci`) | live Worker relais direct sans copie | 694 / 694 | 1 | 100 459 130 (Node) ; relais équivalent 100 317 442 | 11,8 s (relais équivalent) | Node transformé : 694/694, `complete:true` ; le relais direct renvoie le GeoJSON brut de Géoplateforme (vérifié partiel à 40 s sous latence Géoplateforme) |
| Communes (`limitesCommunes`) | live Worker relais brut paginé | 17 464 / 17 464 | 4 | 337 563 570 | — | Node transformé : 17 464/17 464, JSON valide ; la limite CPU Worker ~2–3 s reste le seul point ouvert pour le relais JS en live |

Le plafond applicatif d’objets est retiré (`WFS_STREAM_MAX_OBJECTS =
FLUX_MAX_OBJECTS`, 50 000 ; 3 couches `roads` Oise, Alpes-Maritimes et Landes
restent bloquées par ce plafond technique de 50 000, chiffrées : 5 000 lus,
145 923 à 180 005 annoncés). Ce plafond est levé à l’étape 30 ci-dessous.

## Étape 30 — routes par zone : relais brut sans plafond, nombre annoncé = nombre dessiné

### Cause de la coupure

Le chiffre de 50 000 du relevé provenait du plafond applicatif historique
`FLUX_MAX_OBJECTS` (50 000, porté à 100 000 dans le code actuel) appliqué avant
ou pendant le flux ; la route `roads` passait par `queryZone`/`queryZoneStream`,
qui refusent une zone dès que `numberMatched` dépasse `maxObjects`. Le WFS
Géoplateforme ne coupe pas la zone : `resultType=hits` annonce 180 005 (Oise),
175 602 (Alpes-Maritimes) et 145 923 (Landes) objets, et `count=6000` est
plafonné à 5 000 objets par page (pagination `startIndex` obligatoire). La
limite était donc un plafond applicatif caché, pas une limite de la source.

### Solution livrée

- **Route `roads` en relais brut** (`scripts/atlas-wfs-zone.mjs`) :
  `queryZoneRaw` (`src/layers/franceIgn/wfsFlux.js`)compte via
  `resultType=hits`, puis pagine par `count<=5000` **sans plafond d’objets, de
  pages ni d’octets** et relaie les features GeoJSON brutes page par page
  (`X-WFS-Mode: raw-relay`, `rawRelay:true`). Aucun `typeName` ni compteur
  n’est écrit en dur : la zone, le `FeatureType`, le CRS et le format restent
  lus dans `GetCapabilities`/`DescribeFeatureType` ; tout autre bbox ou autre
  service WFS autorisé suit le même chemin.
- **Débit maîtrisé** : jusqu’à 6 pages sont téléchargées en parallèle
  (`pageConcurrency`, 6 par défaut) puis émises dans l’ordre ; la mémoire par
  requête reste de l’ordre de 6 pages (~24 Mio pour les routes), le tampon de
  sortie est émis par blocs de 512 Kio. Le client `public/atlas/wfs-flux.js`
  normalisait déjà les features brutes (`geometry.coordinates` →
  `parts/vertices/bounds/title`).
- **Preuve du nombre** : dans `scripts/atlas-simulation.mjs`, pour tout
  `rawRelay:true`, le nombre de features réellement reçues est comparé à
  `matched` (source) ; tout écart produit un blocage nommé
  `Pagination WFS incomplète : nombre d’objets reçus différent du nombre
  annoncé` avec `features`, `matched`, `pages`, `bytes`, jamais une couche
  tronquée. `simulationPrimitives.pointDeFeature` lit désormais aussi les
  géométries GeoJSON brutes (`geometry.coordinates`) pour répartir les
  tronçons dans les mailles.

### Mesures live du 17 décembre 2026 (relais brut réel)

| Département (bbox chef-lieu ±0,35°) | `numberMatched` source | Features reçues | Pages | Octets | Durée Node | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Landes (`-0.98658,43.5431,-0.01522,44.2431`) | 145 923 | 145 923 | 30 | 124 261 010 | 36,1 s | JSON valide, `ok:true`, `complete:true`, `rawRelay:true` |
| Oise (`1.54941,49.0925,2.62599,49.7925`) | 180 005 | 180 005 | — | — | — | relevé 1 000 : cas `ATL-08682` `resultat`, `features=matched=180 005` |
| Alpes-Maritimes (`6.76866,43.3532,7.73694,44.0532`) | 175 602 | 175 602 | — | — | — | relevé 1 000 : cas `ATL-07426` `resultat`, `features=matched=175 602` |

Le plafond de 50 000 n’est plus opposé à `roads` : le nombre dessiné/compté
égale le `numberMatched` annoncé par la source ; en cas d’écart de pagination,
le blocage est nommé et chiffré.

## Étape 32 — départements entiers en live depuis le Worker : curseur de tranches

### Constat live avant correction (une requête par département, 17 décembre 2026)

En une seule invocation Worker, le relais brut s’arrête à 17 pages (85 000
objets) sur les trois départements : la réponse streame alors `ok:false`,
`complete:false` et `blocked.response` = `Too many subrequests by single Worker
invocation`. Cloudflare plafonne les sous-requêtes d’une invocation (50) ;
chaque page WFS (et chaque redirection Géoplateforme) en consomme : à 17 pages
lues, les 6 pages préchargées suivantes franchissent le quota.

| Département (bbox chef-lieu ±0,35°) | `numberMatched` | Features reçues / annoncées | Pages | Octets | Durée | HTTP / mode |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Landes (`-0.98658,43.5431,-0.01522,44.2431`) | 145 923 | 85 000 / 145 923 | 17 | 71 719 975 | 21,4 s (curl 23,3 s) | 200, `raw-relay`, `stream 1`, puis `ok:false` |
| Oise (`1.54941,49.0925,2.62599,49.7925`) | 180 005 | 85 000 / 180 005 | 17 | 66 142 631 | 16,9 s (curl 18,7 s) | 200, `raw-relay`, `stream 1`, puis `ok:false` |
| Alpes-Maritimes (`6.76866,43.3532,7.73694,44.0532`) | 175 602 | 85 000 / 175 602 | 17 | 79 458 497 | 49,4 s (curl 51,4 s) | 200, `raw-relay`, `stream 1`, puis `ok:false` |

### Solution livrée : curseur `startIndex` → `nextStartIndex` / `done`

- **Route** (`scripts/atlas-wfs-zone.mjs`) : `startIndex` optionnel (entier ≥ 0,
sinon 400). En mode curseur, `queryZoneRaw` (`src/layers/franceIgn/wfsFlux.js`)
lit au plus `WFS_RAW_SLICE_PAGES = 6` pages source par réponse (transport
borné pour rester loin des 50 sous-requêtes ; ce n’est pas un plafond de
données : le client enchaîne jusqu’à `done`). Chaque tranche renvoie
`chunked:true`, `startIndex`, `nextStartIndex` (ou `null`), `done`, `pageSize`,
`totalPages`, `matched`, `pages`, `bytes`, `latencyMs`, `objects` (objets de la
tranche) et ses `features` ; l’en-tête garde `X-WFS-Mode: raw-relay` et
`X-WFS-Stream: 1`. Sans `startIndex`, le comportement d’une seule requête
(ex. simulation Node) est inchangé. Un `startIndex` désaligné sur la page
source ou un échec en cours de tranche produit un blocage nommé et chiffré.
- **Curseur générique** : le mécanisme vit dans `queryZoneRaw` et s’applique à
tout relais brut servi par la route (`roads` partout, `limitesCommunes`/
`limitesEpci` en Worker), pour n’importe quelle zone et n’importe quelle
couche WFS volumineuse ; aucun compteur ni `typeName` en dur.
- **Front** (`public/atlas/wfs-flux.js`) : `read()` demande `startIndex=0`,
puis enchaîne `nextStartIndex` jusqu’à `done`, concatène toutes les features,
additionne `pages`, `bytes` et `latencyMs`, et vérifie
`features.length === matched` pour `rawRelay` ; un écart, un curseur non
progressif ou une tranche en échec lève un blocage nommé et chiffré
(`Pagination WFS incomplète…`).

### Mesures live après publication (`req-atlas-etape32-20261217-1`, même route, même Worker)

Chaque département est lu par le même enchaînement curseur que l’app
(`startIndex=0` puis `nextStartIndex` jusqu’à `done`), une passe par
département, sans rafale.

| Département | `numberMatched` | Features assemblées | Tranches | Pages | Octets | `latencyMs` cumulé | Durée murale | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Landes | 145 923 | 145 923 / 145 923 | 5 | 30 | 124 261 010 | 29 910 | 34,5 s | 200, `raw-relay`, `stream 1`, `complete:true` |
| Oise | 180 005 | 180 005 / 180 005 | 7 | 37 | 138 716 063 | 47 747 | 52,4 s | 200, `raw-relay`, `stream 1`, `complete:true` |
| Alpes-Maritimes | 175 602 | 175 602 / 175 602 | 6 | 36 | 157 834 985 | 66 165 | 70,2 s | 200, `raw-relay`, `stream 1`, `complete:true` |

Les octets Landes (124 261 010) et le nombre d’objets (145 923) sont identiques
au relevé Node de l’étape 30. Le plafond de sous-requêtes par invocation reste
une limite de la plateforme Worker, mais il n’arrête plus le téléchargement :
chaque tranche reste sous le quota et la carte dessine 100 % des routes.

## Étape 33 — la simulation serveur consomme le curseur WFS

### Ce qui a changé

- **Une seule logique de transport** : `scripts/atlas-simulation.mjs` utilise
  désormais `chargerWfsZoneComplet` pour toute couche WFS. Ce chargeur appelle
  `/api/atlas/wfs-zone` avec `startIndex=0`, puis enchaîne `nextStartIndex`
  jusqu’à `done` ; il concatène les `features` et additionne `pages`, `bytes`,
  `latencyMs` et `chunks`. Le chemin Node et le chemin Worker partagent ce même
  code ; la route garde son comportement d’appel unique quand `startIndex` est
  absent, et les couches non brutes (un seul appel) ne changent pas.
- **Contrôles nommés** : une tranche en erreur (statut HTTP ou `ok:false`) donne
  `Tranche WFS N en échec : …` avec les compteurs cumulés (`objectsRead`,
  `matched`, `pages`, `bytes`, `latencyMs`, `responseStatus`) ; un curseur non
  progressif, un `matched` incohérent entre tranches ou un total
  `features.length !== matched` donnent respectivement `Curseur WFS non
  progressif`, `Pagination WFS incohérente` et `Pagination WFS incomplète :
  nombre d’objets reçus différent du nombre annoncé` (`features=… · matched=…`).
- **Portée** : route directe sans `startIndex`, front `public/atlas/wfs-flux.js`,
  flux WFS `stream`/`direct` et autres couches non touchés.

### Preuve Node — cas Landes `ATL-02352` (17 décembre 2026)

- Requête `GET /api/atlas/simulation?cas=ATL-02352` en Node, sans forcer les
  options de tranche : **HTTP 200, `ok:true`, `statut: resultat`, score 52,8,
  0 blocage** ; source `wfs:roads` : `ok:true`, `objets:145 923`,
  `objetsLus:145 923`, `pages:30`, `bytes:124 261 010`, `fallback:false`.
- Comptage WFS `resultType=hits` indépendant sur la bbox Landes :
  `numberMatched=145 923`. Le total `features.length === matched` est donc
  vérifié par la simulation.
- Traces réseau : **5 requêtes `hits`** (5 tranches) et 30 pages `GetFeature`
  assemblées, durée murale 38,9 s ; mêmes 145 923 objets et 124 261 010 octets
  qu’au relevé Node de l’étape 30.

### Tests

- `tests/atlas-etape33-simulation-wfs-curseur.test.mjs` : 3/3 (assemblage de
  2 tranches / 5 features / 30 pages simulées, échec de la 2e tranche nommé
  avec compteurs cumulés, tranche manquante refusée par `features === matched`).
- `tests/atlas-etape32-wfs-curseur.test.mjs` : 3/3 (curseur route et front) ;
  `tests/atlas-etape30-france-restes.test.mjs` + `tests/atlas-simulations.test.mjs`
  verts (15/15 sur le lot ciblé).

## Étape 35 — simulation Worker : une tranche WFS par invocation

### Mode reprenable sans état serveur

- **Route** (`/api/atlas/simulation`) : un mode tranche est activé par `wfsOnly=1`
  (ou par la présence de `wfsStartIndex`). Paramètres : `cas` ou `type`, `bbox`
  (ou `zone`), `wfsLayer` (optionnel si le type n’a qu’une couche WFS brute),
  `wfsStartIndex` (entier ≥ 0, défaut 0). La réponse HTTP 200 porte
  `ok:true`, `wfsOnly:true`, `statut:'tranche'`, `wfsLayer`, `wfsLayers`,
  `startIndex`, `nextStartIndex`, `done`, `matched`, `objects`, `pages`,
  `bytes`, `latencyMs`, `chunked`, `complete` et les `features` de la seule
  tranche. Une tranche en échec renvoie 503 avec `statut:'bloque'`, `blocked`
  et un blocage numéroté `source_bloquee` `wfs-zone:<couche>` ; un index
  invalide, une couche inconnue ou une bbox absente renvoient 400 nommé.
- **Worker de production** : en runtime Worker (`WebSocketPair` ou
  `navigator.userAgent` Cloudflare), la simulation parente appelle chaque
  tranche par un sous-appel HTTP vers elle-même (`/api/atlas/simulation`
  `wfsOnly=1`). Chaque tranche s’exécute donc dans une invocation Worker
  séparée, avec son propre quota de 50 sous-requêtes ; le parent boucle
  `nextStartIndex` jusqu’à `done`, assemble les features et finalise le calcul
  avec le moteur partagé. Aucun état n’est conservé côté serveur, aucune couche
  ni zone n’est codée en dur, et aucun plafond de données n’est ajouté.
- **Node** : le chemin direct reste complet et inchangé ; `chargerWfsZoneComplet`
  enchaîne les tranches dans le même processus (mêmes compteurs, aucun appel
  HTTP à soi-même). La route sans `wfsOnly`/`wfsStartIndex` garde son
  comportement précédent.
- **Contrôles** : tranche en échec → `Tranche WFS N en échec : …` avec
  compteurs cumulés ; curseur non progressif → `Curseur WFS non progressif :
  nextStartIndex ne progresse pas` ; `matched` incohérent → `Pagination WFS
  incohérente` ; total incomplet → `Pagination WFS incomplète` (`features=… ·
  matched=…`).

### Test de coupure après N sous-requêtes

`tests/atlas-etape35-simulation-worker-tranches.test.mjs` simule 12 objets,
`pageSize=2`, `slicePages=2` et un quota de **6 sous-requêtes par invocation** :

- en un seul appel, la 2e tranche coupe (`Tranche WFS 2 en échec`) après le quota ;
- en chaînant 3 invocations `wfsOnly` (5 sous-requêtes chacune, sous le quota),
  l’assemblage donne 12/12 features, 6 pages, 3 tranches, `done:true` ;
- les compteurs `matched`, `objects`, `objectsRead`, `pages`, `bytes`, `chunks`,
  `done`, `nextStartIndex` et l’ordre des features sont **identiques au mode
  direct** sans quota.

### Preuve Node — Landes `ATL-02352` (17 décembre 2026)

- `GET /api/atlas/simulation?cas=ATL-02352` : **HTTP 200**, `ok:true`,
  `statut: resultat`, score **52,8**, **0 blocage** ; `wfs:roads` :
  `objets:145 923`, `objetsLus:145 923`, `pages:30`, `bytes:124 261 010`,
  `fallback:false` ; 5 requêtes `hits` (5 tranches), 30 pages `GetFeature`,
  durée murale 52,4 s.
- Comptage WFS indépendant `resultType=hits` : `numberMatched=145 923` ;
  `features.length === matched` vérifié.
- Autre cas routes, Oise `ATL-08682` : **HTTP 200, `statut: resultat`**, score 31,2,
  0 blocage ; `wfs:roads` `objets:180 005`, `objetsLus:180 005`, `pages:37`,
  `bytes:138 716 063`, 7 tranches, durée murale 53,5 s.
- Aucune modification de `public/atlas/`, `site-deploy.json`,
  `src/services/aiProviders.js` ni du routeur `scripts/site-worker.mjs`.

### Tests

- `tests/atlas-etape35-simulation-worker-tranches.test.mjs` : 3/3 (mode
  `wfsOnly`, coupure + enchaînement égal au direct, curseur non progressif).
- `tests/atlas-etape33-simulation-wfs-curseur.test.mjs` : 3/3 ;
  `tests/atlas-etape32-wfs-curseur.test.mjs` : 3/3 ; `tests/atlas-etape30-france-restes.test.mjs`
  + `tests/atlas-simulations.test.mjs` : 9/9 → **18/18** sur le lot ciblé.

## Étape 37 — binding de service vers soi et tranches agrégées

### Cause du blocage en production

Le sous-appel HTTP du Worker à son propre hostname public (`*.freebuff.site`)
est refusé par Cloudflare Workers for Platforms (même zone, erreur 1042 /
boucle locale, réponse non JSON immédiate, `latencyMs: 0`) : aucune invocation
séparée n'était créée. En production avant correctif : `ATL-02352` → HTTP 503,
`statut: bloque`, 3 blocages (`zone-flux:entreprises`, `zone-flux:ban` avec
`Too many subrequests by single Worker invocation`, `wfs-zone:roads` sans
requête) ; la tranche publique isolée `wfsOnly=1` répondait 200 (30 000 objets,
6 pages, 24 773 017 octets, 19,6 s), et `simulation-qualite` restait 980/20/0.

### Correctif

- **Invocation par binding de service** : le handler `fetch` transmet `ctx` à
  `simulationRoute` (`options.workerContext`). `resoudreBindingSoi` utilise
  `ctx.exports.default` (loopback automatique du runtime, compatibilité
  `2026-12-14` ≥ 2025-11-17), avec repli `env.WORKER_SELF_REFERENCE`. Chaque
  tranche est appelée par `binding.fetch(request)` : invocation Worker distincte,
  quota de 50 sous-requêtes propre, 1 sous-requête comptée chez le parent.
- **Agrégat par tranche** : `wfsOnly=1&wfsAggregate=1&wfsGrille=<n>` renvoie
  `agregat:true`, `cellules` (même règle que `primitiveMaille`), `horsBbox`, les
  compteurs (`objects`, `objectsRead`, `matched`, `pages`, `bytes`, `latencyMs`,
  `startIndex`, `nextStartIndex`, `done`) et **sans `features` brutes**. Le
  parent fusionne les cellules et transmet au moteur des features compactes
  `__agregat` ; aucun état serveur, aucun plafond, et le parent ne garde jamais
  les 145 923 à 180 005 géométries (limite mémoire Worker 128 Mo).
- **Compatibilité** : `wfsOnly=1` sans `wfsAggregate` est inchangé ; le chemin
  Node direct reste complet et inchangé ; `primitiveMaille` gère `__agregat`
  (compte, exemples) et `sourcesResume` lit `entry.objets` pour les couches WFS.

### Preuve locale

- `tests/atlas-etape37-simulation-binding-soi.test.mjs` : 3/3 (binding et
  paramètres, équivalence agrégat/direct sur cellules, métriques, exemples,
  totaux et hors-bbox, mode agrégé compact).
- Intégration Node bbox `-0.55,43.85,-0.45,43.93` : chemin binding HTTP 200,
  score 25, `wfs:roads:7260/7260`, cellules et sources identiques au direct.
- Re-mesure production après la publication de l’étape 38
  (`req-atlas-etape38-20261217-1`, tête `19bda3d4`, contient `daf90a60`),
  appels un par un avec délai 90 s : `ATL-02352` (Landes) **HTTP 503**,
  4,33 s, `statut: bloque`, 3 blocages, 0 objet lu ; `ATL-08682` (Oise)
  **HTTP 503**, 4,25 s, `statut: bloque`, 3 blocages, 0 objet lu ; `ATL-01476`
  (témoin) **HTTP 200**, 0,90 s, `statut: resultat`, score 100, 0 blocage,
  1 objet / 491 lus ; `simulation-qualite` **HTTP 200**, 0,25 s, 980/20/0 ;
  `ai/status` **HTTP 200**, 0,71 s, Token Harbor joignable. Les blocages
  Landes/Oise restent identiques à avant : `zone-flux:entreprises` et
  `zone-flux:ban` → `Too many subrequests by single Worker invocation…` ;
  `wfs-zone:roads` → `Réponse HTTP 522 non JSON du sous-appel Worker`
  (`responseStatus: 522`, `latencyMs: 0`) sur l’URL publique
  `https://sextant-application-wgbp6l.freebuff.site/api/atlas/simulation?...`.
  Signature cohérente avec un repli sans binding en production
  (`resoudreBindingSoi` null). À corriger par `38b216fb` ; aucun code de
  simulation modifié ici.

## Étape 40 — binding Worker vers soi en production Freebuff Sites : diagnostic

### Cause exacte

- **Forme du module** : `scripts/site-worker-starnet.mjs` n’exportait qu’un
  `export default { fetch }`. La documentation Cloudflare indique que
  `ctx.exports` expose les exports nommés qui étendent `WorkerEntrypoint`
  (ou un objet simple avec `fetch`). Ajout de l’export nommé
  `AtlasSiteLoopback = { fetch }` partageant `handleRequest`. Preuve locale
  (workerd 4.148, date 2026-10-13) : `ctx.exports` contient bien
  `["default", "AtlasSiteLoopback", "__INTERNAL_WRANGLER_MIDDLEWARE__"]`
  et `ctx.exports.AtlasSiteLoopback.fetch` est une fonction. La forme du
  module n’est donc pas la cause en production.
- **Date de compatibilité et manifeste** : `site-deploy.json` porte
  `compatibilityDate: 2026-12-14` (≥ 2025-11-17, `ctx.exports` actif par
  défaut) et un tableau `modules` ESM. Le schéma strict Freebuff Sites
  n’accepte ni `services` ni binding de service dans le manifeste ; inspect
  production ne liste que `AI_SESSIONS` (R2), `NASA_FIRMS_MAP_KEY` et
  `TOKENHARBOR_API_KEY` (secrets). Aucun `WORKER_SELF_REFERENCE`.
- **Mode hébergé Freebuff** : le code des Sites hébergés désactive
  explicitement `ctx.exports`. Dans `common/src/sites/next-prepare.ts`,
  `hostedFlags = ['nodejs_compat','global_fetch_strictly_public',
  'disable_ctx_exports']`, alors que le preview local utilise
  `enable_ctx_exports` et injecte `WORKER_SELF_REFERENCE = ctx.exports.default`.
  `WORKER_SELF_REFERENCE` figure d’ailleurs dans les bindings réservés à la
  plateforme (`SITE_RESERVED_BINDINGS`). En production, `ctx.exports.default`
  et `ctx.exports.AtlasSiteLoopback` sont donc absents/inutilisables malgré
  l’export nommé, la date et le mapping de `scripts/site-worker.mjs`.
- **Conséquence** : le transport par tranches retombe sur l’URL publique du
  Worker (`/api/atlas/simulation?...wfsOnly=1...`). Le sous-appel vers son
  propre hostname répond 522 et consomme le quota du parent ; `zone-flux`
  épuise ensuite les 50 sous-requêtes (`Too many subrequests by single Worker
  invocation`).

### Ce qui a changé (dormant en prod tant que `ctx.exports` est coupé)

- `scripts/site-worker-starnet.mjs` : factorisation `handleRequest`, export
  nommé `AtlasSiteLoopback` et `export default` qui le partage.
- `scripts/site-worker.mjs` : sur `SIMULATION_ROUTE`,
  `selfBinding = ctx?.exports?.default || ctx?.exports?.AtlasSiteLoopback ||
  env?.WORKER_SELF_REFERENCE`, transmis comme
  `workerContext = { exports: { default: selfBinding } }` à `simulationRoute`.
  Aucun changement de `scripts/atlas-simulation.mjs`, ni de `aiProviders.js`,
  des routes `/api/ai/*` ou des secrets.
- `tests/atlas-etape40-binding-worker-prod.test.mjs` : export nommé, mapping
  et date de compatibilité.

### Mesure en ligne après publication

- Publication unique `req-atlas-etape40-20261217-1` (2026-12-17T22:47:23Z),
  secrets intacts, `published: true`.
- Tranche isolée `type=charge_voirie&wfsOnly=1&wfsLayer=roads&wfsStartIndex=0`
  bbox Landes : **HTTP 200**, 21,30 s, 30 000 objets / 145 923 annoncés, 6 pages,
  24 773 017 octets, `statut: tranche`, `done: false`, `nextStartIndex: 30000`.
- `ATL-02352` (Landes) : **HTTP 503**, 5,09 s, `statut: bloque`, 3 blocages :
  `zone-flux:entreprises` et `zone-flux:ban` → `Too many subrequests…`
  (`latencyMs` 150/450, `responseStatus` null) ; `wfs-zone:roads` →
  `Réponse HTTP 522 non JSON du sous-appel Worker` (`responseStatus: 522`,
  `latencyMs: 0`). Le binding n’est donc pas actif en production.
- `ATL-08682` (Oise) : premier appel transitoire HTTP 502 « Site unavailable »,
  puis **HTTP 503**, 4,53 s, `statut: bloque`, 3 blocages identiques
  (`responseStatus` 522 pour `wfs-zone:roads`).
- `simulation-qualite` : **HTTP 200**, 0,19 s, 980 réels / 20 bloqués / 0 erreur.
- `ai/status` : **HTTP 200**, 0,76 s, Token Harbor configuré, modèle
  `deepseek-v4.1-flash:free` joignable.
- Accueil 1440×900 cache désactivé : **HTTP 200**, titre `ATLAS — Le monde en
  couches`, FCP/LCP 336 ms, load 341 ms, responseEnd 196 ms, HTML 9 936 o
  transférés / 31 456 o décodés, 169 ressources, 35 JS, 0 erreur.
- Diagnostics isolés : `zone-flux?layer=entreprises` **HTTP 200** 1,96 s
  (3 objets, 1 page) ; `zone-flux?layer=ban` **HTTP 200** 13,45 s
  (13 507 objets, repli local, plafond 20 000 atteint).

### Option réaliste pour `38b216fb`

1. **Compte Cloudflare propre** : déployer avec Wrangler et un vrai binding
   de service vers soi (`services: [{ binding: "WORKER_SELF_REFERENCE",
   service: "<worker>" }]`) ou avec `ctx.exports` activé. Le code déjà en
   place (`resoudreBindingSoi`) s’active sans modifier la simulation. C’est la
   seule voie qui donne une invocation Worker distincte par tranche avec le
   quota de sous-requêtes séparé.
2. **Rester sur Freebuff Sites** : la plateforme n’offre ni `ctx.exports` ni
   binding `WORKER_SELF_REFERENCE` injecté ni `services` dans le manifeste.
   L’option propre est d’orchestrer les invocations depuis l’extérieur du
   Worker (navigateur ou appelant) : chaque appel HTTP à
   `/api/atlas/simulation?type=...&wfsOnly=1&wfsAggregate=1&wfsGrille=5&
   wfsLayer=roads&wfsStartIndex=<curseur>&bbox=...` est une invocation séparée
   (30 000 objets, 6 pages, 145 923 annoncés mesurés ici) ; appeler aussi
   `zone-flux` layer par layer dans des invocations séparées, puis agréger.
   Cela demande de déplacer l’orchestration hors du parent (client ou route
   dédiée) et sort du périmètre de cette étape : ne pas modifier
   `scripts/atlas-simulation.mjs` ici.
3. **À éviter** : le `fetch` du Worker vers son propre hostname public
   (522 + consommation du quota parent).

### Tests et contrôles

- `node --test tests/atlas-etape40-binding-worker-prod.test.mjs
  tests/atlas-starnet-proxy.test.mjs tests/atlas-etape37-simulation-binding-soi.test.mjs
  tests/atlas-taxis-live.test.mjs` : 16/16.
- `node --test mcp/sextant-3d/*.test.mjs` : 46/46.
- `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`,
  `npm run build` : OK.

