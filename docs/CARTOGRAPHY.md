# Cartographie — matrice des modes de rendu

Ce document dit, mode par mode, **où le rendu existe réellement** dans le dépôt,
quelle couche l'utilise, et ce qui manquait. Il ne décrit pas une intention : chaque
ligne renvoie à un fichier qui peint quelque chose aujourd'hui.

Deux familles de rendu cohabitent :

- **les primitives Cesium des couches** (`src/layers/*`), qui portent la donnée ;
- **le calque écran partagé** (`src/overlays/`), qui porte les étiquettes, fiches,
  vignettes, révélations de leader et tous les fondus par entrée.

## Matrice

| Mode                                             | Implémentation                                                                                                               | Couches qui l'utilisent                                                                                                                                  | État                                        |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Points                                           | `PointPrimitiveCollection` / `BillboardCollection`                                                                           | `macro`, `gdp`, `businesses`, `installations`, `earthquakes`, `defibrillators`, `cctv`, `vessels`, `flights`, `satellites`                               | utilisé                                     |
| Territoires (polygones remplis)                  | `Cesium.Entity.polygon` + `PolygonHierarchy` + trous + `ColorMaterialProperty`                                               | `src/layers/perimeters/index.js:332`, `src/layers/droneAirspace/index.js:240`                                                                            | utilisé, **couleur de catégorie seulement** |
| Choroplèthe (territoire **par valeur**)          | —                                                                                                                            | aucune                                                                                                                                                   | **absent → `src/viz/choropleth.js`**        |
| Périmètres                                       | polygone + contour `polyline` plaqué au sol                                                                                  | `perimeters` (feux), `droneAirspace`                                                                                                                     | utilisé                                     |
| Nuages / imagerie satellite                      | `weather/imageryHost.js`, `weather/shellRendering.js`                                                                        | `weather-radar`, `weather-satellite`, `wind`                                                                                                             | utilisé                                     |
| Vents (particules)                               | `wind/gpuRendering.js` + `fields.js` + `model.js` + `relief.js`                                                              | `wind`, `weather`                                                                                                                                        | utilisé                                     |
| Chaleur raster (heatmap)                         | `firms/heatImagery.js` + `data/firmsHeatRaster.js`                                                                           | `firms` (LOD + `HANDOFF_FADE`)                                                                                                                           | utilisé                                     |
| Chaleur ponctuelle / halo                        | dégradé radial canvas (`heatImage`, `HEAT_PIXELS`)                                                                           | `src/live/layer.mjs` (sources live)                                                                                                                      | utilisé                                     |
| Lignes et arcs                                   | `polyline` Cesium                                                                                                            | `marketRoutes:49`, `submarineCables/overlay.js:298`, `launches/orbitRendering.js`, `directions`, `data/trailRenderer.js`, `data/contactTrailRenderer.js` | utilisé                                     |
| Dégradé (valeur → couleur, continu)              | palettes écrites à la main par couche (`containmentColor`, `droneAirspaceColor`, `firmsIntensity`, `macroColor`, `gdpColor`) | plusieurs                                                                                                                                                | **partiel → `src/viz/colorRamp.js`**        |
| Fondu mondial (activation / passation de niveau) | fondus **par entrée** : `temporalFade`, `distanceFade`, `altitudeFade` (`worldOverlayDraw.js`), `HANDOFF_FADE` (FIRMS)       | `worldOverlay` + `firms`                                                                                                                                 | **partiel → `src/viz/layerFade.js`**        |
| Halos, sonar, surface de détection               | `src/cyberSonar.js`, surface de blend séparée (`worldOverlay.js`)                                                            | détections                                                                                                                                               | utilisé                                     |
| Anneaux de portée                                | ellipse + `rangeRing`                                                                                                        | `awareness`                                                                                                                                              | utilisé                                     |
| Plaquage terrain                                 | `CLAMP_TO_GROUND`, `clampToGround`, `data/groundSnap.js`, `/api/terrain/heights`                                             | plupart des couches                                                                                                                                      | utilisé                                     |
| Culling horizon / keyhole                        | `horizonCull`, `edgeFade: 'keyhole'`, `celestialRing.js`                                                                     | couches mondiales                                                                                                                                        | utilisé                                     |
| Étiquettes, fiches, vignettes                    | `worldOverlay.js` + `worldOverlayDraw.js` (variantes `label`, `track`, `card`, `thumbnail`, `selected`, `tracked`)           | toutes                                                                                                                                                   | utilisé                                     |
| Animations de fiche                              | `leaderRevealProgress`, `tacticalCardRevealAlpha` (`worldOverlayDraw.js`)                                                    | FIRMS, navires, CCTV                                                                                                                                     | utilisé                                     |
| Vols de caméra                                   | `src/cameraVerbs.js`, `frameDrawn` dans `businesses`                                                                         | navigation, focus pays                                                                                                                                   | utilisé                                     |

## Ce que `src/viz/` ajoute

