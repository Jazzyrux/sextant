# Flux par zone B2B — entreprises, population, permis, géocodage et itinéraire

Mesure du 17 décembre 2026 (étapes 11 à 14). Quatre sources françaises
manquantes aux cas d’usage B2B (étude d’implantation, franchise, prospection
concurrentielle, plan de tournée, calibrage RH) sont branchées en flux par zone,
à la demande, sans téléchargement massif. L’étape 12 ajoute le panneau de
résultats, les filtres, le CSV, la tournée, le calibrage RH et le géocodage par
lots (voir `docs/france/RESULTATS-ZONE-B2B.md`). Le site n’est pas publié.

## Routes

- `GET /api/atlas/zone-flux?layer=entreprises|population|permis&bbox=w,s,e,n&zoom=…`
  — flux par zone, cache HTTP `public, max-age=60`, en-tête
  `X-Zone-Flux-Cache: hit|miss`. Options :
  - `entreprises` : `naf=code[,code…]`, `effectif=code[,code…]` ;
  - `permis` : `maxGeocode=N` (5 000 par défaut depuis l’étape 18) ;
  - `refresh=1` pour forcer.
- `GET /api/atlas/zone-travel?q=adresse` — géocodage d’une adresse.
- `GET /api/atlas/zone-travel?from=lon,lat&to=lon,lat&profile=car`
  — itinéraire (ou `fromAddress`/`toAddress`, ou des adresses directement dans
  `from`/`to`).
- `GET /api/atlas/zone-travel?points=lon,lat;lon,lat[;…]` — matrice de
  distances et durées par paires (50 points max par défaut depuis l’étape 18).
- `GET /api/atlas/zone-referentials?name=naf|effectif` — référentiel NAF (732
  catégories) ou des tranches d’effectif (16 catégories) lu à la source
  (catégories, libellés, preuve de lecture) ; tout autre `name` → 400.
- Toutes ces routes sont branchées dans `scripts/site-worker.mjs` et
  autorisées dans `scripts/atlas-http.mjs`, au même endroit que `zone-flux`.

## Sources et découverte dynamique

