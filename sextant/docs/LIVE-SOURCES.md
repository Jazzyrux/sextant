# Sources live branchées

Ce document décrit les flux temps réel ajoutés au catalogue de couches. Ils ne
remplacent pas les providers historiques : ils vivent dans `src/live/`, sont
enregistrés dans `LAYER_STATE_REGISTRY` et construits par
`src/layers/liveSources/`.

Chaque couche est paramétrable seule : sa ligne porte un bouton de
représentation et, en chaleur, le sélecteur de la mesure qu'elle publie
(« Couverture nuageuse » pour SMHI, « Niveau d'eau » pour IMGW). Le sélecteur
global reste une action de masse. Deux couches peuvent donc peindre deux champs
différents en même temps : la légende s'intitule alors « Chaleur par mesure » et
donne une ligne par famille et par mesure, avec son effectif, plutôt qu'un
en-tête qui ne décrirait que la moitié du champ ; une phrase précise combien de
points sont en chaleur sur combien sont dessinés.

La mesure par couche voyage avec la couche. L'état de couches (stockage local
et lien de partage) porte, pour chaque couche qui en a une, sa représentation et
son champ : le paramètre `lm` du lien s'écrit `jeton.mode.champ` par couche, le
mode valant `h` (chaleur) ou `p` (points), séparés par des virgules, et son
équivalent stocké est la carte `d` du JSON. Un lien qui n'a pas de `lm`
(anciens liens) reste valide et restaure la représentation par défaut ; un
champ que la grammaire ne peut pas écrire est ignoré pour cette couche seulement,
et un champ que la source ne publie plus retombe sur la mesure par défaut au
premier rendu. Le contrôle de ligne, la mesure globale, la restauration et le
lien passent tous par `setParams` du module de couche, donc une seule voie
d'écriture alimente `setHeatMeasure`.

## Ce qui est branché

| Élément | Fichier |
|---|---|
| Registre des flux (1 135 lignes) | `src/live/sources.json` |
| Capteurs citoyens (12 712 boîtes, graine compacte) | `src/live/citizenSensors.json` |
| Import reproductible de la graine | `scripts/ingest-opensensemap.mjs` |
| Projection et validation | `src/live/registry.mjs` |
| Protocoles, cadence, clé | `src/live/protocols.mjs` |
| Collecte HTTP / GeoJSON / SSE / WS / MQTT / GTFS-RT / GBFS / openSenseMap | `src/live/adapters.mjs` |
| Couche conforme au cycle de vie | `src/live/layer.mjs` |
| Construction des 42 couches (13 847 sources) | `src/layers/liveSources/index.js` |
| Jetons permanents | `src/data/layerStateTokenReservations.json` + `LAYER_STATE_REGISTRY` |
| Audit réel | `scripts/live-sources-audit.mjs` (`npm run live:audit`) |
| Démonstration réelle | `scripts/live-sources-demo.mjs` (`npm run live:demo`) |

**1 133 flux confirmés** : chacun a répondu en 2xx, en `101 Switching
Protocols` (WebSocket ou MQTT-over-WSS) et, pour les lots 2 et 3, a rendu au
moins un objet lors d'une collecte réelle passée par `collectSnapshot` du dépôt
le 2 décembre 2026 (`probe.items` et `probe.located` datent cette collecte).
Chaque ligne porte un jeton alloué dans l'ordre de l'allocateur du dépôt, de
`03` à `vv`, sans collision ni réutilisation d'un jeton retiré. 243 932 objets
géolocalisés ont été ramenés par la sonde de collecte.

Les compteurs se déduisent l'un de l'autre : `src/live/sources.json` porte
**1 135 lignes** = 1 133 flux confirmés uniques + 2 refus documentés ; deux entrées
Mobility Database décrivaient le même endpoint Community Transit et ont été
fusionnées sur la ligne jumelle (leurs jetons restent résolus vers la couche).
Les flux sont
regroupés par nature : **42 couches** au catalogue (35 autonomes + 7 couches-monde
que sont le vélo en libre-service, les positions, les retards, les alertes, les
capteurs citoyens, les séismes/alertes JMA et le réseau WIS2), sur **142 couches**
au total (100 de base + 42 live). Le registre porte **81 entrées** ; le ledger
garde **1 181 jetons**, dont les 1 096
jetons par opérateur désormais retirés du panneau mais jamais réattribués.

