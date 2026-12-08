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
