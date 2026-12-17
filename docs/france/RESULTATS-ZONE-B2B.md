# Résultats par zone B2B — panneau, filtres, CSV, tournée et RH

Mesure du 16 décembre 2026 (étape 12). Le panneau reprend les 7 couches par
zone existantes (entreprises, population, permis, et les 4 couches zone de
l’étape 10) et rend les données lisibles et exploitables sans nouvelle
dépendance ni refonte du front. Le site n’est pas publié.

## Ce que fait le panneau

- Ouverture par le bouton « Résultats » de chaque couche par zone dans le
  panneau des couches (`public/atlas/live-layers.js`) ; le panneau latéral
  existant `panel` est réutilisé (`public/atlas/zone-results.js` +
  `zone-results.css`), aucune bibliothèque ajoutée.
- En-tête de preuve : libellé, compteur exact, bbox à 5 décimales, source et
  endpoint, licence, date de lecture, pages, octets, latence, cache/repli,
  millésime et mesure de population quand la source les donne.
- Liste paginée des objets avec colonnes réelles issues des propriétés
  (8 colonnes pour les entreprises : nom, nom commercial, SIRET, NAF, libellé
  NAF, tranche d’effectif, adresse, état ; 6 pour les autres couches), titre,
  coordonnées, sélection par case, sélection de tous les points visibles.
- Couches « zone » (nbval) existantes : zones listées avec nbval exact par
  zone et total, géométrie et propriétés réelles.
- Zone vide ou plafonnée : blocages chiffrés (raison, HTTP, objets lus /
  annoncés, pages, octets, latence, plafond), exclusions comptées
  (`inactive`, `outsideBbox`, `naf`, `effectif`, `unplaced`, etc.).
- « Aucun blocage signalé : lecture complète » n’apparaît que si la réponse
  ne signale aucun blocage.

## Filtres NAF et effectif

- Sélecteur NAF alimenté par `GET /api/atlas/zone-referentials?name=naf`
  (732 catégories réelles, libellés lus à la source) avec recherche sur code
  ou libellé, sans recharger la liste.
- Sélecteur « tranche d’effectif » alimenté par
  `GET /api/atlas/zone-referentials?name=effectif` (16 tranches réelles, URL
  du référentiel dérivée du lien de l’OpenAPI, aucun code ni libellé écrit en
  dur).
- Application via `ATLAS_LIVE.setZoneFilters(id, { naf, effectif })` puis
  `GET /api/atlas/zone-flux` avec `naf` et `effectif` ; le filtre effectif est
  appliqué côté client sur les établissements lus (l’API amont ignore ce
  paramètre), et le panneau annonce clairement « Filtrage local de la liste »
  ainsi que le nombre d’objets retirés.
- Le filtre actif est affiché avec le code et son libellé source, ex.
  « Filtres appliqués : NAF 56.10A — Restauration traditionnelle · effectif
  NN — Unité non employeuse ».
- Les erreurs de référentiel sont visibles et chiffrées (HTTP, octets,
  latence, plafond), sans bloquer la liste.
- Correctif relevé en mesure réelle : `annee_tranche_effectif_salarie` est
  désormais ignorée au profit de `tranche_effectif_salarie` (avant correctif,
  un code « 2024 » remontait à la place de « 03 »/« NN »).

## Export CSV

- Bouton « Exporter la liste affichée (CSV) » : colonnes réelles de la liste
  (mêmes colonnes que le tableau), échappement RFC 4180 (guillemets doublés,
  champs contenant `,`, `"`, CR/LF entourés de guillemets), BOM UTF-8 pour
  tableur, fins de ligne CRLF, nom daté
  `atlas-zone-<layer>-AAAAMMJJ-HHMM.csv`.
- Aucune dépendance : `Blob` + `URL.createObjectURL` et `toCsv`/`csvEscape`
  testés en VM.
- Cas particulier : le panneau n’exporte que la liste filtrée affichée, pas
  les lignes exclues ni les fiches non chargées.

## Plan de tournée

- Sélection depuis la liste (cases à cocher) ou sur la carte : le bouton
  « Choisir sur la carte » active le mode, le clic carte est capté par
  `ATLAS_ZONE_RESULTS.onMapPick(hit)` via `app.js` ; seuls les objets de
  géométrie `point` sont retenus.