| Couche | Source retenue et découverte | Filtres / champs | Repli local |
| --- | --- | --- | --- |
| Entreprises (`fr-entreprises`) | `www.data.gouv.fr/api/1/dataservices/?q=recherche entreprises` → `base_api_url` ; `GET {base}/openapi.json` → endpoint géographique (`/near_point`), noms de paramètres (`lat`, `long`, `radius`, activité, commune, code postal, pagination, limite d’établissements), plafonds lus dans les descriptions (rayon max 50 km, 25 résultats/page, 100 établissements) | `radius` = distance du centre de la bbox à ses coins (plafonnée, sinon `ZoneFluxError`) ; filtre activité envoyé à l’API avec le code NAF validé dans le référentiel ; filtre effectif appliqué côté client sur `matching_etablissements[].tranche_effectif_salarie` (ignoré par `/near_point`, testé) ; établissements `etat_administratif='F'` écartés ; coordonnées hors bbox et sans coordonnées comptées (`excluded`, `unplaced`) ; retry 429/5xx (Retry-After borné) et repli OpenAPI `/search` par commune via `resolveCommunes` | `fr-entreprises.json` s’il existe (absent aujourd’hui) |
| Référentiel NAF | `www.data.gouv.fr/api/1/datasets/?q=codes NAF INSEE` et `?q=naf` (50 résultats), candidats classés par pertinence ; ressources CSV/JSON essayées dans l’ordre ; source vivante retenue : jeu « Établissements actifs par code NAF et par département (base Sirene, octobre 2026) », ressource `sirene-etablissements-par-code-naf.csv` (**732 catégories**), colonnes code/libellé découvertes ; les référentiels incomplets (< 732, ex. 730 codes APE 2027) et les sources mortes (data.grandlyon 404/timeout) sont écartés et comptés | Aucun code NAF ni URL de référentiel écrit en dur ; si aucune source ne fournit 732 catégories → `ZoneFluxError` « Référentiel NAF introuvable » avec `blockages` nommés et chiffrés (source, HTTP, octets, latence, raison) ; code inconnu → `ZoneFluxError` « Code NAF absent du référentiel » chiffrée | — |
| Référentiel effectif | OpenAPI de l’API Recherche d’Entreprises → description du paramètre `tranche_effectif_salarie` → lien GitHub `blob` converti en `raw.githubusercontent.com` par dérivation d’URL (aucune URL écrite en dur) → JSON des tranches (**16 catégories**, 689 o) | Libellés sourcés (ex. `11` → « 10 à 19 salariés », `03`, `NN`) ; panne chiffrée 503 avec `blocked` | — |
| Population (`fr-population-communes`) | `www.data.gouv.fr/api/1/dataservices/?q=melodi` → base `api.insee.fr/melodi` ; `GET /catalog/all` (163 jeux) ; jeu choisi par titre/résumé (populations de référence, pas les séries historiques/estimations) ; produit `DS_POPULATIONS_REFERENCE_2023_CSV_FR` → millésime **2023** ; échantillon `?maxResult=60` pour découvrir dimensions (`GEO`, `TIME_PERIOD`, `POPREF_MEASURE`) et préfixes géographiques ; mesure choisie par `/MUN/i` (`PMUN`), jamais écrite en dur | Une requête Melodi par commune (`GEO=COM-{code}`, `TIME_PERIOD={millésime}`, mesure, `maxResult=10`) ; codes INSEE et centres des communes via WFS Admin Express (découverte existante) ; commune retenue si son territoire intersecte la bbox ; point au centre de l’emprise ; population absente → `missingCommunes` + blocage chiffré, jamais de zéro inventé | `fr-population-communes.json` s’il existe (absent aujourd’hui) |
| Permis (`fr-permis-construire`) | `www.data.gouv.fr/api/1/datasets/?q=liste des permis de construire et autres autorisations d urbanisme` → jeu SDES (13 ressources) ; ressources CSV retenues par titre (« logements », « locaux non résidentiels »), URL DiDo `/datafiles/{rid}/csv` lue avec filtre `millesime` + `COMM=eq:{code}` (repli `/rows` si CSV indisponible) ; métadonnées lues pour `rid`, `title`, `millesime` (**2026-11**), `rows`, `columns` ; champ commune découvert dans les colonnes | `GET …/csv?millesime=2026-11&COMM=eq:{code}` prioritaire (une requête par ressource et par commune, en-têtes d’origine conservés), pages comptées sur les CSV réussis ; repli `/rows` paginé ; ordre de localisation : coordonnées source → index BAN bbox → parcelle/lieu-dit Cadastre Etalab → lieu-dit rural sans géocodage au centre de commune (`derived`, `derivedMethod`, `positionBasis`) → géocodage par lots ; adresses absentes, non géocodées, retombées centre rue et hors bbox comptées ; plafond `maxGeocode` explicite (5 000) ; preuve de source = dataset SDES + métadonnées DiDo + URL `/csv` ou `/rows` | `fr-permis-construire.json` s’il existe (absent aujourd’hui) |
| Cadastre Etalab (localisation des permis) | `www.data.gouv.fr/api/1/dataservices/?q=cadastre` → base `cadastre.data.gouv.fr/bundler/cadastre-etalab` ; `GET {base}/communes/{insee}/geojson/parcelles` et `/geojson/lieux_dits` (GeoJSON par commune, cache court) | Parcelle du dossier : `SEC_CADASTRE1/2` + `NUM_CADASTRE1/2` lus dans la ligne DiDo, rapprochés de `section` + `numero` ; point intérieur calculé dans le polygone (centroïde ou point de surface, jamais le centre de la commune) ; repli lieu-dit par nom normalisé exact (`nom` des polygones `lieux_dits`) ; métadonnées `localization.cadastre` (communes, parcelles, lieux-dits, rapprochements, pages, octets, latence, source, erreur) | — |
| Géocodage | `dataservices/?q=geocodage` → `data.geopf.fr/geocodage` ; `getcapabilities` → opération `search`, URL `/search?`, paramètre `q` lu dans l’opération | Réponse GeoJSON `features[0].geometry.coordinates`, `label`, `score`, `citycode` ; cache adresses **24 h** (étape 12) ;   permis : adresses uniques dédupliquées, lots de 8 requêtes, guillemets nettoyés, HTTP 400 « Failed parsing query » compté non géocodé sans faire tomber la zone ; plafond `maxGeocode=5000` | — |
| Itinéraire / matrice | `dataservices/?q=itineraire` → « API Géoplateforme - Calcul d’itinéraire » ; `getcapabilities` → ressource `bdtopo-osrm` ; documentation lue pour trouver le chemin réel `/navigation/itineraire` (le `/route?` annoncé par capabilities renvoie 404, testé) | `resource`, `start`, `end`, `profile`, `optimization` ; distance (m) et durée (s) lues dans la réponse ; OSRM public `router.project-osrm.org/table/v1/driving/...` testé 200 et utilisé en priorité ; repli paires Géoplateforme ; plafond 50 points par défaut | — |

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
| Référentiel effectif (étape 12) | `name=effectif`, cache vidé | 16 catégories ; réponse 1 372 o | — | 1 | 689 | 120 ms | — |
| Référentiel NAF (étape 12) | `name=naf`, cache vidé | 732 catégories ; réponse 55 837 o | — | 1 | 49 348 | 1 600 ms | — |
| Matrice tournée (étape 12) | 3 points `-0.5792,44.8378;-0.556,44.83;-0.58,44.85`, 6 paires | distances 2 618 / 1 779,9 / … m ; durées 575,5 / 482,9 / … s ; réponse 1 319 o | — | 6 | 74 004 | 2 953 ms | — |
| Permis dense (étape 12) | `0.0,44.75,0.03,44.78`, 151 autorisations | 8 localisés ; 141 adresses uniques géocodées (6 non géocodées, 137 hors bbox) | 151 / 151 | 18 | 732 471 | 91 231 ms | — |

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
  - permis zone dense : bbox `0.0,44.75,0.03,44.78` (9 communes) → 8 objets
    localisés, 151 lus / 151 annoncés, 18 pages, 732 471 o, latence cumulée
    91 231 ms, 71 516 ms réels, 141 adresses uniques, 6 non géocodées,
    137 hors bbox ; le plafond `maxGeocode=30` ne bloque plus (défaut 500,
    lots de 8) ; Bordeaux 33063 avait 2 075 lignes logements (21 pages de
    100) en sonde ;
  - si une zone dépasse encore le plafond `maxGeocode` (500 par défaut), la
    réponse est un blocage chiffré `limit.maxGeocode` avant tout appel de
    géocodage, et le panneau l’affiche ; 143 permis sont non localisés dans la
    bbox dense (dont 6 non géocodés et 137 hors bbox), comptés et affichés ;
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
  tête du panneau, boutons « Résultats » et `setZoneFilters`),
  `public/atlas/zone-results.js` + `zone-results.css` (panneau résultats,
  filtres, CSV, tournée, RH), `public/atlas/app.js` (clic carte),
  `index.html` (versions `zone-flux.js?v=20261216c`,
  `zone-results.js?v=20261216a`, `live-layers.js?v=20261216w`,
  `app.js?v=20261216e`, `zone-results.css?v=20261216a`).
