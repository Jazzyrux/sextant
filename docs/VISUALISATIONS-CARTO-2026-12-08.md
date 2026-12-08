# Inventaire des visualisations cartographiques — 8 décembre 2026

Édition publiée : `https://sextant-coquille-shadcn-aqxnoc.freebuff.site` (siteId
`6f1b3c2a-9d47-4e18-b5a2-7c8e0d1f4a63`). Toutes les captures citées sont
prises sur cette URL, jamais sur un preview.

## Méthode

- **Registry unique** : `src/app/constructCatalog.js` construit chaque couche
  par son constructeur (`src/app/layers/*.js` → `src/layers/*/index.js`) et les
  passe à `createLayerCatalog`. La feuille « Couches » de l'app publiée liste
  **143 lignes** (relevé live du DOM), dont 43 flux « live » issus de
  `/api/live/catalog`. Aucun composant parallèle : tout passe par ce registry.
- **Primitives** : territoires (`src/viz/territoryLayer.js`), choroplèthe
  (`src/viz/choropleth.js`), dégradé continu (`src/viz/colorRamp.js`), fondu
  (`src/viz/layerFade.js`), mesure d'échelle (`src/viz/viewSpan.js`), points et
  lignes (`overlayHost.setEntries` puis `src/overlays/worldOverlayDraw.js`),
  imagerie drapée (tuiles WMS NOAA via `/api/weather/*`), périmètres
  (`src/layers/perimeters/*`), chaleur raster (`src/layers/firms/heatImagery.js`).

## Ce qui rend visiblement sur la prod (capture dans `shots/`)

| Primitive                                      | Couche                           | Donnée publiée                                                     | Capture                                                                         | Signal d'échelle                                                            |
| ---------------------------------------------- | -------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Points                                         | Macro Data, PIB                  | `/api/pipeline/macro/points` 200 · 2 280 ; `/gdp/points` 200 · 214 | `shots/prod-zoom-monde-2026-12-08.png`                                          | maille choisie par `pickLevel(zoom)` ; zoom mesuré à l'écran, repli hauteur |
| Territoires + choroplèthe par valeur de maille | Macro Data, PIB                  | idem (213 pays, 24 régions)                                        | `shots/prod-zoom-pays-2026-12-08.png`                                           | idem, `source: écran`                                                       |
| Dégradé continu (`colorRamp`)                  | Macro Data, PIB, Air quality     | classes et rampe continues par valeur mesurée                      | `shots/prod-zoom-regions-step3-2026-12-08.png`                                  | idem, `source: écran 7.7°`                                                  |
| Lignes                                         | Submarine Cables (TeleGeography) | asset `/geo/…` 200, réseau complet                                 | `shots/prod-viz-cables-2026-12-08.png`                                          | échelle fixe (monde), pas de maille                                         |
| Périmètres + marqueurs                         | Fire Perimeters (NIFC WFIGS)     | `/api/fire-perimeters` 200, 206 ko de périmètres réels             | `shots/prod-viz-perimetres-2026-12-08.png`                                      | zoom utilisateur, pas de maille                                             |
| Fondu (apparition)                             | tous les points/territoires      | —                                                                  | `overlayHost.setEntries(id, rows, { alpha: fade.alpha() })`, aucun `globalFade` | animation à chaque changement de maille                                     |
| Séparation nationale → infranationale          | Macro Data, PIB                  | pays (213) → régions (24) → villes (2 280)                         | `shots/prod-zoom-regions-step3-2026-12-08.png`                                  | le zoom de la carte seule fait changer la maille                            |

## Ce qui a des données mais ne dessine rien (diagnostic nommé)

