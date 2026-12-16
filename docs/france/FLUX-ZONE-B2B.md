# Flux par zone B2B — entreprises, population, permis, géocodage et itinéraire

Mesure du 16 décembre 2026 (étape 11). Quatre sources françaises manquantes aux
cas d’usage B2B (étude d’implantation, franchise, prospection concurrentielle,
plan de tournée, calibrage RH) sont branchées en flux par zone, à la demande,
sans téléchargement massif. Le site n’est pas publié.

## Routes

- `GET /api/atlas/zone-flux?layer=entreprises|population|permis&bbox=w,s,e,n&zoom=…`
  — flux par zone, cache HTTP `public, max-age=60`, en-tête
  `X-Zone-Flux-Cache: hit|miss`. Options :
  - `entreprises` : `naf=code[,code…]`, `effectif=code[,code…]` ;
  - `permis` : `maxGeocode=N` (100 par défaut) ;
  - `refresh=1` pour forcer.
- `GET /api/atlas/zone-travel?q=adresse` — géocodage d’une adresse.
- `GET /api/atlas/zone-travel?from=lon,lat&to=lon,lat&profile=car`
  — itinéraire (ou `fromAddress`/`toAddress`, ou des adresses directement dans
  `from`/`to`).
- `GET /api/atlas/zone-travel?points=lon,lat;lon,lat[;…]` — matrice de
  distances et durées par paires (6 points max par défaut).
- `GET /api/atlas/zone-referentials?name=naf` — référentiel NAF lu à la source
  (catégories, libellés, preuve de lecture).
- Toutes ces routes sont branchées dans `scripts/site-worker.mjs` et
  autorisées dans `scripts/atlas-http.mjs`, au même endroit que `zone-flux`.

## Sources et découverte dynamique

| Couche | Source retenue et découverte | Filtres / champs | Repli local |
| --- | --- | --- | --- |
| Entreprises (`fr-entreprises`) | `www.data.gouv.fr/api/1/dataservices/?q=recherche entreprises` → `base_api_url` ; `GET {base}/openapi.json` → endpoint géographique (`/near_point`), noms de paramètres (`lat`, `long`, `radius`, activité, pagination, limite d’établissements), plafonds lus dans les descriptions (rayon max 50 km, 25 résultats/page, 100 établissements) | `radius` = distance du centre de la bbox à ses coins (plafonnée, sinon `ZoneFluxError`) ; filtre activité envoyé à l’API avec le code NAF validé dans le référentiel ; filtre effectif appliqué côté client sur `matching_etablissements[].tranche_effectif_salarie` (ignoré par `/near_point`, testé) ; établissements `etat_administratif='F'` écartés ; coordonnées hors bbox et sans coordonnées comptées (`excluded`, `unplaced`) | `fr-entreprises.json` s’il existe (absent aujourd’hui) |
| Référentiel NAF | `www.data.gouv.fr/api/1/datasets/?q=codes NAF INSEE` → jeu `codes-naf-insee`, ressource JSON `data.grandlyon.com/.../all.json` lue à la source (**732 catégories**), colonnes code/libellé découvertes | Aucun code NAF ni URL de référentiel écrit en dur ; code inconnu → `ZoneFluxError` « Code NAF absent du référentiel » chiffrée | — |
| Population (`fr-population-communes`) | `www.data.gouv.fr/api/1/dataservices/?q=melodi` → base `api.insee.fr/melodi` ; `GET /catalog/all` (163 jeux) ; jeu choisi par titre/résumé (populations de référence, pas les séries historiques/estimations) ; produit `DS_POPULATIONS_REFERENCE_2023_CSV_FR` → millésime **2023** ; échantillon `?maxResult=60` pour découvrir dimensions (`GEO`, `TIME_PERIOD`, `POPREF_MEASURE`) et préfixes géographiques ; mesure choisie par `/MUN/i` (`PMUN`), jamais écrite en dur | Une requête Melodi par commune (`GEO=COM-{code}`, `TIME_PERIOD={millésime}`, mesure, `maxResult=10`) ; codes INSEE et centres des communes via WFS Admin Express (découverte existante) ; commune retenue si son territoire intersecte la bbox ; point au centre de l’emprise ; population absente → `missingCommunes` + blocage chiffré, jamais de zéro inventé | `fr-population-communes.json` s’il existe (absent aujourd’hui) |
| Permis (`fr-permis-construire`) | `www.data.gouv.fr/api/1/datasets/?q=liste des permis de construire et autres autorisations d urbanisme` → jeu SDES (13 ressources) ; ressources CSV retenues par titre (« logements », « locaux non résidentiels »), URL DiDo `/datafiles/{rid}/csv` transformée en métadonnées `/datafiles/{rid}` et lignes `/datafiles/{rid}/rows` ; métadonnées lues pour `rid`, `title`, `millesime` (**2026-11**), `rows`, `columns` ; champ commune découvert dans les colonnes | `GET …/rows?millesime=2026-11&page=1&pageSize=100&COMM=eq:{code}` ; jamais de lecture `/csv` (fichier national ~275 Mo, `Range` ignoré) ; pagination complète ; chaque adresse (numéro, voie, localité, code postal découverts dans la ligne) est géocodée par l’API découverte ; adresses absentes, non géocodées et hors bbox comptées ; plafond `maxGeocode` explicite ; preuve de source = dataset SDES + métadonnées DiDo + URL `/rows` | `fr-permis-construire.json` s’il existe (absent aujourd’hui) |
| Géocodage | `dataservices/?q=geocodage` → `data.geopf.fr/geocodage` ; `getcapabilities` → opération `search`, URL `/search?`, paramètre `q` lu dans l’opération | Réponse GeoJSON `features[0].geometry.coordinates`, `label`, `score`, `citycode` ; cache court 5 min | — |
| Itinéraire / matrice | `dataservices/?q=itineraire` → « API Géoplateforme - Calcul d’itinéraire » ; `getcapabilities` → ressource `bdtopo-osrm` ; documentation lue pour trouver le chemin réel `/navigation/itineraire` (le `/route?` annoncé par capabilities renvoie 404, testé) | `resource`, `start`, `end`, `profile`, `optimization` ; distance (m) et durée (s) lues dans la réponse ; matrice par paires appelées une à une (plafond 6 points par défaut) ; OSRM public `router.project-osrm.org/table/v1/driving/...` testé 200 en sonde mais non branché | — |