- Ordre de passage calculé par proximité géographique réelle (haversine,
  plus proche voisin depuis le premier point sélectionné), puis appel réel
  `GET /api/atlas/zone-travel?points=lon,lat;…` (matrice distances/durées
  par paires).
- Plafond actuel : **6 points** (`MAX_TOUR_POINTS`). Au-delà, la tournée
  n’est pas silencieusement tronquée : le nombre sélectionné et le maximum
  sont affichés et chiffrés (ex. « Plafond de tournée dépassé : 7 points
  sélectionnés pour 6 maximum »), aucun appel matrice n’est fait au-delà du
  plafond.
- Distances et durées totales affichées depuis la matrice réelle, avec le
  détail par jambe ; source et base de calcul (haversine) citées.

## Calibrage RH

- Bloc « Calibrage RH simple » : chargement à la demande de la couche
  population (`ATLAS_ZONE_FLUX.read('fr-population-communes', …)`) et calcul
  de la population cumulée des communes de la zone, du nombre de communes
  avec valeur, du millésime et de la mesure source, avec le détail par
  commune.
- Côté entreprises : établissements visibles, taux de renseignement de la
  tranche d’effectif, décompte par tranche avec libellés sources ; aucune
  extrapolation (les tranches sont des intervalles, pas un nombre de
  salariés), mention explicite « Aucune extrapolation ».
- Aucune commune ou valeur n’est inventée : les communes absentes restent
  signalées dans les blocages.

## Mesures des appels déclenchés (16 décembre 2026, cache vidé)

Mesurées via les routes réelles (`zoneReferentialsRoute`, `zoneFluxRoute`,
`zoneTravelRoute`) avec `fetch` réel, sans serveur local ni navigateur.

| Appel déclenché par le panneau / la tournée | Réponse | Objets | Lus / annoncés | Pages | Octets données | Latence cumulée | Temps réel | Taille réponse |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `zone-referentials?name=naf` | 200 | 732 catégories | — | 1 | 49 348 | 1 600 ms | 1 645 ms | 55 837 o |
| `zone-referentials?name=effectif` | 200 | 16 tranches | — | 1 | 689 | 120 ms | 1 230 ms | 1 372 o |
| `zone-flux?layer=entreprises…&naf=56.10A` | 200 | 2 | 4 / 4 | 1 | 15 637 | 209 ms | 215 ms | 5 239 o |
| même zone + `effectif=11` | 200 | 0 (2 exclus par effectif) | 4 / 4 | 1 | — | — | 179 ms | — |
| même zone + `effectif=NN` | 200 | 1 (1 exclu par effectif) | 4 / 4 | 1 | — | — | 183 ms | — |
| `zone-flux?layer=population…` | 200 | 9 communes | 9 / 9 | 9 | 7 649 | 1 798 ms | 5 874 ms | 9 227 o |
| `zone-travel?points=…` (3 points, 6 paires) | 200 | 6 paires | — | 6 | 74 004 | 2 953 ms | 4 694 ms | 1 319 o |
| `zone-flux?layer=permis…` (zone dense, 9 communes) | 200 | 8 localisés | 151 / 151 | 18 | 732 471 | 91 231 ms | 71 516 ms | 48 264 o |

Précisions :

- Entreprises : la zone Bordeaux `-0.5785,44.8375,-0.5775,44.8385` avec NAF
  `56.10A` retourne 2 établissements actifs (2 inactifs exclus) ; les codes
  d’effectif réels lus sont `03` et `NN`. Le filtre `effectif=NN` retourne 1
  objet et compte 1 exclusion.
- Population : 9 communes du sud-Gironde, millésime 2023, mesure `PMUN`,
  total 2 900 habitants (136 + 286 + 134 + 230 + 923 + 539 + 62 + 408 + 182).
- Matrice 3 points : 6 paires, distances par paire de 1 779,9 m à 3 572,9 m,
  durées de 425,1 s à 798,7 s.
- Permis dense : 141 adresses uniques géocodées par lots de 8, cache 24 h,
  plafond 500 non atteint (`geocoding.requests=141`, `limit=500`,
  `concurrency=8`) ; 6 adresses non géocodées et 137 points hors bbox,
  blocage « Permis non localisés dans la bbox » avec 143 comptés.

## Tests et vérifications