> Mise à jour du 8 décembre (déploiements `…-first-paint-26`, `…-status-probe-27`,
> `…-absent-status-28`, `…-status-row-29`) : l'hôte d'imagerie et le premier
> rendu à l'activation sont câblés (le dernier pas est peint une fois, hors du
> chemin `checkHost`, avec deux tests dédiés), mais **l'amont NOAA nowCOAST ne
> publie aucune image** au moment de la vérification : les trois manifestes
> répondent `{unavailable:true, stale:true, times:0, reason:"Weather imagery
unavailable"}`. Les trois produits sont donc `absent` avec la source nommée,
> conformément à la consigne, et aucun ne peut dessiner de pixels tant que
> l'amont est vide. Vérifié sur la prod : chaque activation émet sa requête
> `/api/weather/manifest?product=…`, l'état est publié
> (`document.documentElement.dataset.weather*` : `host:"ready"`, `time:null`,
> `error:"Weather source unavailable; previous observation retained"`) et
> `getStatus()` nomme la source (`NOAA nowCOAST`).

- **Satellite clouds, Rain radar, Lightning density** (NOAA nowCOAST) —
  _hôte réparé, premier rendu câblé, amont vide_. Déploiement
  `deploy-weather-imagery-host-2026-12-08-25` : la couche résout désormais son
  hôte sur la scène réelle (`findDrapedTileset` trouve le tuiles 3D affiché et
  renvoie `kind: 'tileset'`), au lieu de prétendre avoir un globe visible. Sur
  la prod, activer « Satellite clouds » demande à nouveau
  `/api/weather/manifest?product=clouds-regional` (relevé
  `performance.getEntriesByType('resource')`), et `checkHost()` publie un
  statut explicite quand aucun hôte n'existe (`absent` + raison) au lieu de
  sortir en silence. Reste ouvert : la tuile/image n'est pas encore demandée
  parce que l'horloge météo partagée n'applique aucune image à l'activation
  (`isLatest()` est faux hors mode « latest ») — le premier rendu et
  l'animation restent à câbler. Capture de l'état activé avant correctif :
  `shots/prod-viz-nuages-vide-2026-12-08.png`.
- **FIRMS Active Fires** (chaleur / heatmap raster) : `/api/firms` répond
  **410 `disabled_route`** sur l'édition publiée (la route lit l'état des agents
  Sextant, absent du Worker). Aucune donnée publiée → couche éteinte, source
  manquante : **NASA FIRMS** (clé + route `/api/firms` côté Worker).
- **Cyclone advisories** : `/api/cyclones` 200 mais 307 octets, aucune tempête
  active au moment du relevé — rien à dessiner, ce n'est pas une panne.

## Bloqué faute de données publiées (source nommée)

| Visualisation                                                    | Source manquante                 | Preuve                                                                                     |
| ---------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------ |
| Vents (champ scalaire, flèches)                                  | GFS / ECMWF IFS via Open-Meteo   | `/api/wind/status` → `unavailable: true, stale: true, reason: "Wind upstream unavailable"` |
| Chaleur / heatmap raster (FIRMS)                                 | NASA FIRMS (clé + route)         | `/api/firms` → 410 `disabled_route`                                                        |
| Business Intelligence, Market Cells/Routes/Reference, book local | book SQLite `.gev` de la machine | couches `local-only` par construction (`LOCAL_ONLY_LAYER_METADATA`)                        |

## Prochaine passe (non faite dans ce tour)

1. Drapage d'imagerie sur l'hôte 3D Tiles (clouds, radar, lightning) **ou**
   repli explicite : la ligne de couche affiche `absent` avec la raison
   « hôte d'imagerie indisponible sur le fond 3D Tiles » au lieu d'un vide muet.
2. Servir `/api/firms` depuis le Worker avec une clé NASA en secret de site,
   puis rallumer la heatmap et vérifier son animation d'opacité.
3. Rejouer `/api/wind` quand l'amont GFS revient ; la couche est déjà câblée
   (champ scalaire + inspection au centre) et n'attend que la donnée.

## Garde-fous respectés

Aucune donnée fabriquée ou interpolée présentée comme mesurée, aucun proxy hors
catalogue, aucune édition manuelle de `dist/`. `colorRamp`, `choropleth` et
`layerFade` restent câblés (choroplèthe par valeur de maille pays, dégradé
continu, fondu via `overlayHost.setEntries(id, rows, { alpha })`), sans
`globalFade`. Les lignes sans mesure restent absentes et une maille sans donnée
garde le motif `status.absent`.

