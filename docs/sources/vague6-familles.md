# Vague 6 ATLAS — servitudes surfaciques et ZAER, lues en entier

Deux familles nationales ajoutées à l’unique liste `Couches`, lues intégralement
dans le WFS Géoplateforme (`data.geopf.fr/wfs/ows`, CORS `*`) par pages GeoJSON
`COUNT` adapté et `STARTINDEX` croissant, jusqu’au total annoncé
`totalFeatures`. Une page vide ou en échec avant ce total est redemandée, puis
découpée en pages plus petites : aucune entité, aucun anneau ni aucun sommet
n’est abandonné. Les pages sont téléchargées à la demande, au moment où la
couche est activée ; aucun fichier monolithique de 1 M d’entités n’est chargé
au démarrage de la page.

Le module partagé `public/atlas/open-bases-v6.js` porte le lecteur WFS
surfacique (`lireWfsPolygones`) : pagination complète, pages en parallèle,
contrôle final `vus === annonce`, tous les anneaux et sommets conservés, aucun
point dérivé dans les couches surfaciques.

## 1. Servitudes d’utilité publique surfaciques

### `ouv-fr-sup-assiettes-surfaciques`

- Source : WFS Géoplateforme, couche `wfs_sup:assiette_sup_s`
  (140 630 assiettes surfaciques de servitudes d’utilité publique).
- Bilan : **140 630 entités lues**, **140 629 polygones posés**,
  **264 667 polygones**, **399 714 anneaux**, **83 646 087 sommets**.
- 1 entité sur 140 630 a une géométrie `null` (`AC4bis_AvapGIVET_20200306_ass`,
  partition `210801734_SUP_08190_AC4bis`, commune de Givet 08190) : elle est
  posée dans la couche de repères ci-dessous, point dérivé au centre de Givet.
- `nbval` : **100/100**.

### `ouv-fr-sup-generateurs-surfaciques`

- Source : WFS Géoplateforme, couche `wfs_sup:generateur_sup_s`
  (65 492 générateurs surfaciques de servitudes d’utilité publique).
- Bilan : **65 492 entités lues**, **65 481 polygones posés**,
  **177 102 polygones**, **305 000 anneaux**, **53 649 793 sommets**.
- 11 entités sur 65 492 ont une géométrie `null`, sans code commune dans
  leurs propriétés : `SUP_81_EL3` (2), `SUP_65_EL3` (3), `SUP_33_EL3` (5),
  `SUP_FR_EL3` (1). Elles restent bloquées : pas de géométrie, pas de code
  commune, seulement un code département ou national ; aucun point n’est
  inventé pour elles.
- `nbval` : **100/100**.

### `ouv-fr-sup-assiettes-surfaciques-reperes`

- 1 point dérivé au centre de la commune de Givet (08190), point dérivé
  déclaré dans le libellé et la fiche ; API géo `geo.api.gouv.fr`.
- `nbval` : **100/100** (1 entité, 100 tirages avec remise).

## 2. ZAER — zones d’accélération des énergies renouvelables

### `ouv-fr-zaer`

- Source : WFS Géoplateforme, couche `zaer:zaer` (1 120 128 entités, tous
  départements ; lecture par pages WFS `COUNT=5000`, `STARTINDEX` croissant).
- Bilan : **1 120 128 entités lues**, **1 120 051 polygones posés**,
  **1 329 054 polygones**, **1 428 106 anneaux**, **46 119 454 sommets**.
- 77 entités sur 1 120 128 ont une géométrie `null` ; toutes portent un code
  commune `cog` (40 communes distinctes) et sont posées dans la couche de
  repères ci-dessous, point dérivé au centre de chaque commune.
- `nbval` : **100/100**.

### `ouv-fr-zaer-reperes`

- 77 points dérivés au centre de commune (API géo `geo.api.gouv.fr`), pour les
  77 entités ZAER sans géométrie ; libellé et fiche déclarent le point dérivé.
- `nbval` : **100/100** (77 entités, 100 tirages avec remise).

## 3. Contrôles

| Couche | `nbval` |
| --- | ---: |
| `ouv-fr-sup-assiettes-surfaciques` | 100/100 |
| `ouv-fr-sup-generateurs-surfaciques` | 100/100 |
| `ouv-fr-sup-assiettes-surfaciques-reperes` | 100/100 |
| `ouv-fr-zaer` | 100/100 |
| `ouv-fr-zaer-reperes` | 100/100 |

`npm run lint:atlas`, `npm run check:boundaries` et `npm run build` sont à 0.
