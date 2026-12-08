# L'échelle de résolution

Une même donnée ne se lit pas au même niveau selon l'altitude : un tableau du
PIB par pays s'affecte au pays quand le globe entier est à l'écran ; en entrant
dans un pays, ce sont ses provinces, puis ses villes, qui répondent — et quand
la donnée existe à la maille ville, une heatmap se redessine entre les villes.
En dézoomant, on re-agrège au niveau supérieur.

Le contrat vit dans `src/data/resolutionLadder.mjs` (pur : ni Cesium, ni DOM,
ni réseau). Les couches `Macro Data` (`src/layers/macro/`) et `PIB`
(`src/layers/gdp/`) l'appliquent ; aucune des deux ne recalcule un seuil ni une
somme de son côté.

## Les quatre niveaux

| Niveau    | Largeur visible | Zoom (`log2(360 / largeur°)`) | Ce qu'on voit             |
| --------- | --------------- | ----------------------------- | ------------------------- |
| `world`   | ≥ 40°           | < 3,2                         | un point par pays         |
| `country` | 8° – 40°        | 3,2 – 5,5                     | le pays remplit la vue    |
| `region`  | 1° – 8°         | 5,5 – 8,5                     | provinces, régions, NUTS  |
| `city`    | < 1°            | ≥ 8,5                         | villes, communes, heatmap |

Le zoom est la largeur que la caméra voit (`log2(360 / largeur en degrés)`),
calculée depuis la hauteur, l'ouverture verticale et la hauteur de la fenêtre
(`cameraZoom`). Une caméra à 20 000 km voit le globe (zoom ≈ 0,8), à 800 km un
pays (≈ 5,4), à 60 km une agglomération (≈ 9,2).

## Les trois règles

1. **Aucun niveau n'est fabriqué.** Un point ne se lit qu'au niveau qu'il
   déclare (`level`, sinon `granularity`, sinon `scale`) et seulement s'il
   porte les clés de ce niveau (`country`, puis `region`, puis `city`). Une
   ville sans pays est écartée du niveau ville : elle n'est ni déplacée, ni
   rattachée au hasard. Un `level` numérique (les atlas CKAN écrivent 1, 2, 3)
   est un rang, pas un nom : il est ignoré au profit de `granularity`.
2. **On n'additionne pas deux fournisseurs.** Dans une maille, les valeurs ne
   s'additionnent qu'à l'intérieur d'une même série (source + mesure + année +
   devise). Deux séries dans la même maille sont comptées (`series: 2`,
   `mixedSeries: true`) et la plus large est retenue seule — jamais la somme.
3. **Une valeur absente n'est pas zéro.** Une ligne sans mesure ne produit pas
   de maille : le niveau répond `available: false` au lieu de dessiner un point
   neutre qui se lirait comme une donnée.

## Ce que les couches font de l'échelle

- **PIB** : `pickLevel(zoom, availableLevels(points))` choisit la maille ; les
  lignes du niveau sont agrégées (`aggregateAtLevel`) puis filtrées par la
  fenêtre visible (`filterByBbox`) aux niveaux région et ville. Le panneau lit
  `getStats().resolution` (niveau, zoom, mailles dessinées, fenêtre).
- **Macro Data** : même échelle, plus la heatmap : au niveau ville,
  `heatCells()` normalise chaque maille sur la plus dense (poids 0 → 1) et la
  couche dessine taille + opacité selon ce poids. `getHeatCells()` rend ces
  poids à un rendu raster (dégradé) sans que la couche en décide la palette.
- Les deux couches écoutent `camera.changed` via le registre partagé
  `src/data/cameraSensitivity.js` et ne repeignent que si le niveau change ou
  si la fenêtre a bougé d'un quart (`shouldRedraw`) : un globe qui tremble ne
  repeint pas 40 000 points.

## Remonter vers un total

`rollUp(rows, { level, complete })` ne somme des mailles fines vers un niveau
plus grossier que si l'appelant déclare la partition complète. Sans cette
preuve, la réponse est `value: null` avec sa raison (`partition_incomplete`,
`mixed_series`). C'est le garde-fou contre le « PIB national recalculé à partir
de trois villes ».

## Ce qui manque pour aller jusqu'à la ville

- Le PIB n'a de mailles villes que là où la source en publie (Statistique
  Canada, un GRP australien) : ailleurs le niveau ville n'existe pas et
  `pickLevel` garde le niveau pays — c'est voulu, pas une panne.
- Macro Data publie les communes INSEE (35 000), les comtés chinois et les
  NUTS 3 : la maille ville y est réelle en France, partielle ailleurs.
- La heatmap est aujourd'hui un champ de points pondérés ; le rendu raster
  (dégradé, fondu) consomme `getHeatCells()` et reste à brancher côté
  visualisations.

## Vérifier

```bash
node --test src/data/resolutionLadder.test.mjs \
  src/layers/macro/policy.test.mjs src/layers/gdp/policy.test.mjs
```

Le nouveau module doit être déclaré dans `scripts/package-boundaries.json`
(packages `application-components` et `application-layer-construction`) pour
que `npm run check:boundaries` reste vert.