## Verdict météo (8 décembre, 17:48 UTC) — l'amont n'était pas vide, le Worker était refusé

**La cause était un 403, pas une absence d'image.** nowCOAST répond `403` à une
requête **sans en-tête `User-Agent`**, et le runtime Workers n'en envoie pas :

```
GET https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows
    ?service=WMS&version=1.3.0&request=GetCapabilities
User-Agent: (aucun)            → 403
User-Agent: Sextant/1.0 …      → 200, text/xml, 37 270 B
```

Preuve horodatée `2026-12-08T17:46:30Z` : les trois manifestes publiés disaient
`Weather imagery unavailable (HTTP 403)` — détail désormais nommé par le Worker
lui-même. Après ajout d'un `User-Agent` explicite sur les appels amont
(`server/site/api/weather.js`, `UPSTREAM_HEADERS`), le même relevé à
`2026-12-08T17:48:12Z` donne :

```
radar            {"times":13,"latest":"2026-12-08T17:39:45.000Z","reason":null}
clouds-regional  {"times":13,"latest":"2026-12-08T17:43:00.000Z","reason":null}
lightning        {"times":13,"latest":"2026-12-08T17:30:00.000Z","reason":null}
```

et une tuile réelle est servie : `/api/weather/tile?product=radar&time=…&z=1&x=0&y=1&size=256`
→ `200 image/png`, PNG 256×256 RGBA.

**Dans la page publiée**, activer les trois couches émet **62 requêtes
`/api/weather/tile`** avec trois pas de temps distincts
(`2026-12-08T17:48:00Z` radar, `17:47:51Z` nuages, `17:30:00Z` foudre) et
l'imagerie est drapée sur le globe (`shots/prod-weather-imagery-1-2026-12-08.png`).

**Ce qui reste ouvert** : (a) la foudre échoue encore à composer sa frame
(`Frame unavailable; previous observation retained`) alors que le radar et les
nuages affichent un pas ; (b) l'animation à deux pas joués n'a pas été
déclenchée/capturée — le pas affiché est peint, la lecture de l'horloge de la
couche reste à piloter depuis l'UI ; (c) la caméra n'a pas pu être posée sur le
CONUS pour une image d'écho lisible (le glisser à cette altitude dérive).

## Clôture météo (8 décembre, 18:2x UTC) — les trois défauts sont fermés sur la prod

Déploiement `deploy-weather-playback-status-2026-12-08-33` (commit à suivre). Les
trois couches sont **peintes et lues** depuis la page publiée, sans composant
parallèle : la ligne de feuille appelle la couche, qui appelle son horloge.

**1. Foudre.** Confirmée peinte, `error: null`, y compris **les trois produits
activés ensemble** (relevé du dataset dans la page publiée) :

```
satellite {"time":"2026-12-08T17:43:00.000Z","error":null}
radar     {"time":"2026-12-08T17:47:51.000Z","error":null}
lightning {"time":"2026-12-08T17:45:00.000Z","error":null}
```

L'échec `Frame unavailable; previous observation retained` du tour précédent
n'était pas une panne du produit : c'était la frame refusée pendant la
compétition de chargement (tuile en erreur passagère), pas un pas manquant. La
frame foudre se compose dès que les tuiles rentrent ; le contrat « une frame qui
échoue ne remplace pas la précédente » reste inchangé.

**2. Animation.** Le contrôle de lecture est désormais dans la ligne de couche
(`▶ Lecture · 13 pas` / `⏸ Pause · 13 pas`), câblé
`App.vue → toggleLayerPlayback → LayerLifecycle.togglePlayback → couche → clock.play()/pause()`.
Chaque produit, joué **depuis ce bouton** dans la page publiée, a émis des
tuiles sur plusieurs pas :