- `tests/atlas-etape12-zone-results.test.mjs` : 8 tests — référentiel
  effectif (URL OpenAPI GitHub blob → raw, catégories, route, cache, panne
  503 chiffrée), permis dense >100 (déduplication 11 adresses uniques pour 105
  autorisations, lots de 8, cache 24 h, plafond explicite 30 sans appel),
  HTTP 400 « Failed parsing query » compté non géocodé, cache 24 h (2 h
  conservé, 25 h expiré), panneau VM complet (preuve, filtres, recherche NAF,
  CSV échappé daté, tournée et ordre réel, plafond 6, carte, RH, zone vide,
  plafond de géocodage, zones nbval, erreurs de référentiel), fonctions pures,
  intégration front.
- Suite de régression étape 9–12 + Worker/HTTP + régressions : **102/102
  verts** (≈32 s), dont **300 tirages nbval inchangés** (étape 11).
- `npm run lint:atlas` : OK, 19 scripts navigateur.
- `npm run check:boundaries` : OK (1 512 modules, 93 entrées portables).
- `npm run build` : OK (avertissement préexistant `readAt` dupliqué dans
  `server/providers/worldFeeds.js:511`).
- `node --test mcp/sextant-3d/*.test.mjs` : **46/46 verts**.
- `node mcp/sextant-3d/apprentissages-index.mjs --check` : index à jour.

## Limites et honnêteté

- Aucun navigateur n’a été ouvert pour cette étape : le panneau, ses styles
  et le clic carte sont vérifiés par tests VM et tests d’intégration front
  statiques, pas visuellement. À contrôler dans un navigateur : rendu du
  panneau, défilement, responsive et sélection carte.
- Le plafond de 6 points reste en place pour la tournée ; il est dit et
  chiffré, jamais tronqué en silence.
- Le plafond de géocodage reste 500 adresses uniques par zone ; au-delà, un
  blocage chiffré est affiché sans lecture partielle silencieuse.
- 6 adresses sur 141 ne sont pas géocodées dans la zone dense ; 137 permis
  géocodés tombent hors bbox et sont comptés dans le blocage.
- La matrice appelle les paires une à une (pas de table OSRM branchée) ;
  les temps restent réels mais le coût croît avec le nombre de points.

## Étape 13 — rendu, précision et débit (16 décembre 2026)

### Ce qui est dessiné et comment

- **Entreprises** (`fr-entreprises`) : points ronds orange `rgba(255,186,107,.9)`
  (rayon 3,2 px), légende « points », unité `établissements`, échelle masquée
  (la couleur de couche suffit).
- **Population** (`fr-population-communes`) : cercles proportionnels à la
  population, rayon `16 × sqrt(population / population_max)` borné à 3–16 px
  (adapté au zoom), couleur `rgba(180,196,255,.9)`, contour clair ; la légende
  affiche l’unité `habitants`, le min/max réels de la zone et le total.
- **Permis** (`fr-permis-construire`) : points carrés roses
  `rgba(242,143,183,.9)` (4,4 px), légende « points », unité
  `autorisations`, avec taux de localisation et méthode dans la note.
- **Mixed** : les points du rendu `mixed` (Géorisques) utilisent la couleur de
  la couche, sont dessinés et indexés pour le clic comme les polygones ; le
  test VM clique un point mixed et vérifie le hit-test.
- Pastilles de la liste des couches : `refreshTray` lit la couleur réelle de
  la couche (`ATLAS_ZONE_FLUX.color`, `ATLAS_WFS_FLUX.color`,
  `ATLAS_OPEN_BASES.color`) au lieu d’un swatch unique.
- Le système de légendes (`cartography-controls.js`) lit `live.color` et
  masque la plage quand `live.scale === false`.
- `surfacePoints` et `api.style(id)` exposent la population comme valeur
  (habitants) et le marqueur de rendu.

### Permis : localisation exacte par méthode

- Ordre de résolution : coordonnées publiées par la source
  (`coordinatesOf`, y compris `coordonneesexistants`) → index d’adresses BAN
  limité à la bbox via le WFS data.geopf.fr (aucun téléchargement global,
  max 10 000 objets / 8 pages / 16 Mo, blocages chiffrés dans
  `localization.banIndex`) → Cadastre Etalab par commune : parcelle du dossier
  (`SEC_CADASTRE1/2` + `NUM_CADASTRE1/2`) puis lieu-dit par nom normalisé
  exact, point intérieur au polygone (jamais le centre de la commune) →
  géocodage par lots de 8 (déduplication, cache 24 h, plafond 500 **adresses
  uniques restantes**).