Aucune URL de ces sources, aucun code NAF, aucun nom de champ INSEE/DiDo
n’est écrit en dur dans `zoneBusiness.js` : tout vient des annuaires
data.gouv.fr, de l’OpenAPI, de `getcapabilities`, du catalogue Melodi, des
métadonnées DiDo ou des réponses d’échantillon. Les seuls points d’entrée
connus sont les annuaires publics (`www.data.gouv.fr/api/1/...`) et les règles
sémantiques de sélection (titres, motifs de champs).

## Mesures réelles (cache vidé, 16 décembre 2026)

`objets` = objets localisés dans la zone ; `pages` = pages de données lues
(pages API, lignes DiDo, communes Melodi) ; `octets` = somme des réponses de
données de la zone (hors annuaires/découverte mis en cache 10 min) ; `latence`
= somme des appels de données. Un second appel identique touche le cache court
TTL 5 min.

| Couche / appel | Zone / paramètres | Objets | Lus / annoncés | Pages | Octets | Latence | Cache (2e appel) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Référentiel NAF | `name=naf` | 732 catégories | — | 1 | 49 348 | 1 598 ms | 0 ms |
| Entreprises | `-0.5785,44.8375,-0.5775,44.8385`, NAF `56.10A` | 2 (sur 4 lus ; 2 inactifs) | 4 / 4 | 1 | 15 637 | 215 ms | 0 ms |
| Population | `0.0,44.75,0.03,44.78` (9 communes) | 9 | 9 / 9 | 9 | 7 649 | 1 779 ms | 0 ms |
| Permis | `0.005,44.755,0.016,44.77` (Saint-Antoine-du-Queyret 33372) | 4 (7 lus, 7 géocodés, 3 hors bbox) | 7 / 7 | 2 | 35 531 | 8 640 ms | 1 ms |
| Géocodage | « 1 place Pey Berland Bordeaux » | 1 | — | 1 | 601 | 166 ms | 0 ms |
| Itinéraire | `-0.5792,44.8378` → `-0.556,44.83`, `profile=car` | 2 618 m, 575,5 s, 206 sommets | — | 1 | 11 626 | 595 ms | 0 ms |
| Matrice | 2 points, 2 paires | distances 2 618 / 2 699 m ; durées 575,5 / 606,6 s | — | 2 | 25 432 | 1 767 ms | — |

Précisions :

- NAF : jeu `codes-naf-insee` (JSON), 732 catégories, `56.10A` → « Restauration
  traditionnelle ».
- Population : jeu `DS_POPULATIONS_REFERENCE`, millésime 2023, mesure `PMUN`,
  géocodage des communes en mode `COM-{code}` ; 9 communes du sud-Gironde
  (33020 Auriolles 136 hab., 33153 Doulezon 286, 33247 Listrac-de-Durèze 134,
  33278 Mauriac 230, 33316 Pellegrue 923, 33361 Ruch 539, 33372
  Saint-Antoine-du-Queyret 62, 33468 Sainte-Radegonde 408, 33516 Soussac 182).
