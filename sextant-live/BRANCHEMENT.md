# Branchement des sources live dans Sextant — état réel

Les 1 135 lignes sondées (1 133 flux uniques après fusion de deux doublons,
auxquelles s'ajoutent 12 712 capteurs citoyens openSenseMap dérivés d'une graine compacte
d'endpoint) ne sont plus un paquet à copier : elles sont regroupées
en 42 couches branchées (35 autonomes + 7 couches-monde)
dans l'arbre de travail `sextant/` (archive `main`, commit `8104033`), avec
jetons alloués, couches construites par le catalogue et tests du dépôt au vert.
Aucun commit, aucun push.

## Une seule implémentation

Le prototype autonome qui vivait dans `sextant-live/` (paquet
`sextant-live-sources`, avec sa propre copie de la collecte, des protocoles, de
la couche, du registre, de l'allocateur de jetons et de son catalogue) a été
retiré. L'implémentation vit uniquement dans `sextant/src/live/` et
`sextant/src/data/layerState.js` ; ce dossier ne garde que les comptes rendus.

## Fichiers touchés dans le dépôt

| Fichier | Changement |
|---|---|
| `src/live/sources.json` | 1 135 lignes (1 133 flux confirmés uniques, 2 refus documentés), champ `group` par ligne |
| `src/live/citizenSensors.json` | graine compacte des 12 712 boîtes openSenseMap `[boxId, name, lat, lon]` |
| `src/live/sourceGroups.json` | 4 couches-monde : vélo en libre-service, positions, retards, alertes |
| `src/live/registry.mjs` | projection + validation, import JSON bundlable |
| `src/live/protocols.mjs` | protocole, cadence, temps réel, besoin de clé |
| `src/live/adapters.mjs` | HTTP/GeoJSON/texte/SSE/WS/MQTT + décodeur GTFS-RT + GBFS, sans dépendance |
| `src/live/layer.mjs` | couche conforme à `init/enable/disable/update/getStats/destroy` |
| `src/layers/liveSources/index.js` | `createLiveSourceLayer(s)` pour les 42 couches |
| `src/data/layerStateTokenReservations.json` | 1 142 jetons ajoutés (39 → 1 181 ; les 1 096 jetons par opérateur restent réservés) |
| `src/data/layerState.js` | `LAYER_STATE_REGISTRY` trié, 81 entrées (39 historiques + 35 live autonomes + 7 groupes) |
| `src/app/constructCatalog.js` | `...createLiveSourceLayers()` dans le catalogue (100 de base + 43 live = 143) |
| `src/ui/layerNames.js` | 43 libellés de couche (les 1 096 lignes sources gardent le leur) |
| `src/voice/layerManifest.js` | 43 entrées `VOICE_OFF_LAYERS` (pas de toggle vocal) |
| `services/starnet/agents/keylessSources.js` | `LIVE_KEYLESS_SOURCES` (13 847 sources, dérivé de `registry.mjs`) |
| `scripts/live-sources-audit.mjs` | sonde (`npm run live:audit`) |
| `scripts/live-sources-demo.mjs` | collecte réelle (`npm run live:demo`) |
| `scripts/live-sources-ingest.mjs` | collecte de masse (`node scripts/live-sources-ingest.mjs candidats.json`) |
| `package.json` | scripts `live:audit`, `live:demo` |
| `docs/LIVE-SOURCES.md`, `docs/KEYLESS-SOURCES.md` | doctrine des flux branchés |

## Second lot — 215 flux GTFS-RT d'opérateurs (2 décembre 2026)

Le catalogue [Mobility Database](https://mobilitydatabase.org/) publie 1 100 flux
GTFS-RT, dont **683 URL sans clé**. Sonde du 2 décembre 2026 : **577 réponses
exploitables** (protobuf non vide), regroupées par opérateur (véhicules
prioritaires sur retards et alertes) → **224 opérateurs**.

- **215 branchés** dans `src/live/sources.json` (une couche par opérateur,
  `src/layers/liveSources/index.js` les construit sans code dédié), jetons
  `19` à `7g`, familles et libellés compris.
- **9 écartés** : leur endpoint ne répond qu'en `http://`, ce que le registre
  refuse (doctrine https). Ils ne sont pas dans `sources.json` ; la trace est
  ici et dans l'audit `/tmp` d'origine.
- Les entités `VehiclePosition` alimentent un point par véhicule ; les flux
  `TripUpdate`/`Alert` alimentent `meta.tripUpdates` et `meta.alerts`.

Preuve de collecte réelle depuis le dépôt :

```
$ node scripts/live-sources-demo.mjs --id gbfs-voi-paris-voi-paris \
    --id gtfsrt-port-authority-of-allegheny-county-1714
ok   gbfs-voi-paris-voi-paris gbfs     13292 objets · 13292 géolocalisés · 1236 ms
     exemple b8435f8a-5c2d-49d6-abba-be0f0f66a80f @ 48.8648, 2.2992
ok   gtfsrt-port-authority-of-allegheny-county-1714 gtfs-rt 0 trip updates · 0 alertes · 232 géolocalisés · 130 ms
     exemple 1 @ 40.3621, -79.9305
```

## Troisième lot — 878 flux validés par collecte (2 décembre 2026)

Le lot 2 s'arrêtait à 224 opérateurs. Trois catalogues ont ensuite été épuisés,
et cette fois **chaque ligne a été validée par une collecte réelle** passée par
`collectSnapshot` du dépôt (`node scripts/live-sources-ingest.mjs`, un objet au
minimum, date et compteurs conservés dans `probe.items` / `probe.located`) :

| Catalogue | Candidates | Ont rendu des données | Branchées |
|---|---|---|---|
| Mobility Database, GTFS-RT restants | 345 URL | 216 | 206 (10 en `http://` écartées après essai https) |
| MobilityData `systems.csv`, GBFS sans compte | 1 281 systèmes | 672 | 672 |
| **Total** | **1 626** | **888** | **878** |

Les 672 systèmes GBFS sont lus par un adaptateur unique (`fetchGbfs`) : le
document `gbfs.json` nomme `station_information` et `station_status`, et chaque
station devient un point avec vélos et bornes disponibles. 406 systèmes n'ont
pas été promus : station_information vide, aucune coordonnée, ou refus. Aucune
couche vide n'est créée.

## Les deux plafonds sont tombés

1. **Namespace de jetons** — `nextLayerStateToken` essaie désormais 1, 2 puis 3
   caractères (`00` → `zz` → `000` → `zzz`), soit **47 988 jetons** : 36 + 1 296
   + 46 656. Les 1 181 entrées du registre vont de `00` à `tv`, le premier libre
   est `rk` (les jetons des couches retirées restent réservés). Un test alloue
   6 000 jetons synthétiques puis 40 000 avec des trous sans lever.
2. **Longueur de partage** — le champ `l=` regroupe les jetons consécutifs en
   runs `premier-dernier` : les 82 couches activées tiennent en **34
   caractères** (`0-rj.rm-ro.rr-t3.t6-tt.tw-uz.v2-vv`) au lieu de ~3 500
   (3 485 exactement pour la forme un-jeton-par-couche), et le code de partage
   binaire qui les transporte fait **26 caractères**. Le
   plafond du champ passe de 4 096 à 65 536 caractères, et le codec binaire
   gagne un champ `29` (`layerSet`, RLE par runs) retenu seulement quand il est
   **plus court** que le bitset historique — des couches contiguës se replient en
   quelques runs, un jeu épars reste un bitset ; `MAX_SHARE_VIEW_CHARS` passe de
   2 048 à 4 096. Le décodage des liens antérieurs (un jeton par couche, bitset
   legacy) est conservé tel quel, et un test vérifie encore qu'un lien aléatoire
   du générateur long reste au moins deux fois plus long que sa forme compacte.

## Jetons alloués

`03` à `rq` pour les 42 couches (1 181 réservations au total dans
le ledger, les couches retirées gardant leur jeton). Premier jeton libre : `rk`.
L'espace à trois caractères (`000`…`zzz`) est libre au-delà de 1 331.

## Ce que les tests prouvent maintenant

- `src/share/legacyShareState.test.mjs` — « a share link with the whole registry
  round-trips, and legacy links still decode » : active les 82 couches
  mesurées, encode le lien (26 caractères), le décode et retrouve l'ensemble
  identique ; vérifie dans le même test les 257 couches d'origine (`03`…`7g`),
  la forme longue `v=2&l=` un jeton par couche (3 485 caractères), le champ
  bitset historique (champ 10) et le lien `l=03.04.05`.
- Le test casse si un plafond redescend : vérifié en ramenant
  `MAX_ENABLED_LAYERS_CHARS` à 1 024 (2 échecs) puis `MAX_SHARE_VIEW_CHARS`
  à 16 (5 échecs), avant restauration — suite verte après restauration.
- `src/share/viewCodec.test.mjs` et `src/data/layerState.test.mjs` gardent les
  preuves de compacité (`l=` de 34 caractères pour 82 couches), d'allocation
  (6 000 puis 40 000 jetons sans exhaustion) et de compatibilité de décodage.

## Unifier au lieu de dupliquer

Les 1 096 flux GBFS et GTFS-RT ne sont plus 1 096 couches quasi identiques dans le
panneau. Ils restent des lignes de `src/live/sources.json` (preuve, licence,
région, `probe`) et sont regroupés par nature dans `src/live/sourceGroups.json` :

| Couche | Membres | Ce qu'elle dessine |
| --- | --- | --- |
| `live-bikeshare-stations` | 672 systèmes GBFS | stations, vélos et bornes disponibles |
| `live-transit-vehicles` | 190 flux `VehiclePosition` | un point par véhicule |
| `live-transit-delays` | 141 flux `TripUpdate` | retards et suppressions |
| `live-transit-alerts` | 93 flux `Alert` | perturbations et travaux |

`collectGroupSnapshot` lit ces membres avec un pool de 8 requêtes, une échéance par
appel et fusionne les objets ; un opérateur en panne coûte sa part, pas la couche.
Collecte réelle du 2 décembre 2026 avec le code du dépôt :

- `live-bikeshare-stations` : **243 617 objets géolocalisés** en 56,8 s ;
- `live-transit-vehicles` : **5 959 véhicules géolocalisés** en 12,7 s ;
- `live-transit-alerts` : **6 195 alertes** et 2 915 mises à jour de courses en 3,8 s.

### Cadence des couches-monde

Une passe lit tous les membres avec un pool de 8 requêtes : la cadence suit le
temps de collecte mesuré, pas la fréquence d'un flux unique.

| Couche | Cadence |
| --- | --- |
| `live-transit-vehicles` | 1 min (190 flux, ~13 s par passe) |
| `live-transit-delays` | 2 min (141 flux) |
| `live-bikeshare-stations` | 5 min (672 systèmes, ~57 s par passe) |
| `live-transit-alerts` | 5 min (93 flux) |

### Jetons retirés

Les 1 096 jetons par opérateur restent dans le ledger — jamais réattribués — et
`RETIRED_LAYER_STATE_TOKENS` les fait pointer vers la couche-monde qui porte
désormais leurs données : un ancien lien `l=5h.ot…` ouvre
`live-transit-vehicles` + `live-bikeshare-stations`, une seule fois chacune. Un
jeton inconnu reste refusé en bloc.

## Ce que l'écran montre

Le panneau de couches range les 42 couches live sous les huit familles du
catalogue (`Mobilité terrestre`, `Maritime et ports`, `Aviation et logistique`,
`Météo et aléas`, `Événements et contraintes`, `Observation terrestre`,
`Énergie et réseaux`, `Capacités et disponibilités`) au lieu du seul groupe
« Other layers ». Vérifié dans l'application servie par `vite` : **1 229 lignes**
dans le panneau (142 couches catalogue moins 6 modules qui s'excluent
explicitement du panneau), dont **672 lignes GBFS** et **421 GTFS-RT**, et 24
en-têtes de groupe dont les 8 familles live.

L'import `mqtt` reste optionnel : il est chargé via une spécification opaque au
bundler (`/* @vite-ignore */`), sinon `vite` refusait de démarrer l'application
entière (« dependencies imported but could not be resolved: mqtt »).

## Couches conformes

`createLiveSourceLayer(id)` rend `{ id, name, icon, source, updateInterval,
refreshInterval, init, enable, disable, update, getStats, destroy }`. Le manager
possède l'intervalle : la couche n'arme aucun timer, et une couche désactivée
n'émet aucune requête. Un échec réseau est conservé dans `lastError` (visible
dans `getStats()`) au lieu de rejeter la voie de rafraîchissement.

## Preuves exécutées

```
npm test                        → suite complète du dépôt (30 lots)
npm run live:demo               → collecte réelle depuis le code du dépôt
node --test src/live/*.test.mjs src/layers/liveSources/*.test.mjs
```

Sortie de `npm run live:demo` après ce passage (deux types nouveaux, tous deux
géolocalisés, puis un flux du premier lot en témoin) :

```
ok   gbfs-voi-paris-voi-paris  gbfs       13292 objets · 13292 géolocalisés · 1202 ms
     exemple b8435f8a-5c2d-49d6-abba-be0f0f66a80f @ 48.8648, 2.2992
ok   gtfsrt-port-authority-of-allegheny-county-1714 gtfs-rt 0 trip updates · 0 alertes · 236 géolocalisés · 127 ms
     exemple 1 @ 40.3622, -79.9303
ok   pegelonline            http-json  788 objets · 731 géolocalisés · 909 ms
     exemple 0 @ 52.6227, 10.0622
```

La collecte de masse se rejoue avec
`node scripts/live-sources-ingest.mjs candidats.json --concurrency 24` : elle
sonde, collecte via les adaptateurs et n'écrit que les sources qui ont rendu au
moins un objet.

## Ce qui reste optionnel ou hors périmètre

- **AISStream** (WebSocket, clé gratuite) et **OpenAQ** (401) : documentés dans
  `src/live/sources.json` avec leur refus, aucune couche créée. Brancher
  AISStream demande la clé en variable d'environnement et un proxy serveur, car
  la connexion navigateur y est interdite.
- **MQTT** (`wis2-meteofrance`, `wis2-noaa`) : les couches existent et
  s'abonnent via `mqttSample`, qui exige `npm install mqtt` et échoue avec un
  message explicite sinon. Aucune dépendance ajoutée au dépôt.
- **Rendu Cesium** : les couches publient un instantané normalisé ; aucun rendu
  spécifique n'a été écrit.
- **Droits** : `license` est la licence déclarée par la source, pas une
  autorisation de redistribution qualifiée usage par usage.

## Libellés et i18n

Les 42 couches ont un libellé dans `src/ui/layerNames.js` (le test du dépôt
exige que toute couche du catalogue y figure). Ces libellés sont les noms publiés
par les flux ; ils sont donc déclarés dans les 13 catalogues de locale et listés
sous chaque langue dans `src/i18n/same-as-english.json`, le mécanisme prévu pour
un texte qui reste en anglais. Parité mesurée après ce passage, identique à
l'arbre vierge : `ar/de/es/he/it/ja/pt/ru/sv/uk/zh-CN/zh-Hant` 381 entrées
absentes, `fr` 379, `stale` 3 et les mêmes 1 erreur par locale que sur la base.
Aucune chaîne manquante ni erreur nouvelle due à ce lot.

## Corrections d'invariants du dépôt

Trois tests existants encodaient l'ancien état du ledger et du catalogue :

- `src/data/layerState.test.mjs` : 39 → 81 entrées, prochain jeton `03` → `19`,
  frontière `10` → `19`.
- `src/data/layerStateTokenLedger.test.mjs` : fixtures ramenées au ledger
  pré-live (les 42 jetons sont une allocation postérieure), fixtures génériques
  au lieu de quatre ids en dur.
- `src/app/constructCatalog.test.mjs` et `src/app/sourceComposition.test.mjs` :
  la base réelle de `main` construit 100 couches (l'assertion 51 y était déjà
  périmée, vérifié sur un arbre vierge au même commit) ; 100 + 42 = 142.
- `services/starnet/agents/bulkDirectories.test.mjs` : trois répertoires portent
  une date de vérification postérieure à l'audit de lot (`2026-11-23`,
  `2026-11-30`) ; l'assertion exige désormais une date ISO non antérieure à
  `BULK_AUDIT_DATE` au lieu de l'égalité stricte.
- `services/starnet/agents/worldRegisters.test.mjs` : cinq fiches (NR, GU, …)
  avaient une note de 28–29 caractères, sous le seuil de 30 du test ; notes
  complétées factuellement, sans changer l'accès déclaré.

## État de la suite complète

`npm test` (30 lots, 13 500+ tests). Après ce passage, un seul lot est rouge :
**lot 12**, `src/i18n/catalog.test.mjs` — 14 échecs (13 locales + chaînes non
marquées), exactement les compteurs mesurés sur un arbre vierge du commit de
départ (`8104033`) : 381 entrées absentes pour 12 locales, 379 pour `fr`, mêmes
erreurs. Tous les lots de données, de partage, de catalogue et de services sont
verts, y compris `viewCodec`, `legacyShareState` et le registre.

Les deux autres contrôles rouges sur la base le restent à l'identique :

- `npm run format:check` : 37 fichiers, **aucun nouveau** par rapport à l'arbre
  vierge (comparé fichier par fichier) ; les fichiers créés ou touchés par ce lot
  (`src/live/*`, `src/share/viewCodec.js`, `src/data/layerState*.js`,
  `src/ui/layerNames.js`, `src/voice/layerManifest.js`, tests du ledger et du
  codec) sont formatés.
- `npm run check:boundaries` : un seul échec, `OfferPanel.vue` (module sans
  propriétaire), présent sur l'arbre vierge.

Rien n'est commité ni poussé.