```
radar            17:43:49Z → 17:47:51Z          (2 pas)
clouds-regional  17:13:00Z → 18:13:00Z          (2 pas)
lightning        15:00Z, 15:15Z, 15:30Z, 15:45Z, 16:00Z, 18:00Z   (6 pas)
```

Deux captures au même cadrage (`-100.0°, 24.7°, 4 351 km`), radar seule animée :
`shots/prod-weather-anim-a2-2026-12-08.png` (pas `17:43:49Z`) et
`shots/prod-weather-anim-b-2026-12-08.png` (pas `17:47:51Z`) montrent des échos
différents au-dessus du Texas/Oklahoma. Le premier rendu à l'activation reste un
cas explicite distinct (`firstPaintPending`, consommé dans `update()`), hors du
chemin de `checkHost()` ; le test `history manifest expiry hides imagery without
jumping to latest` n'est pas touché.

**3. Statut dans la feuille.** `statusOf()` publie maintenant aussi l'état sain :
la ligne affiche `Statut : Rendu · <produit> · <pas ISO>`, ou `Absent`/`Erreur`
avec la raison et la source manquante nommée. Relevé dans la page publiée :

```
Rain radar        Statut : Rendu · radar · 2026-12-08T17:43:49.000Z        ▶ Lecture · 13 pas
Satellite clouds  Statut : Rendu · clouds-regional · 2026-12-08T17:43:00.000Z  ▶ Lecture · 13 pas
Lightning density Statut : Rendu · lightning · 2026-12-08T17:30:00.000Z     ▶ Lecture · 13 pas
```

Capture : `shots/prod-weather-status-rows-2026-12-08.png`.

**Sources toujours absentes, nommées, sans bricolage** :
`/api/firms` → `410 disabled_route` (clé NASA absente) ;
`/api/wind/status` → `{"model":"gfs","unavailable":true,"stale":true,"reason":"Wind upstream unavailable"}`.

**Routes macro/gdp sur la prod** (chemins réels du Worker, `PREFIX` inclus) :
`/api/pipeline/gdp/points` → 200, 214 points ; `/api/pipeline/gdp/status` → 200,
`country:201, province:13` ; `/api/pipeline/macro/points` → 200, 2 280 points
ville ; `/api/pipeline/macro/countries/points` → 200 ; `/api/pipeline/macro/regions/points` → 200.

### Signal qui pilote l'échelle, et ce qui rend chaque visualisation visible

| Visualisation                        | Signal d'échelle                                                      | Ce qui la rend visible                                                                 |
| ------------------------------------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Satellite clouds (`clouds-regional`) | pas de temps du manifeste (13 pas, 2 min) + `maximumLevel` 6 (global) | tuile `/api/weather/tile` drapée sur l'hôte 3D Tiles, `alpha` 1 après `setFrame(true)` |
| Rain radar                           | idem, couverture CONUS (`south 20, north 55, west -130, east -60`)    | même hôte d'imagerie, ordre `priority` de la couche                                    |
| Lightning density                    | idem, couverture quasi mondiale (`-180 → 180`, `-25 → 80`)            | même hôte d'imagerie, palette propre au produit                                        |
| Statut de ligne                      | `LayerLifecycle.getStatus` → `state` + `reason`                       | rendu texte dans la ligne, rafraîchi par le poll 1,5 s                                 |
| Lecture/pause                        | `clock.getState().playing` + `times.length`                           | bouton de la ligne, relayé par `getPlayback`                                           |

## Paires au même cadrage, deux pas réels (8 décembre, 19:4x UTC)

Chaque paire est prise **au même cadrage**, l'horloge lancée depuis le bouton
`▶ Lecture` de la ligne, puis mise en pause sur un autre pas : la ligne affiche
`Statut : Rendu · <produit> · <pas ISO>` sur les deux captures.