- Permis : deux ressources SDES lues pour la commune ciblée (locaux non
  résidentiels : 6 lignes, 26 379 o, 2 646 ms ; logements : 1 ligne, 4 759 o,
  4 632 ms), géocodage de 7 adresses ; le géocodage ramène 4 points dans la
  bbox et 3 hors bbox (comptés dans `excluded.outsideBbox` et le blocage
  « Permis non localisés dans la bbox », jamais posés arbitrairement).
- Itinéraire : endpoint réel
  `https://data.geopf.fr/navigation/itineraire?resource=bdtopo-osrm&start=…&end=…&profile=car&optimization=fastest`,
  unités lues dans la réponse (`meter`, `second`).
- Matrice : 2 paires appelées séparément sur l’opération itinéraire ; le
  tableau public OSRM `table/v1` a répondu 200 en sonde (Paris → Quai,
  5 179 m / 817,8 s, 3 points ~528 ms) mais n’est pas utilisé dans le code.

## nbval

- `node --test tests/atlas-etape11-zone-business.test.mjs` : **8/8 tests
  verts**, dont **300 tirages nbval** (100 par nouvelle couche, avec remise,
  graine fixe) :
  - entreprises : 100/100 sur `fr-entreprises` (zone Bordeaux, NAF `56.10A` ;
    coordonnées dans la bbox, jamais 0,0, NAF et libellé présents, actif,
    effectif) ;
  - population : 100/100 sur `fr-population-communes` (9 communes ;
    `code_insee` à 5 chiffres, population entière > 0, millésime 2023 aligné,
    coordonnées valides) ;
  - permis : 100/100 sur `fr-permis-construire` (4 autorisations localisées
    à Saint-Antoine-du-Queyret ; type, numéro, adresse et adresse géocodée
    présents, millésime 2026-11, coordonnées dans la bbox).
- Suite de régression étape 9–11 + Worker/HTTP + régressions : **94/94 tests
  verts** (commande ci-dessous), dont le flux réel étape 10 (400 tirages) et
  le flux réel étape 11 (300 tirages).
- `npm run lint:atlas` : OK (18 scripts navigateur) ; `npm run check:boundaries` :
  OK (1512 modules, 93 entrées portables) ; `npm run build` : OK (avertissement
  préexistant `readAt` dupliqué dans `server/providers/worldFeeds.js:511`).

## Blocages chiffrés et limites explicites

- **Source qui ne répond pas** : toute panne réseau/HTTP devient une
  `ZoneFluxError` avec `reason`, `request`, `responseStatus`, `response`,
  `objectsRead`, `matched`, `pages`, `bytes`, `latencyMs`, `limit`, `layer`,
  `provider`. Vérifié par mocks : Melodi 503, DiDo/géocodage 503, itinéraire
  503 → réponse HTTP 503 avec `blocked` chiffré (test « routes » et
  « référentiel/géocodage/itinéraire »). Aucune source réelle n’est tombée
  pendant les mesures.
- **Champ absent** : métadonnées DiDo sans colonne commune → aucune ressource
  exploitable, `response` contient « Champ commune absent des colonnes DiDo »,
  octets des métadonnées comptés ; population sans mesure de population →
  `missingCommunes[]` + blocage « Population absente pour la commune dans
  Melodi » + « Zone vide » (objets 0, `complete:true`, jamais de valeur
  inventée).
- **Zone vide** :
  - entreprises, bbox `-0.5792,44.8375,-0.5788,44.8379` avec NAF `56.10A` :
    0 objet, 0 lu / 0 annoncé, 1 page, 71 o, 175 ms, blocage « Zone vide :
    aucun établissement actif localisé dans la bbox » ;
  - mêmes coordonnées sans filtre : 0 objet, 4 lus / 4 annoncés (3 inactifs,
    1 hors bbox), 1 page, 15 503 o, 225 ms, même blocage « Zone vide » ;
  - population hors France `2.0,41.0,2.01,41.01` : Admin Express ne renvoie
    aucune commune → 1 page, 147 o, 176 ms, blocage « Aucune commune dans la
    zone » (aucun objet).