- Tests : `tests/atlas-etape11-zone-business.test.mjs` — zéro hardcode
  (URLs, codes NAF, champs), entreprises (OpenAPI, référentiel, filtres,
  plafonds, `annee_tranche_effectif_salarie` ignorée), population (Melodi,
  millésime, mesure, champ absent, panne), permis (SDES/DiDo, lignes ciblées,
  géocodage, champ commune absent, panne géocodage, plafond),
  géocodage/itinéraire/matrice (découverte, cache, plafond, échec chiffré),
  routes + repli local + Worker/atlas-http, front, flux réels nbval 300.
  `tests/atlas-etape12-zone-results.test.mjs` — référentiel effectif et route,
  géocodage dense par lots/cache 24 h/HTTP 400 toléré, panneau VM (preuve,
  filtres NAF et effectif sourcés, recherche, CSV échappé daté, tournée et
  plafond 6, sélection carte, RH, zones nbval, zone vide, blocages, erreurs de
  référentiel), fonctions pures, intégration front.
- Commande de vérification :
  `node --test tests/atlas-etape10-zone-flux.test.mjs tests/atlas-etape11-zone-business.test.mjs tests/atlas-etape12-zone-results.test.mjs tests/atlas-etape9-flux-wfs.test.mjs src/atlasDvfHeat.test.mjs src/app/constructCatalog.test.mjs src/app/sourceComposition.test.mjs tests/atlas-step8.test.mjs tests/atlas-worker-flux.test.mjs tests/atlas-http.test.mjs tests/atlas-regressions.test.mjs tests/atlas-live-selection.test.mjs`
  → 102/102 verts (≈32 s), dont 300 tirages nbval inchangés.