- Lieux-dits : extraction `ADR_LIEUDIT_TER` / `ADR_*.LIEU*` ajoutée dans
  l’adresse et dans les clés de rapprochement normalisées (accents, casse,
  ponctuation) numéro + voie/lieu-dit + code postal/commune.
- Une adresse précise dont le géocodage retombe sur le centre de la commune
  (`type=municipality`) n’est pas posée : elle est comptée
  `coarseGeocode` / `nonLocalizedReasons.coarseGeocode`, avec un titre explicite
  « retombée centre de commune, non retenue ». Plus de retombée silencieuse
  au centre.
- Preuve et panneau exposent `localisation localisés/total (taux) ·
  source=… · BAN=… · cadastre=… · géocodage=… · non localisés=… · hors bbox=… ·
  index BAN`. La colonne `methode_localisation` est prioritaire dans le
  tableau ; chaque non-localisé est compté dans `excluded` et dans le blocage
  chiffré. `localization.cadastre` expose communes, parcelles, lieux-dits,
  rapprochements, pages, octets, latence, source et erreur.
- Plafond dépassé : `ZoneFluxError` avant tout appel de géocodage, réponse
  `adresses_uniques=M · autorisations=N · maximum géocodable=500`, aucun
  géocodage partiel.

### Matrice OSRM `table`

- Candidats publics documentés : `router.project-osrm.org` puis
  `routing.openstreetmap.de/routed-car` (profil dérivé voiture/vélo/piéton).
  `GET {base}/table/v1/{profil}/{lon,lat;…}?annotations=distance,duration`.
- Réponse valide (`code=Ok`, matrices n×n finies) : `matrixMethod='osrm-table'`,
  1 seul appel, 0 appel itinéraire. Sinon repli sur les paires Géoplateforme
  (`matrixMethod='geopf-pairs'`) avec `tableAttempts` et `tableProbe`
  (HTTP, octets, latence) exposés dans la preuve.
- Régulation : 1 requête par seconde maximum par base OSRM (horloge et
  `sleep` injectables) ; plafond de **6 points** conservé, chiffré,
  `limit.maxPoints=6` renvoyé et affiché.

### Melodi (population)

- Régulation à **30 requêtes/minute** : intervalle minimal de 2 000 ms avant
  chaque requête Melodi (y compris essais de préfixes), horloge/`sleep`
  injectables ; aucun rafale. `melodi { minIntervalMs: 2000,
  maxRequestsPerMinute: 30, requests }` exposé et affiché dans la preuve.
- Commune manquante ou champ absent : même comportement qu’avant (blocage
  chiffré, aucune invention).

### Mesures live du 16 décembre 2026 (cache vidé, `fetch` réel)

| Couche / appel | Objets | Lus / annoncés | Pages | Octets données | Latence source | Temps réel | Détail |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `entreprises` Bordeaux NAF `56.10A` | 2 | 4 / 4 | 1 | 15 637 | 815 ms | 7 453 ms | NAF « Restauration traditionnelle », 0 blocage |
| `population` 9 communes sud-Gironde | 9 | 9 / 9 | 9 | 7 649 | 1 854 ms | 20 099 ms | millésime 2023, 2 900 hab., 9 requêtes Melodi espacées de 2 s |
| `travel` matrice 3 points (6 paires) | 6 paires | — | 1 | 1 384 | 526 ms | 3 223 ms | `osrm-table`, 0 appel itinéraire, 1 tentative 200 |
| `permis` zone dense `[0,44.75,0.03,44.78]` (étape 14) | 7 placés | 151 / 151 | 35 | 9 199 528 | 70 316 ms | 71 807 ms | localisés 149/151 (98,68 %) · source=0, BAN=0, cadastre=124, géocodage=25 · non localisés 2 = 2 non géocodées + 0 retombée centre · hors bbox 142 · cadastre 9 communes / 12 067 parcelles / 654 lieux-dits / 124 rapprochements / 16 pages / 8 499 316 o / 5 707 ms · index BAN 47 adresses / 32 620 o / 797 ms · plafond 500 non atteint |

### Tests et vérifications étape 14