Les trois modules sont **purs** (aucun Cesium, aucun DOM, aucune i18n) et testés
par `node --test src/viz/*.test.mjs`.

### `src/viz/colorRamp.js` — le dégradé partagé

```js
import { RAMP_PRESETS, createRampScale, parseColor } from '../viz/colorRamp.js';

const scale = createRampScale({
  values: rows.map((row) => row.value), // les valeurs mesurées, jamais une copie
  stops: RAMP_PRESETS.thermal, // ou 'thermal' | 'ice' | 'viridis' | 'diverging'
  count: 5,
});
scale.colorFor(42); // 'rgba(…)' ou null quand la valeur manque
scale.classOf(42); // indice de classe
scale.legend((v) => v.toFixed(1)); // lignes de légende prêtes à peindre
```

`parseColor` lit `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()` et l'alpha en
pourcentage. Une couleur illisible renvoie `null` au lieu de peindre du noir.

### `src/viz/choropleth.js` — le territoire par valeur

```js
import { buildChoropleth } from '../viz/choropleth.js';

const { fills, missing, bbox } = buildChoropleth({
  units: countries.map((row) => ({
    id: row.iso2,
    value: row.gdp, // null = pas de mesure
    polygons: row.rings, // [[lon, lat], …] ou multi-polygone
  })),
  scale,
});
// fills[i] = { id, value, color, alpha, anchor, bbox, holes, polygons }
```

Règles tenues par le module :

- une valeur `null`/absente ne devient **jamais** 0 : elle sort dans `missing` et
  se peint avec `NO_DATA_FILL` ;
- l'alpha de remplissage est borné (`minAlpha` 0.18, `maxAlpha` 0.62) pour que
  l'imagerie reste lisible sous le territoire ;
- `anchor` est la moyenne des sommets de l'anneau extérieur — la même convention
  que `perimeterAnchorDegrees` et `droneAirspaceAnchorDegrees`, donc les fiches
  s'accrochent au même endroit d'une couche à l'autre ;
- les trous sont comptés (`holes`) pour que l'appelant construise la
  `PolygonHierarchy` complète.

Pose Cesium (à faire dans la couche, pas ici) :

```js
new Cesium.Entity({
  id: `choropleth:${fill.id}`,
  polygon: {
    hierarchy: new Cesium.PolygonHierarchy(outer, holes),
    material: new Cesium.ColorMaterialProperty(
      Cesium.Color.fromCssColorString(fill.color).withAlpha(fill.alpha),
    ),
    classificationType: Cesium.ClassificationType.TERRAIN,
  },
});
```

### `src/viz/layerFade.js` — le fondu mondial

```js
import { createLayerFade, primitiveAlpha } from '../viz/layerFade.js';

const fade = createLayerFade({ durationMs: 480 });
fade.begin(1); // à l'activation
fade.alpha(); // 0 → 1, easeInOutCubic
overlayHost.setEntries(id, rows, { alpha: fade.alpha() }); // étiquettes
const alpha = primitiveAlpha(fade.alpha()); // primitives Cesium
if (alpha === null) return; // couche invisible : ne rien écrire
```

Le calque écran multiplie déjà `options.alpha` dans `record.sourceAlpha`
(`worldOverlay.js`), donc l'enveloppe de couche et l'alpha d'une entrée se
multiplient : une fiche ne survit pas à sa couche. `fade.remainingMs()` permet de
n'animer que pendant la transition, jamais en continu.

## Branchements restants (hors périmètre de ce module)

Ces fichiers appartiennent aux couches ; le module est prêt, le câblage reste à
poser :

| Fichier                                                                       | Ce qu'il faut faire                                                                                                                                                                                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/layers/macro/index.js`, `src/layers/gdp/index.js`                        | remplacer `macroColor`/`gdpColor` par `createRampScale`, et dessiner un territoire quand `row.level === 1` (pays) au lieu d'un point. Les deux couches lisent déjà `/api/pipeline/*`, absent de l'édition publiée. |
| `src/layers/perimeters/index.js:332`, `src/layers/droneAirspace/index.js:240` | garder la couleur de catégorie ; passer par `buildChoropleth` le jour où une colonne de valeur les alimente.                                                                                                       |
| Toute couche avec `enable()`/`disable()`                                      | envelopper l'affichage dans `createLayerFade` et passer `alpha` à `setEntries` + `primitiveAlpha` aux primitives.                                                                                                  |
| `src/layers/firms/rendering.js` (`HANDOFF_FADE`)                              | réutiliser `fadeEnvelope` pour la passation chaleur ↔ marqueurs : la courbe est déjà la même.                                                                                                                      |

## Vérification

```bash
node --test src/viz/*.test.mjs src/overlays/*.test.mjs
npx prettier --check src/viz docs/CARTOGRAPHY.md
```

Aucun rendu n'a été observé dans cette passe : les tests couvrent la géométrie, les
palettes, les bornes d'alpha et les enveloppes de fondu, pas les pixels.