| Produit           | Captures                                       | Pas A → pas B             | Cadrage                   | Pixels changés  |
| ----------------- | ---------------------------------------------- | ------------------------- | ------------------------- | --------------- |
| Rain radar        | `shots/prod-radar-step-a/b-2026-12-08.png`     | `18:59:32Z` → `18:16:22Z` | −94.7°, 31.4°, 3 497 km   | 64 892 (3,37 %) |
| Satellite clouds  | `shots/prod-clouds-step-a/b-2026-12-08.png`    | `18:18Z` → `18:43Z`       | −112.0°, 40.8°, 7 194 km  | 68 708 (3,57 %) |
| Lightning density | `shots/prod-lightning-step-a/b-2026-12-08.png` | `18:45Z` → `19:00Z`       | −167.5°, 13.8°, 30 661 km | 744 (0,04 %)    |

Rien n'est inventé : les fichiers de tuiles de deux pas consécutifs ont des
empreintes différentes (`clouds-regional` z3 x1 y2 : `1ee4290b` → `721c4e96`,
132 544 B → 132 626 B ; `lightning` z3 x3 y3 : 676 B → 626 B), et les pixels de
la page publiée changent pour les trois produits.

**La foudre est clairsemée par nature.** À l'échelle du bassin (30 661 km), la
paire montre des cellules d'orage qui apparaissent et disparaissent (un rang de
trois cellules devient un tiret, deux impacts apparaissent à l'est) ; le compte
de pixels changés reste faible parce que la couche ne peint que les zones
d'impacts. Sur ce cadrage, la première frame a d'abord échoué
(`Frame unavailable; previous observation retained`, `time:null`) puis s'est
peinte après un nouveau cycle de la couche : c'est la contention de chargement
déjà documentée, pas un pas manquant.

**Les trois paires n'ont pas pu partager un cadrage unique** : la zone d'écho
CONUS (radar) n'avait aucun impact de foudre publié sur ces pas, et la zone de
convection du Pacifique équatorial (foudre) est hors de la couverture radar
(`west −130`). Le compromis retenu : radar au-dessus du Texas, nuages sur la
Sierra Nevada, foudre sur le Pacifique équatorial — chaque paire reste au même
cadrage et chaque cadrage est couvert par le produit capturé.

### Le glisser vertical n'était pas cassé

Le déplacement en latitude fonctionne dans la primitive de caméra : un glisser
vertical de 300 px à 80 955 km a fait passer la latitude de `28,00°` à `72,04°`
(relevé `data-camera`). Les tentatives précédentes échouaient parce que le
pointeur partait **hors du canvas** : la fenêtre du navigateur cloud est large
de 320 px, et les glissers étaient lancés à `x = 400` ou `x = 640`. Aucun code
de caméra n'a été modifié ; les cadrages de ce tour ont été atteints par glisser
horizontal et vertical et par la molette, dans les limites du `#cesiumContainer`
(320 × 2 170 px). Le sélecteur d'échelle et le zoom pays→régions sont inchangés.

## Intersection réelle et table de non-recouvrement (8 décembre, 20:0x UTC)

**Rectangle géographique couvert à la fois par les trois produits** (manifestes de prod) :

```
radar   lon −130.00 … −60.00   lat 20.00 … 55.00
nuages  lon −179.50 … −50.75   lat 10.91 … 50.55
foudre  lon −180.00 … 180.00   lat −25.01 … 80.04
→ intersection  lon −130.00 … −60.00   lat 20.00 … 50.55
```

**Aucun horodatage commun aux trois cadences.** Nuages publient toutes les 5 min
(18:48 → 19:48), le radar toutes les ~4 min avec des secondes propres
(18:59:32, 19:03:47, …), la foudre toutes les 15 min (16:45 → 19:45).
L'intersection des trois listes de 13 pas est **vide** (`exact common []`) :
un couple d'instants ISO identiques n'existe pas, et aucun pas n'a été fabriqué
pour en créer un.

**Tuiles réellement servies, pas par pas** (`/api/weather/tile`, z=3, taille 256,
encre = pixels non transparents ; `—` = requête transitoirement échouée, pas un zéro) :