## Ce qui reste à faire

- Ouvrir l’écran dans un vrai navigateur pour valider visuellement le panneau
  (l’étape 12 est vérifiée par tests VM, pas dans un navigateur).
- Poursuivre la précision du géocodage des lieux-dits ruraux et exposer le
  taux de précision (6 adresses non géocodées sur 141 dans la zone dense).
- Si une zone dépasse 500 adresses uniques, le plafond `maxGeocode` reste
  explicite ; un géocodage BAN par lot ou un index d’adresses par zone
  permettrait de le lever.
- Améliorer la précision du géocodage des lieux-dits ruraux (plusieurs permis
  retombent sur le centre de la commune) et exposer le taux de précision.
- Réguler le débit Melodi pour les zones à nombreuses communes (une requête
  par commune ; ~30 requêtes/min documentées) et étudier une agrégation
  serveur avec cache partagé.
- Brancher éventuellement une matrice plus large via OSRM public (sonde 200)
  ou une instance dédiée, avec plafond de points et quota.
- Ajouter les libellés/couleurs de rendu des 3 nouvelles couches dans les
  légendes ; le panneau de résultats B2B (liste, filtres, export, tournée, RH)
  est livré à l’étape 12. Aucune publication du site n’a été faite.

## Étape 13 — rendu, géocodage précis, OSRM table et débit Melodi

- Rendu/légendes : `live-layers.js` dessine les entreprises en points ronds
  orange, les permis en points carrés roses, la population en cercles
  proportionnels à la population (rayon `16 × sqrt(pop/max)`, borné 3–16 px),
  au couleur de `ATLAS_ZONE_FLUX.color(id)`. `mixed` dessine et indexe aussi
  ses points. Légendes dédiées (titre, unité, couleur, note, statut), pastilles
  de liste colorées, `cartography-controls.js` lit `live.color` et masque la
  plage si `live.scale === false`. `surfacePoints` expose la population.
- Permis : `ADR_LIEUDIT_TER` inclus dans l’adresse et les clés ; ordre
  coords source → index BAN par bbox (`queryBanIndex`, WFS limité à la zone,
  métadonnées chiffrées) → géocodage par lots. Plafond 500 appliqué aux
  adresses uniques restantes avec blocage explicite avant tout appel. Une
  retombée géocodage `municipality` sur une adresse précise est refusée et
  comptée (`coarseGeocode`). `localization` expose total/localisés/taux/par
  méthode/non-localisés/hors bbox/index BAN ; preuve et panneau l’affichent,
  colonne `methode_localisation` prioritaire, blocages chiffrés.
