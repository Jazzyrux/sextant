# Vague 7 ATLAS — six familles France lues en entier

Six familles nationales ajoutées à l’unique liste `Couches`, toutes lues
intégralement dans le WFS Géoplateforme (`data.geopf.fr/wfs/ows`, CORS `*`) par
pages GeoJSON `COUNT` adapté et `STARTINDEX` croissant, jusqu’au total annoncé
`totalFeatures`. Les pages sont demandées à l’activation de la couche ; aucun
fichier monolithique n’est chargé au démarrage. Aucune entité sans géométrie
n’a été rencontrée dans ces douze couches : tous les points et polygones sont
publiés, aucun point n’est dérivé.

Le chargeur `public/atlas/open-bases-v7.js` ajoute les familles au fil des
commits ; `layers-search.js` ne pointe que vers ce chargeur.

## 1. Sites classés — `ouv-fr-sites-classes`

- Source : WFS Géoplateforme, couche `patrinat_sc:sc` (INPN / PatriNat).
- Bilan : **2 657 entités lues et posées** ; 4 768 polygones, 6 847 anneaux,
  1 316 524 sommets ; `nbval` **100/100**.

## 2. Réserves biologiques — `ouv-fr-reserves-biologiques`

- Source : WFS Géoplateforme, couche `patrinat_rb:rb` (INPN / PatriNat).
- Bilan : **285 entités lues et posées** ; 579 polygones, 698 anneaux,
  114 402 sommets ; `nbval` **100/100**.

## 3. Zones humides — `ouv-fr-zones-humides-bcae`, `ouv-fr-zones-humides-ramsar`

- Sources : WFS Géoplateforme, couches `TOURBIERES_ZONES-HUMIDES.BCAE:bcae`
  (76 230 zones humides et tourbières BCAE 2) et `patrinat_ramsar:ramsar`
  (56 sites Ramsar, INPN / PatriNat).
- Bilan BCAE : **76 230 entités lues et posées** ; 76 230 polygones,
  83 745 anneaux, 2 132 379 sommets ; `nbval` **100/100**.
- Bilan Ramsar : **56 entités lues et posées** ; 466 polygones, 680 anneaux,
  220 188 sommets ; `nbval` **100/100**.

## 4. Labels touristiques — quatre couches points

- Source : WFS Géoplateforme, couche `LABELS.TOURISTIQUES` (édition
  2026-12-01) :
  - `ouv-fr-labels-stations-classees` : **500 entités lues et posées**,
    500 points ; `nbval` **100/100** ;
  - `ouv-fr-labels-stations-vertes` : **552 entités lues et posées**,
    552 points ; `nbval` **100/100** ;
  - `ouv-fr-labels-villages-etape` : **79 entités lues et posées**, 79 points ;
    `nbval` **100/100** ;
  - `ouv-fr-labels-communes-touristiques` : **1 429 entités lues et posées**,
    1 429 points ; `nbval` **100/100**.

## 5. Points de rencontre de secours en forêt — `ouv-fr-prsf`

- Source : WFS Géoplateforme, couche `PROTECTEDAREAS.PRSF:prsf` (édition
  2026-10-01).
- Bilan : **25 137 entités lues et posées**, 25 137 points ; `nbval`
  **100/100**.

## 6. Patrimoine mondial, Grands Sites et Géoparcs

- Sources : WFS Géoplateforme, couches `patrinat_bpm:Bien_patrimoine_mondial_UNESCO`,
  `patrinat_gsf:gsf` et `patrinat_geoparc:geoparc` (INPN / PatriNat).
- Bilan UNESCO (`ouv-fr-unesco-patrimoine-mondial`) : **7 entités lues et
  posées** ; 18 polygones, 20 anneaux, 55 246 sommets ; `nbval` **100/100**.
- Bilan Grands Sites (`ouv-fr-grands-sites-france`) : **42 entités lues et
  posées** ; 92 polygones, 133 anneaux, 133 857 sommets ; `nbval` **100/100**.
- Bilan Géoparcs (`ouv-fr-geoparcs`) : **9 entités lues et posées** ;
  37 polygones, 42 anneaux, 103 907 sommets ; `nbval` **100/100**.

## 7. Contrôles

| Couche | Entités lues | Entités posées | `nbval` |
| --- | ---: | ---: | ---: |
| `ouv-fr-sites-classes` | 2 657 | 2 657 | 100/100 |
| `ouv-fr-reserves-biologiques` | 285 | 285 | 100/100 |
| `ouv-fr-zones-humides-bcae` | 76 230 | 76 230 | 100/100 |
| `ouv-fr-zones-humides-ramsar` | 56 | 56 | 100/100 |
| `ouv-fr-labels-stations-classees` | 500 | 500 | 100/100 |
| `ouv-fr-labels-stations-vertes` | 552 | 552 | 100/100 |
| `ouv-fr-labels-villages-etape` | 79 | 79 | 100/100 |
| `ouv-fr-labels-communes-touristiques` | 1 429 | 1 429 | 100/100 |
| `ouv-fr-prsf` | 25 137 | 25 137 | 100/100 |
| `ouv-fr-unesco-patrimoine-mondial` | 7 | 7 | 100/100 |
| `ouv-fr-grands-sites-france` | 42 | 42 | 100/100 |
| `ouv-fr-geoparcs` | 9 | 9 | 100/100 |

`npm run lint:atlas`, `npm run check:boundaries` et `npm run build` sont à 0.