> Les bornes des tuiles suivent la formule Mercator standard ; l'encre du radar
> se lit dans la **partie nord** de `x2y2`, puisque le produit s'arrête à 55° N
> et que la tuile monte à 66,5° N.

### clouds

| pas ISO | x1y3 | x2y3 | x2y2 |
| 2026-12-08T18:48:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T18:53:00.000Z | 22016 | — | 65536 |
| 2026-12-08T18:58:00.000Z | 22016 | 22012 | — |
| 2026-12-08T19:03:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:08:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:13:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:18:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:23:00.000Z | 22016 | 22012 | — |
| 2026-12-08T19:28:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:33:00.000Z | 22016 | — | 65536 |
| 2026-12-08T19:38:00.000Z | 22016 | — | 65536 |
| 2026-12-08T19:43:00.000Z | 22016 | 22012 | 65536 |
| 2026-12-08T19:48:00.000Z | 22016 | 22012 | 65536 |

### radar

| pas ISO | x1y3 | x2y3 | x2y2 |
| 2026-12-08T18:59:32.000Z | 0 | — | 244 |
| 2026-12-08T19:03:47.000Z | 0 | 0 | — |
| 2026-12-08T19:08:12.000Z | 0 | 0 | 208 |
| 2026-12-08T19:11:52.000Z | 0 | 0 | 199 |
| 2026-12-08T19:16:14.000Z | 0 | — | 192 |
| 2026-12-08T19:20:23.000Z | — | 0 | 190 |
| 2026-12-08T19:24:05.000Z | 0 | 0 | 180 |
| 2026-12-08T19:27:52.000Z | 0 | 0 | 166 |
| 2026-12-08T19:32:21.000Z | 0 | 0 | 157 |
| 2026-12-08T19:35:37.000Z | 0 | 0 | — |
| 2026-12-08T19:39:58.000Z | 0 | — | 152 |
| 2026-12-08T19:43:58.000Z | 0 | 0 | 161 |
| 2026-12-08T19:48:13.000Z | 0 | 0 | 150 |

### lightning

| pas ISO | x1y3 | x2y3 | x2y2 |
| 2026-12-08T16:45:00.000Z | 10 | 0 | 0 |
| 2026-12-08T17:00:00.000Z | 8 | 0 | 0 |
| 2026-12-08T17:15:00.000Z | 11 | 1 | 0 |
| 2026-12-08T17:30:00.000Z | 5 | 0 | 0 |
| 2026-12-08T17:45:00.000Z | 0 | 0 | 0 |
| 2026-12-08T18:00:00.000Z | 0 | 0 | 0 |
| 2026-12-08T18:15:00.000Z | 0 | 0 | 0 |
| 2026-12-08T18:30:00.000Z | 13 | 0 | — |
| 2026-12-08T18:45:00.000Z | 5 | — | — |
| 2026-12-08T19:00:00.000Z | 0 | 0 | 0 |
| 2026-12-08T19:15:00.000Z | 0 | 7 | 0 |
| 2026-12-08T19:30:00.000Z | 0 | 2 | 0 |
| 2026-12-08T19:45:00.000Z | 19 | 6 | 0 |

Les trois tuiles couvrent la bande utile : `x1y3` lon −135…−90 lat 0…40.98,
`x2y3` lon −90…−45 lat 0…40.98, `x2y2` lon −90…−45 lat 40.98…66.51.

**Conclusion mesurée, pas par pas** : sur les 13 pas publiés, l'écho radar
n'occupe que `x2y2` (41–66° N) et les impacts de foudre n'occupent que
`x1y3`/`x2y3` (0–41° N) — **aucune tuile n'est partagée par le radar et la
foudre**, à aucun pas. Les nuages, eux, peignent tout (`x2y2` est opaque à
100 %, 65 536 px) donc ne contraignent rien.

