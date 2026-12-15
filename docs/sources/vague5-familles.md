# Vague 5 ATLAS — cinq familles France encore absentes de Couches

Cinq familles nationales sont ajoutées à l’unique liste `Couches`. Toutes
viennent du WFS Géoplateforme (`data.geopf.fr/wfs/ows`, CORS `*`), lu en
entier par pages GeoJSON `COUNT=2000`, `STARTINDEX` croissant, jusqu’au total
annoncé `totalFeatures`. Une page vide avant ce total est réessayée, jamais
comptée comme une fin. Aucun plafond, aucun point inventé : points, lignes
complètes et anneaux sont conservés tels quels.

Le module partagé `public/atlas/open-bases-v5.js` porte le lecteur WFS JSON ;
chaque famille a son fichier `open-bases-v5-*.js`, chargé avant
DOMContentLoaded par `layers-search.js`.

## 1. Gares de voyageurs — `ouv-fr-gares-voyageurs`

- Source : WFS Géoplateforme, couche
  `UTILIYANDGOVERNMENTALSERVICES.IGN.POI.GARES:gares` (IGN / SNCF) ;
  jeu data.gouv « Gares de voyageurs ».
- Volume : **7 476 points** lus en entier.
- Méthode : un point par gare, coordonnées WGS 84 publiées ; aucun point
  dérivé.

## 2. Forêts publiques ONF — `ouv-fr-forets-publiques`

- Source : WFS Géoplateforme, couche
  `ONF.FORETS_PUBLIQUES:ONF_FORETS_PUBLIQUES` (ONF, régime forestier).
- Volume : **17 445 forêts publiques** (62 634 polygones, 78 871 anneaux,
  11 404 107 sommets) lues en entier.
- Méthode : polygones publiés en WGS 84 ; aucun point dérivé.

## 3. Parcs naturels régionaux et nationaux — `ouv-fr-pnr`, `ouv-fr-pn`

- Sources : WFS Géoplateforme, couches `patrinat_pnr:pnr` (INPN / PatriNat)
  et `patrinat_pn2:pn` (cœurs et aires d’adhésion).
- Volumes : **60 parcs naturels régionaux** (219 polygones, 326 anneaux,
  795 386 sommets) et **26 parcs nationaux** (202 polygones, 434 anneaux,
  459 995 sommets), lus en entier.
- Méthode : polygones publiés en WGS 84 ; aucun point dérivé.

## 4. Cartes communales — `ouv-fr-cartes-communales`

- Source : WFS Géoplateforme du Géoportail de l’urbanisme, couche
  `wfs_du:secteur_cc`.
- Volume : **25 637 secteurs de carte communale** (28 453 polygones,
  47 545 anneaux, 5 746 890 sommets) lus en entier.
- Méthode : polygones publiés en WGS 84, tous anneaux et sommets ; aucun
  point dérivé.