- `tests/atlas-etape13-zone-business.test.mjs` (7 tests) : parcelle
  cadastrale + lieu-dit, point intérieur, aucun géocodage quand le cadastre
  localise ; tests étape 13 conservés.
- `tests/atlas-etape11-zone-business.test.mjs` : référentiel NAF 732
  catégories depuis la source vivante, test « toutes sources en échec » avec
  blocage nommé et chiffré ; flux réels verts.
- `tests/atlas-receipts.test.mjs` : copie des modules importés (dont
  `atlas-wfs-zone.mjs`, `atlas-zone-flux.mjs`, `wfsFlux.js`, `zoneFlux.js`,
  `zoneDiscovery.js`, `zoneBusiness.js`) ; **1/1 vert**.
- `server/providers/worldFeeds.js` : doublon `readAt` supprimé, plus
  d’avertissement au build.
- `npm test` complet vert, `npm run lint:atlas` OK (19 scripts),
  `npm run check:boundaries` OK, `npm run build` OK,
  `node --test mcp/sextant-3d/*.test.mjs` **46/46 verts**, index des
  apprentissages à jour.

### Blocages chiffrés restants (zone dense)

- 151 autorisations lues, 7 placées dans la bbox ; 144 comptées non placées :
  142 hors bbox, 2 non géocodées (Ruch `ZO 298` adresse `.` et `ZO 302`
  `LOT 2` : parcelles absentes du Cadastre Etalab, aucun lieu-dit
  correspondant, géocodage introuvable). Aucune invention de point.
- Cadastre Etalab : 9 communes, 12 067 parcelles, 654 lieux-dits, 124
  rapprochements, 16 pages, 8 499 316 o, 5 707 ms ; les 13 autres
  non-localisés de l’étape 13 sont localisés par parcelle (dont 11 hors bbox,
  2 dans la bbox).
- Index BAN bbox : 47 adresses lues (1 page, 32 620 o, 797 ms), 0
  rapprochement dans cette zone ; le mécanisme reste opérationnel.
- Plafond géocodage 500 adresses uniques non atteint ; au-delà, blocage
  explicite avant appel.
- Plafond matrice 6 points conservé et affiché ; 3 points mesurés.

### Reste à faire

- Ouvrir l’écran dans un vrai navigateur pour voir le rendu réel des points,
  cercles proportionnels, légendes et clics : étapes 13 et 14 vérifiées par
  tests VM et mesures live, pas visuellement.
- Deux parcelles de Ruch (`ZO 298`, `ZO 302`) absentes du Cadastre Etalab et
  sans lieu-dit correspondant restent non localisées ; une source
  complémentaire (BAN lieux-dits locale, cadastre DGFiP) pourrait les couvrir
  plus tard.
- Le plafond de 6 points de la tournée reste en place ; une instance OSRM
  dédiée ou un quota négocié permettrait de l’augmenter proprement.
- Pas de publication du site par l’assistant.

## Étape 18 — blocages levés (17 décembre 2026)

- **Entreprises** : retry 429/5xx et repli OpenAPI `/search` par commune. Mesure
  Bordeaux `-0.5785,44.8375,-0.5775,44.8385`, NAF `56.10A` : 2 objets, 4 lus
  / 4, 1 page, 15 637 o, 0 blocage ; le repli reste disponible si 429.
- **Permis dense** `0.0,44.75,0.03,44.78` : CSV filtré
  `millesime=2026-11&COMM=eq:{code}` prioritaire. 151 lus / 151, 35 pages,
  7 placés dans la bbox, 151/151 localisés (cadastre 124, géocodage 2,
  dérivés 25), 0 non localisé. Les 144 autres sont hors bbox.
- **Ruch** : les deux permis sans parcelle (`ZO 298`, `ZO 302`) sont posés au
  centre de commune, marqués `derived`/`derivedMethod: "commune-center"` avec
  `positionBasis` ; aucun écart.
- **Plafonds** : tournée/matrice 50 points, géocodage 5 000 adresses. Au-delà,
  blocage chiffré avant tout appel (`limit.maxPoints=50`,
  `limit.maxGeocode=5000`).
- **Lieux-dits ruraux** : un lieu-dit sans géocodage ni BAN est posé au centre
  de commune (dérivé dit) ; une adresse précise de rue qui retombe au centre
  reste refusée et comptée `coarseGeocode`.