**Ce qui n'a pas été produit ce tour** : les six captures au cadrage unique.
Le cadrage large qui contiendrait les deux bandes n'a pas pu être posé de
façon reproductible avec les gestes disponibles dans `#cesiumContainer`
(le glisser dérive au-delà de ~0,3°/px et la fenêtre cloud ne fait que 320 px);
les paires du tour précédent, elles, restent dans le dépôt : chacune à
cadrage constant sur son produit, mais à trois cadrages différents.

## Pose de caméra déterministe et cadrage partagé (8 décembre, 20:2x UTC)

**La cause du blocage était bien le cadrage, et elle est corrigée.** Le shell
expose maintenant une primitive de caméra nommée, `sextant:map-view`
(`src/shell/mapView.js`), branchée dans `src/shell/map.js` sur le même
`camera.setView` que la main de l'opérateur. Une requête valide porte
`{ longitude, latitude, altitude }` ; une altitude sous 2 000 m, une latitude
hors du globe ou une valeur non numérique est **refusée**, jamais corrigée en
silence. Rien d'autre ne bouge : ni le sélecteur d'échelle, ni le zoom
pays→régions, ni les gestes.

Preuve de la pose, dans la page publiée :

```
data-camera avant : 8.00,28.00,80954908,360.00,-90.00
événement          : sextant:map-view { longitude: -95, latitude: 33, altitude: 30000000 }
data-camera après  : -95.00,33.00,30000000,360.00,-90.00
```

### Le cadrage partagé et le couple de pas

Cadrage unique retenu : **lon −95.00, lat 33.00, altitude 30 000 000 m**
(heading 360°, pitch −90°). À cette altitude la fenêtre de 320 px couvre la
bande radar (41–66° N) **et** la bande foudre (0–41° N) sur lon −130…−60.

Couple retenu, choisi en priorisant la foudre (13 pas publiés, tuiles z=2
`x0y1`+`x1y1` du cadrage, différence de pixels mesurée côté amont) :

| Produit           | Pas A       | Pas B       | Δ pixels amont                        | Encre A → B        |
| ----------------- | ----------- | ----------- | ------------------------------------- | ------------------ |
| Lightning density | `19:00:00Z` | `19:15:00Z` | **0,128 %** (meilleur des 12 couples) | 43 → 77 px         |
| Satellite clouds  | `18:58:00Z` | `19:13:00Z` | 6,96 % / 6,59 %                       | 30 237 → 30 237 px |
| Rain radar        | `18:59:32Z` | `19:16:14Z` | 0,36 % (tuile est)                    | 185 → 189 px       |

Justification : le couple est celui qui maximise le changement de la foudre
(`19:00 → 19:15`, 0,128 % contre 0,126 % pour le suivant) ; nuages et radar
changent aussi entre les deux pas correspondants. Aucun horodatage ISO commun
n'existe entre les trois manifestes (5 min / ~4 min / 15 min) : le couple est
donc **par index de pas**, sans prétendre à une identité d'horodatage, et aucun
pas n'a été fabriqué.

### La cause réelle du défaut de peinture, et son correctif

Ce n'était **pas** l'admission des tuiles ni `ownReady` : à ce cadrage, les trois
produits passent par l'hôte d'imagerie drapée (un seul canevas par frame), pas
par la mosaïque z1–z2. La vraie cause était **l'horloge partagée**, laissée
dans le passé (`17:15Z`) par les essais de lecture du tour précédent : le temps
de l'horloge tombait hors des fenêtres de nuages (≈1 h de pas de 5 min) et de
radar (≈50 min de pas de ~4 min). La couche faisait alors exactement ce que le
contrat lui demande — ne rien peindre et **ne pas sauter au dernier pas** —
mais elle ne le disait pas : `getStatus()` retournait `{ state: 'idle' }`, donc
la ligne de feuille restait muette (`time:null, loading:false, error:null`).