- Matrice : OSRM public `table` (candidats documentés
  `router.project-osrm.org`, `routing.openstreetmap.de/routed-car`) testé
  d’abord, un seul appel, profil adapté ; si échec/invalide, repli sur les
  paires Géoplateforme avec `tableAttempts` chiffrés. Rythme 1 req/s par base
  (horloge/sleep injectables), plafond 6 points conservé (`limit.maxPoints`).
- Melodi : intervalle minimal 2 000 ms entre requêtes (30/min documentées),
  `sleep` injectable, `melodi` exposé dans la réponse et la preuve ; commune
  manquante inchangée (blocage chiffré).
- Mesures live étape 14 (cache vidé) : référentiel NAF 732 catégories depuis
  `sirene-etablissements-par-code-naf.csv` (440 283 o, 2 960 ms, 0 blocage) ;
  permis dense 151 lus / 35 pages / 9 199 528 o / 70 316 ms source (réel
  71,8 s), localisés 149/151 (98,68 %), 7 placés, 142 hors bbox, 2 non
  géocodés, 0 retombée centre ; méthodes : cadastre=124, géocodage=25,
  source=0, BAN=0 ; cadastre 9 communes / 12 067 parcelles / 654 lieux-dits /
  124 rapprochements / 16 pages / 8 499 316 o / 5 707 ms ; index BAN 47
  adresses / 32 620 o / 797 ms ; plafond 500 non atteint.
- Tests : `tests/atlas-etape13-zone-business.test.mjs` (7, dont parcelle +
  lieu-dit cadastraux), `tests/atlas-etape13-rendering.test.mjs` (3 VM),
  test VM preuve localisation étape 12, test NAF « toutes sources en échec »
  étape 11, `tests/atlas-receipts.test.mjs` (copie des modules importés).
  Navigateur non ouvert : rendu vérifié par VM et mesures, pas visuellement.

## Étape 18 — blocages levés et plafonds élargis (17 décembre 2026)

- **Entreprises** : `requestText` réessaie 429/502/503/504 avec `Retry-After`
  borné à 2 s ; `discoverEntreprisesService` découvre `commune`/`postcode` et
  élargit `textSearch.params` ; `queryEntreprises` tente `/near_point` puis
  replie sur `/search` par commune (`resolveCommunes`, `maxCommunes`, cache
  existant) avec provenance `api.fallback`. Aucune URL écrite en dur.
- **Permis** : `queryPermis` lit `GET {base}/datafiles/{rid}/csv?millesime=…&COMM=eq:{code}`
  en priorité (une requête par ressource et par commune, colonnes d'origine
  conservées), pages comptées sur les CSV réussis, repli `/rows` paginé si CSV
  indisponible. `applyDerived` pose au centre de commune les parcelles
  cadastrales absentes et les lieux-dits ruraux sans géocodage ; `makePointRecord`
  porte `derived`, `derivedMethod: "commune-center"`, `positionBasis` ;
  `localization.byMethod` et `placedByMethod` incluent `derived`. Une adresse
  précise de rue qui retombe au centre de commune reste refusée (`coarseGeocode`).
- **Plafonds** : `DEFAULT_MAX_MATRIX_POINTS = 50`, `MAX_TOUR_POINTS = 50`,
  `DEFAULT_MAX_GEOCODE = 5000`. Le contrôle de plafond de matrice intervient
  avant la découverte réseau : au-delà, `ZoneFluxError` avec
  `limit.maxPoints=50` sans requête sortante.
- **Tests** : `tests/atlas-etape18-france.test.mjs` couvre DVF dérivé (100
  nbval), cadastre 975 sans débordement (165 844 points), 4 niveaux linéaires,
  trajets OurAirports (100 nbval), minéraux bloqués, magasin BAN vérifié,
  plafonds 50/5 000, taxis OSM et sources fermées. Voir aussi
  `docs/france/ETAPE18-BLOCAGES.md`.