- **Plafonds techniques atteints (chiffrés, jamais de troncature silencieuse)** :
  - rayon entreprises > 50 km : `ZoneFluxError` avec
    `limit.maxRadiusKm=50` et rayon requis, 0 page, 0 o ;
  - `maxObjects` (test 1) : 1 page, 15 637 o, 4 annoncés, `limit.maxObjects=1` ;
  - permis zone dense : bbox complète de Saint-Antoine-du-Queyret élargie à
    9 communes → 151 autorisations, 18 pages, 652 956 o, 90 145 ms, plafond
    `maxGeocode=30` déclenché avec 151 lus / 151 annoncés ; Bordeaux 33063
    avait 2 075 lignes logements (21 pages de 100) en sonde ;
  - géocodage : 100 adresses max par défaut ; au-delà, blocage chiffré
    `limit.maxGeocode` avant tout appel de géocodage ;
  - matrice : 6 points max par défaut, au-delà `ZoneFluxError`
    `limit.maxPoints` ;
  - DiDo `pageSize` max 100 (500/1000 → 400, testé), `GEO` Melodi multi-communes
    refusé (400, testé), `tranche_effectif_salarie` ignoré par `/near_point`
    (filtre client).
- **Repli local** : chaque nouvelle couche déclare son fichier
  `public/data/layers/fr-entreprises.json` / `fr-population-communes.json` /
  `fr-permis-construire.json` (absents aujourd’hui). S’il est déposé plus tard,
  la route le lit, le filtre sur la bbox et renvoie `fallback:true` avec le
  blocage chiffré ; sinon 503 + `blocked`.

## Branchement et vérification

- Cœur : `src/layers/franceIgn/zoneBusiness.js` (sources, référentiel,
  géocodage, itinéraire, matrice), `src/layers/franceIgn/zoneFlux.js` (3
  nouvelles couches, dispatch, cache, `resolveCommunes` exporté).
- Serveur : `scripts/atlas-zone-flux.mjs` (`zoneFluxRoute`, `zoneTravelRoute`,
  `zoneReferentialsRoute`, constantes de routes) ; `scripts/site-worker.mjs` et
  `scripts/atlas-http.mjs`.
- Front : `public/atlas/zone-flux.js` (7 couches, filtres NAF/effectif transmis
  par `read`, zoom minimal 250 entreprises / 80 population / 160 permis),
  `public/atlas/live-layers.js` (fusion du catalogue zone sans doublon, ids en
  tête du panneau), `index.html` (versions `zone-flux.js?v=20261216b`,
  `live-layers.js?v=20261216v`).
- Tests : `tests/atlas-etape11-zone-business.test.mjs` — zéro hardcode
  (URLs, codes NAF, champs), entreprises (OpenAPI, référentiel, filtres,
  plafonds), population (Melodi, millésime, mesure, champ absent, panne),
  permis (SDES/DiDo, lignes ciblées, géocodage, champ commune absent, panne
  géocodage, plafond), géocodage/itinéraire/matrice (découverte, cache,
  plafond, échec chiffré), routes + repli local + Worker/atlas-http, front,
  flux réels nbval 300. Test étape 10 adapté de 4 à 7 couches.
- Commande de vérification :
  `node --test tests/atlas-etape10-zone-flux.test.mjs tests/atlas-etape11-zone-business.test.mjs tests/atlas-etape9-flux-wfs.test.mjs src/atlasDvfHeat.test.mjs src/app/constructCatalog.test.mjs src/app/sourceComposition.test.mjs tests/atlas-step8.test.mjs tests/atlas-worker-flux.test.mjs tests/atlas-http.test.mjs tests/atlas-regressions.test.mjs tests/atlas-live-selection.test.mjs`
  → 94/94 verts (35,6 s).

## Ce qui reste à faire

- Interface de filtres NAF/effectif dans le panneau (le backend et
  `ATLAS_ZONE_FLUX.read` acceptent déjà `naf`/`effectif` ; aucun sélecteur
  visuel n’est ajouté ici).
- Lever le plafond de géocodage des communes denses : géocodage par lots
  (BAN batch) ou index d’adresses, et mise en cache longue des adresses
  géocodées ; aujourd’hui Bordeaux ou une zone de 9 communes rurales avec 151
  autorisations déclenche `maxGeocode`.
- Améliorer la précision du géocodage des lieux-dits ruraux (plusieurs permis
  retombent sur le centre de la commune) et exposer le taux de précision.
- Réguler le débit Melodi pour les zones à nombreuses communes (une requête
  par commune ; ~30 requêtes/min documentées) et étudier une agrégation
  serveur avec cache partagé.
- Brancher éventuellement une matrice plus large via OSRM public (sonde 200)
  ou une instance dédiée, avec plafond de points et quota.
- Ajouter les libellés/couleurs de rendu des 3 nouvelles couches dans les
  légendes et un panneau de résultats B2B (liste d’établissements, export,
  plan de tournée) ; aucune publication du site n’a été faite.