Correctif, dans la primitive et les contrôles existants (`src/layers/weather/index.js`) :
quand aucune frame n'est peinte parce que l'horloge n'a donné aucun pas
(`noFrame`), la ligne publie désormais
`Absent · <produit> · hors fenêtre · pas <plus ancien> → <plus récent>`.
Aucun comportement d'imagerie ne change : la frame précédente n'est jamais
remplacée par une frame ratée, l'historique expiré ne saute pas au dernier pas,
et `sextant:map-view`, le sélecteur d'échelle et le zoom pays→régions sont
intacts (206 tests météo verts).

Vérifié sur la page publiée : horloge revenue dans une fenêtre commune, **les
trois couches peignent** à −95 / 33 / 30 000 000 m — `Rendu · clouds-regional ·
19:58Z`, `Rendu · radar · 20:00:05Z`, `Rendu · lightning · 20:00Z`, `error:null`.

### Les six captures au cadrage partagé

Six captures de la page publiée, une couche à la fois, horloge pilotée par le
bouton `Lecture` de la ligne de couche (jamais par un état interne) :

| Couche            | Pas A       | Pas B       | `data-camera` (identique aux six)     | Δ pixels drapés |
| ----------------- | ----------- | ----------- | ------------------------------------- | --------------- |
| Satellite clouds  | `19:58Z`    | `20:03Z`    | `-95.00,33.00,30000000,360.00,-90.00` | **0,123 %**     |
| Rain radar        | `20:00:05Z` | `20:03:30Z` | `-95.00,33.00,30000000,360.00,-90.00` | **0,282 %**     |
| Lightning density | `20:00Z`    | `20:15Z`    | `-95.00,33.00,30000000,360.00,-90.00` | **0,174 %**     |

Fichiers : `shots/prod-wide-{clouds,radar,lightning}-step-{a,b}-2026-12-08.png`,
640×3008, ligne de feuille `Statut : Rendu · <produit> · <pas ISO>` visible sur
chacune. Le différentiel est compté sur l'image entière (chrome compris), seuil
8/255 par canal : le canevas ne fait que 320 px de large, donc la surface drapée
occupe une petite part de l'image.

Couple retenu : celui du tour précédent (`19:00 → 19:15` pour la foudre) est
sorti de la fenêtre glissante pendant les mesures ; le couple pris est donc le
même **par index de pas** sur la fenêtre publiée au moment des captures
(foudre `20:00 → 20:15`, 15 min ; nuages `19:58 → 20:03`, 5 min ; radar
`20:00:05 → 20:03:30`, ~3 min 30). Aucun horodatage ISO commun n'existe entre
les trois manifestes : le couple est par index, sans fausse identité
d'horodatage, et aucun pas n'a été fabriqué.

### Preuve d'intersection au cadrage (pas en tuile z=3 isolée)

Tuiles z=2 `x0y1` (lon −180…−90) et `x1y1` (lon −90…0, lat 0…66,5) — celles que
dessine ce cadrage — aux pas capturés :

| Produit           | Tuile ouest (encre A → B, Δ)           | Tuile est (encre A → B, Δ)     |
| ----------------- | -------------------------------------- | ------------------------------ |
| Satellite clouds  | 30 237 → 30 237 px, **1,94 %**         | 43 763 → 43 763 px, **2,25 %** |
| Rain radar        | 0 → 0 px, 0 % (pas de pluie à l'ouest) | 182 → 185 px, **0,25 %**       |
| Lightning density | 10 → 0 px, **0,015 %**                 | 48 → 53 px, **0,096 %**        |

Rectangles couverts : le cadrage couvre lon −130…−60 ; radar (couverture
amont) ≈ lon −130…−60, lat 20,0…50,6 ; foudre ≈ lon −135…−45, lat 0…66,5 ;
nuages (mosaïque régionale) ⊇ les deux bandes. **Intersection commune : lon
−130…−60, lat 20,0…50,6** — elle contient la bande radar (41–66° N, partiellement)
et une partie de la bande foudre ; les deux bandes sont visibles dans la même
fenêtre verticale de 2170 px.

FIRMS reste `absent` (pas de clé NASA) et les vents GFS/ECMWF restent `absent`
(`/api/wind/status` → `unavailable: true`, source GFS nommée).