**12 712 capteurs citoyens** s'ajoutent à ce catalogue : les boîtes publiques
openSenseMap (API sans clé) sont importées une fois par
`scripts/ingest-opensensemap.mjs` dans la graine compacte
`src/live/citizenSensors.json` (identifiant, nom, latitude, longitude). Tous les
autres champs (id `osem-<boxId>`, URL, famille, protocole, groupe, sonde) sont
dérivés par `src/live/registry.mjs` ; aucun identifiant n'est écrit en dur. Ils
forment la couche monde `live-air-sensors` (échantillon tournant de 60 boîtes,
cadence 5 min) et portent le total servi par l'application à **13 847 sources
live** (`LIVE_SOURCES.length`). L'explorateur « SOURCES LIVE » liste les 12 712
capteurs, cherche sur l'ensemble du jeu en mémoire et charge la boîte
sélectionnée via `fetchOsem`.

Trois lots :

- **42 flux thématiques** (météo, hydrologie, trafic, AIS, alertes, SSE,
  MQTT, GTFS-RT d'opérateurs européens) — `src/live/sources.json` d'origine.
- **215 flux GTFS-RT d'opérateurs** issus du catalogue Mobility Database :
  683 URL sans clé sondées, 577 réponses exploitables, regroupées par
  opérateur (une couche par opérateur, véhicules prioritaires sur retards et
  alertes). Les flux qui ne répondent qu'en `http://` restent hors couches
  (doctrine https) ou sont promus après un essai `https://` réussi, et sont
  documentés dans `BRANCHEMENT.md`.
- **878 flux supplémentaires** validés par collecte réelle le même jour :
  **672 systèmes GBFS** (vélos en libre-service, découverte `gbfs.json` →
  `station_information` + `station_status`, 15 923 stations géolocalisées pour
  Hello Cycling, 13 292 pour Voi Paris) et **206 flux GTFS-RT** restants
  (une couche par flux, `VehiclePosition`, `TripUpdate` ou `Alert`).

Deux lignes restent **documentées, non branchées** parce qu'elles refusent
l'accès sans compte : `aisstream` (WebSocket, clé gratuite) et `openaq` (401).
Elles restent dans `src/live/sources.json` avec leur refus observé ; aucune
couche vide n'est créée pour elles.

## Contrat de couche

`createLiveLayer(entry)` rend exactement ce que `src/data/lifecycle.js` pilote :

| Membre | Rôle |
|---|---|
| `id`, `name`, `icon`, `source` | identité dans le panneau et les liens de partage |
| `updateInterval`, `refreshInterval` | cadence issue du registre (`temps réel` → 15 s) |
| `init(viewer, { signal })` | une seule initialisation, refusée ensuite |
| `enable()` / `disable()` | visibilité ; une couche désactivée ne fait aucune requête |
| `update(viewer, { signal })` | rafraîchissement piloté par le manager, jamais par un timer interne |
| `getStats()` | `count` (points tracés), `features` (total collecté), `rendered`, `truncated`, `lastUpdate`, `lastError`, `source`, `protocol` |
| `destroy()` | libère l'instantané et le viewer |

Un échec réseau ne rejette pas `update` : il est conservé dans `lastError` et
visible dans `getStats()`, pour qu'un flux indisponible ne fasse pas tomber la
voie de rafraîchissement des autres couches.

## Rendu sur le globe

Chaque couche live possède son `CustomDataSource` (`viewer.dataSources.getByName(id)`).
À l'activation, les features collectées deviennent des points ancrés au sol,
colorés selon la famille de catalogue (`src/live/render.mjs`) ; chaque point
porte un `gevLabelModel` (titre et jusqu'à quatre détails) pour le readout.
`disable()` masque la source et vide ses entités, `destroy()` la retire : une
réactivation repart d'une source vide, sans accumulation ni doublon. Le rendu
est borné à 4 000 points par couche (`LIVE_RENDER_LIMIT`) ; au-delà, `truncated`
le signale et `count` reste le nombre de points réellement tracés, `features` le
total collecté.

Chaque couche se présente de la même façon : un glyphe et une couleur par
famille, un compteur de points tracés, une cadence et un interrupteur dans
l'onglet « Couches » du panneau, et une carte identique pour une source
sélectionnée (identité, famille, protocole, région, cadence, mesures d'une
boîte openSenseMap, actions « Voir sur le globe » et activer la couche). Les
compteurs du haut suivent le registre et le globe en direct : sources,
couches, couches actives et points tracés.

Les mesures météo viennent de stations réelles : SMHI publie un document par
paramètre (température, précipitations horaires, couverture nuageuse en octas),
que l'adaptateur `smhi-stations` joint sur la clé de station. Les octas sont
convertis en pourcentage et exposés avec leur unité, comme les autres champs,
sans quoi la couche ne dessinait aucun point (l'ancienne URL pointait le
document de version, sans station). La couverture nuageuse suédoise sert de
terrain d'essai : le sélecteur propose 183 températures, 136 précipitations et
94 couvertures nuageuses, et choisir l'une d'elles remplace la densité par ce
champ.

La vue chaleur ne se limite pas à la densité : le sélecteur « Mesure de la
chaleur » propose chaque champ numérique publié par les couches tracées
(capacité et vélos disponibles d'un système de vélos, niveau d'eau d'une
station hydrologique, couverture nuageuse ou précipitations d'une station
météo, valeur et unité d'un capteur). Chaque point est alors dessiné selon sa
valeur : halo plus petit et plus transparent pour les valeurs basses, plus
large et plus dense pour les hautes, sur une échelle min–max calculée sur les
points réellement tracés. Les stations qui ne publient pas la mesure choisie
disparaissent du champ, et le compteur Points suit ce qui est dessiné. La
légende prend le nom de la mesure, son effectif et ses bornes avec leur unité.

La légende liste jusqu'à quatre familles (pastille de couleur, nom tronqué
proprement, effectif en infobulle) et se limite en hauteur ; au-delà, un
compteur « +N ». Sur mobile elle remonte au-dessus du dock et s'efface quand
la fiche de clic est ouverte, pour ne jamais se superposer aux contrôles.

La fiche de clic fonctionne aussi pour une couche groupée (Vélos en
libre-service, capteurs citoyens, GTFS-RT) : l'identité du point vient du
membre qui l'a publié, la couche, la famille, la région et la cadence du
groupe. Sur un écran étroit elle devient une feuille ancrée en bas, largeur
bornée, contenu défilant, sans débordement horizontal.

La vue chaleur affiche sa propre légende (échelle transparent → couleur,
« Faible » à « Forte », nombre de points et familles superposées) en bas à
droite du globe, au-dessus du dock : elle n'apparaît qu'en mode chaleur et
disparaît dès le retour aux points. Les halos gardent un rayon fixe en pixels
(même champ à l'échelle ville qu'à l'échelle pays) ; une courbe de distance
les faisait couvrir tout l'écran au plus près.

Un clic sur un point du globe ouvre la fiche de la source — la même
grammaire que la carte du panneau : glyphe et couleur de famille, identité du
point, couche, famille, région, cadence, mesures publiées, action « Centrer ».
Elle se ferme avec Échap, avec le bouton ×, ou par un clic extérieur ; le
sondage générique de l'application s'efface devant elle pour ne pas empiler
deux cartes. La sélection prend le point du dessus (`drillPick`), donc deux
points superposés donnent toujours la même fiche.

Le bandeau de compteurs porte une fraîcheur par famille : âge de la donnée la
plus récente de chaque famille active, avec son glyphe, son nom court et son
effectif en infobulle.

Deux représentations sont disponibles pour toutes les couches : les points
exacts, ou un champ de densité (« Chaleur ») qui dessine des halos additifs à
la place des disques — même jeu de données, même budget de points, aucune
géométrie ancrée au sol à reconstruire. Le bouton global bascule les 42
couches, et chaque ligne de l'onglet « Couches » garde son propre choix.

Trois filtres se composent avec la recherche : famille, protocole et
« Dessinées » (seules les sources dont la couche pose des points sur le globe).

Le panneau `SOURCES LIVE` liste l'intégralité du registre — 13 847 sources,
capteurs citoyens compris — avec une recherche sur le nom, l'identifiant, la
famille, la couche ou l'URL. Le bouton « Tout afficher sur le globe » active
les 42 couches live d'un coup, par petits lots pour ne pas saturer le réseau ;
pendant cette vue d'ensemble la cadence de rafraîchissement est abaissée à
5 min par couche (la cadence du catalogue revient au masquage), sans quoi
42 collecteurs simultanés font chuter la boucle de rendu. Le plafond de points
par couche suit aussi le nombre de couches visibles (4 000 seul, 1 000 au-delà
de 8, 400 au-delà de 20).

Les formes de coordonnées publiées par les portails sont lues par l'adaptateur
partagé, pas par des cas par couche : `lat`/`latitude`, colonnes préfixées
(`station_latitude`), objets imbriqués (`location`, `position`), géométries
`coordinates`, chaîne `point` au format `[lon,lat]` (TfL), tableaux à ligne
d'en-tête (KiWIS), et les deux dialectes documentés des API NEA Singapour
(`metadata.stations` + `items[].readings`) et USGS géomagnétique
(`metadata.intermagnet.imo.coordinates` + séries).

Cinq flux collectent des enregistrements mais ne publient aucune coordonnée ;
ils restent des couches honnêtes à 0 point, et la raison est explicite :

| Couche | Pourquoi aucun point |
|---|---|
| `cbp-border-wait` | files d'attente par port (`port_number`), aucune latitude/longitude dans `bwtnew` |
| `cdec-reservoirs` | séries de stocks par station (`stationId`), les coordonnées vivent dans une fiche station séparée |
| `celestrak` | éléments orbitaux TLE, pas de point au sol (la couche satellites propage les orbites) |
| `noaa-swpc-l1` | séries temporelles du vent solaire, sans géolocalisation |
| `uk-ea-flood` | zones inondables décrites par une URL de polygone, pas par un point |

`live-wis2` reste vide pour une autre raison : le client MQTT n'est pas branché.

## Protocoles

| Protocole | Ce qui est collecté | Sortie |
|---|---|---|
| `http-json` | un GET borné par un délai | points ; une `FeatureCollection` est lue comme géométrie |
| `geojson` | idem, typé | points, centroïde pour les polygones |
| `http-text` | Atom, CAP, CSV, XML | texte remis à la couche |
| `gtfs-rt` | protobuf décodé sans dépendance | positions de véhicules, compteurs d'alertes |
| `gbfs` | découverte `gbfs.json` puis `station_information` + `station_status` | un point par station, vélos et bornes disponibles |
| `sse` | N messages bornés puis fermeture | événements JSON |
| `ws` | N trames puis fermeture (`WebSocket` natif) | messages |
| `mqtt` | abonnement court | **non branché** : le paquet `mqtt` n'est pas une dépendance du dépôt, l'adaptateur lève une erreur explicite |

## Sources sans clé

Les 42 couches branchées sont toutes accessibles sans compte, à l'exception des
deux brokers WMO qui utilisent le compte public `everyone` / `everyone`.
`LIVE_KEYLESS_SOURCES` (dans `services/starnet/agents/keylessSources.js`) expose
cette liste sous la même règle que les registres d'entreprises : une entrée
n'existe qu'avec un succès observé (`probe.ok`) et une licence nommée. Voir
[KEYLESS-SOURCES.md](KEYLESS-SOURCES.md#couches-live-sans-compte).

## Audit et promotion

```bash
npm run live:audit                      # sonde, écrit .gev/live-sources/audit.json
npm run live:audit -- --write           # met à jour src/live/sources.json
npm run live:demo                       # collecte réelle sur quatre couches
node --test src/live/*.test.mjs src/layers/liveSources/*.test.mjs
```

`--write` est la seule promotion possible : une ligne dont `probe.ok` passe à
`true` entre alors dans `createLiveSourceLayers()`. Le jeton doit être alloué
dans le même changement (`npm run layer-token:next`, puis le ledger), sinon
`finalizeRegistrations` refuse la couche non sérialisable.

## Libellés

Chaque couche confirmée a un libellé dans `src/ui/layerNames.js`, exigé par le
test qui veut un nom traduisible pour toute couche du catalogue. Ces libellés
sont les noms publiés par les flux, donc gardés en anglais et déclarés comme tels
pour les 13 locales dans `src/i18n/same-as-english.json` ; le contrôle i18n ne
signale ni chaîne manquante ni erreur du fait de ce lot. Traduire ces noms reste
un travail de localisation ouvert.

## Limites

- Un 2xx ne prouve pas que la donnée est fraîche ni que ses droits autorisent la
  redistribution ; `license` rapporte la licence déclarée par la source.
- Les 424 flux GTFS-RT et les 672 systèmes GBFS sont des flux d'exploitants :
  leur disponibilité varie (protobuf vide hors service, station fermée hors
  saison). Le champ `probe` date la vérification et la collecte, il ne garantit
  pas la fraîcheur une heure plus tard.
- Les 406 systèmes GBFS qui ont répondu sans station géolocalisée n'ont pas été
  promus : une couche vide n'est pas une source live.
- Les protocoles poussés sont échantillonnés, pas consommés en continu : la
  reconnexion longue et le dédoublonnage restent à écrire si un flux devient
  critique.
- Le rendu est volontairement générique : points colorés par famille, sans
  sélection ni carte de détail propre à chaque couche. Les flux sans coordonnée
  (tableau ci-dessus) restent à 0 point tant qu'un adaptateur ne rejoint pas leur
  catalogue de géolocalisation.
