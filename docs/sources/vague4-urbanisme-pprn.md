# Vague 4 ATLAS — urbanisme et PPRN lus en entier

Deux familles ajoutées à la liste `Couches` : les documents d'urbanisme du
Géoportail de l'urbanisme (PLU / PLUi) et les plans de prévention des risques
naturels (zonage et périmètre). Le module partagé
`public/atlas/open-bases-v4.js` porte les lecteurs WFS GML 3.2, Atom shapefile
et GeoJSON ; `layers-search.js` le charge avant DOMContentLoaded avec les
fichiers de famille et les onze morceaux de configuration PPRN.

Le Worker du site (`scripts/site-worker.mjs`) ajoute le relais
`/api/atlas/wfs?url=…`, limité aux hôtes GeoIDE, DatARA, Atom GeoIDE et Grand
Lyon. Il sert les mêmes octets que la source, sans CORS. En Node, les tests
lisent directement.

## 1. PLU / PLUi — `ouv-fr-plu-zonage` et `ouv-fr-plu-prescriptions-lineaires`

- Source : WFS national du Géoportail de l'urbanisme,
  `https://data.geopf.fr/wfs/ows`, couches `wfs_du:zone_urba` et
  `wfs_du:prescription_lin` (Géoplateforme, CORS `*`).
- Volume annoncé et lu : **1 350 427 zones de PLU / PLUi** et
  **4 276 554 prescriptions linéaires**. Pagination JSON `COUNT=5000`,
  `STARTINDEX` croissant, jusqu'à `totalFeatures` ; aucun plafond.
- Géométrie : chaque zone garde tous ses anneaux et sommets (`MultiPolygon`) ;
  chaque prescription garde sa ligne complète (`MultiLineString`). Aucun point
  dérivé dans ces deux couches : la source publie la géométrie.
- Les 1 926 fiches data.gouv « PLU » sont les reprises départementales du même
  flux GPU (WFS/WMS GeoIDE) : le flux national est lu une seule fois, sans
  double comptage.

## 2. PPRN — zonage réglementaire · 177 fiches

- Source : data.gouv.fr, **177 fiches** « zonages réglementaires PPRN »
  (DDT / DREAL), rattachées à **49 cartes ou couches** (51 fiches) : WFS
  GeoIDE, WFS DatARA, archives Atom GeoIDE et GeoJSON Grand Lyon.
- Volume : **169 071 polygones** (88 354 entités polygonales, 250 069 anneaux,
  19 299 565 sommets) lus en entier. Les lots GeoIDE passent à 5 000 entités ;
  une page vide avant le total annoncé est relancée, jamais comptée comme une
  fin de couche.
- **126 fiches** sans géométrie lisible sont posées dans
  `ouv-fr-pprn-zonage-reperes` : **126 points dérivés** au centre de l'emprise
  data.gouv, avec le serveur et l'erreur dans le libellé.
- Blocages chiffrés :
  - **118 fiches Ardèche** : l'ancien DatARA `mapservwfs` renvoie du HTML
    Angular, la couche est absente du WFS global `datacarto` (HTTP 401) et
    l'API de téléchargement répond HTTP 400.
  - **4 fiches GeoIDE** : 1 HTTP 500, 1 réponse vide après 55 s, 2 réponses
    sans `FeatureCollection`.
  - **2 fiches Haute-Savoie** : archive Atom sans fichier `.shp` (MapInfo TAB
    seule).
  - **1 fiche Aude** : Picto Occitanie refuse l'accès (HTTP 403).
  - **1 fiche sans ressource** dans data.gouv.

## 3. PPRN — périmètre · 679 fiches

- Source : data.gouv.fr, **679 fiches** « périmètre PPRN », rattachées à
  **482 cartes ou couches** (499 fiches) : WFS GeoIDE, archives Atom et
  GeoJSON Grand Lyon.
- Volume : **11 601 polygones** (3 113 entités polygonales, 23 686 anneaux,
  7 543 632 sommets) lus en entier.
- **180 fiches** sans géométrie lisible sont posées dans
  `ouv-fr-pprn-perimetre-reperes` : **180 points dérivés** au centre de
  l'emprise data.gouv, avec le serveur et l'erreur dans le libellé.
- Blocages chiffrés :
  - **128 fiches GeoIDE** : HTTP 500, backend MapServer HTTP 400.
  - **34 fiches Atom** : archive sans fichier `.shp` (MapInfo TAB seule).
  - **4 fiches GeoIDE** : couche vide (0 entité).
  - **14 fiches** : 7 sans ressource, 2 shapefiles non WFS, 1 ZIP, 1 ZIP+ZIP,
    1 GeoPackage, 1 ancien DatARA, 1 carte DatARA en erreur.

## 4. Vérification — 100 valeurs tirées au hasard par source

Une valeur est tirée au hasard dans les enregistrements de chaque couche, puis
contrôlée : anneaux et sommets finis, longitude/latitude dans les bornes, ligne
complète pour les prescriptions. Pour le GPU, 100 entités sont tirées au hasard
dans la première page de 5 000 entités de chaque couche.

| Source | Vérification |
| --- | ---: |
| PPRN zonage — polygones | 100/100 |
| PPRN zonage — repères | 100/100 |
| PPRN périmètre — polygones | 100/100 |
| PPRN périmètre — repères | 100/100 |
| PLU / PLUi — zonage | 100/100 |
| PLU / PLUi — prescriptions linéaires | 100/100 |

Contrôles du dépôt : `npm run lint:atlas` — 0 ; `npm run check:boundaries` — 0 ;
`npm run build` — 0.
