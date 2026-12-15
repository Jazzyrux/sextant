# Vague 2 ATLAS — territoires, mobilité, risques

Six familles demandées pour la liste `Couches` de `public/atlas/open-bases.js`.
Le module d'extension `public/atlas/open-bases-v2.js` enregistre les couches
dans `window.ATLAS_OPEN_BASES` sans réécrire le catalogue existant ; il est
chargé avant DOMContentLoaded par `layers-search.js`, avec les fichiers de
famille dans l'ordre demandé. Chaque lecteur lit la source jusqu'à la
dernière ligne, page ou entité.

## 1. IRVE — bornes de recharge (`ouv-fr-irve`)

- Source : data.gouv.fr, « Base nationale des IRVE data.gouv (données
  statiques) » (`5448d3e0c751df01f85d0572`), relais national du jeu Géo2France
  `66c2ff074ea0a9d2ba6a6273`.
- Fichier : consolidation Etalab v2.3.1 du 15/12/2026, CSV 119 030 792 octets,
  lu en continu jusqu'à la dernière ligne.
- Volume : **171 167 lignes lues, 171 167 points de charge géolocalisés**
  (`coordonneesXY`, repli `consolidated_longitude`/`consolidated_latitude`),
  aucun point dérivé, aucun plafond.
- Fichier : `public/atlas/open-bases-v2-irve.js`.

## 2. Aires de covoiturage (`ouv-fr-covoiturage`)

- Source : data.gouv.fr, « Aires de covoiturage en France »
  (`5bcf4595634f412cc744840c`), fichier XLSX national consolidé par BlaBlaCar,
  millésime 2018, 274 711 octets. Le ZIP et la feuille XML sont lus dans le
  navigateur, sans bibliothèque externe.
- Volume : **2 191 lignes lues, 2 191 aires et parkings géolocalisés**
  (`Latitude`/`Longitude`), aucun point dérivé.
- Fichier : `public/atlas/open-bases-v2-covoiturage.js`.

## 3. ICPE (`ouv-fr-icpe`)

- Source : Géorisques / BRGM, « Installations classées pour la protection de
  l'environnement (ICPE) - France métropolitaine et DROM »
  (`66631f6d5ff38efa62d385ac`).
- L'export CSV global est plafonné à 6 000 lignes par l'API : il est écarté.
  Le lecteur lit les **107 exports CSV départementaux** (archives ZIP,
  CSV Windows-1252, 28 026 970 octets décompressés côté serveur), sans
  plafond, en quatre lectures parallèles.
- Volume : **135 950 lignes lues, 135 950 installations géolocalisées**
  (longitude/latitude publiées), aucun point dérivé.
- Blocage chiffré : l'API v1 compte **139 192 installations**, soit **3 242
  lignes sans département ni coordonnée** qui ne figurent pas dans les exports
  départementaux ; elles sont nommées dans la fiche et ne sont pas inventées.
- Fichier : `public/atlas/open-bases-v2-icpe.js`.

## 4. PPRN — zonage et périmètre (non posés)

Le zonage réglementaire détaillé et le périmètre par plan ne sont pas posés :
aucune source nationale lisible en entier dans le navigateur n'est ouverte.

- Zonage : **177 fiches** data.gouv « zonages réglementaires PPRN », **162
  avec WFS** (44 cartes GeoIDE uniques). Le WFS GeoIDE n'envoie pas d'en-tête
  CORS (`Access-Control-Allow-Origin` absent) et coupe les lots au-delà de
  2 entités (~5–6 s). **145 fiches Ardèche** pointent vers
  `carto.open-datara.fr/cgi-bin/mapservwfs`, qui renvoie une application
  Angular HTML.
- Périmètre : **679 fiches** « périmètre PPRN », **608 avec WFS** (612 cartes
  uniques), même WFS GeoIDE sans CORS et même coupure par lots.
- API Géorisques v2 PPR : jeton Cerbère requis. Le WFS public Géorisques
  n'expose que **16 couches `PPRN_COMMUNE_*`** (couverture communale, pas le
  zonage) : 500 communes pour inondation approuvé = 4,7 Mo / 27 s, 500 pour
  mouvement approuvé = 13,4 Mo / 40 s ; une lecture nationale complète serait
  trop lourde et ne remplacerait pas le zonage.
- Aucun point n'est inventé, aucun polygone partiel n'est publié.

## 5. Zones de bruit stratégiques et TRI (`ouv-fr-tri`)

- TRI : WFS public Géorisques `ms:LIMITETRI_FXX/GLP/GUY/MTQ/MYT/REU`
  (CORS `*`), pagination `COUNT=100&STARTINDEX=`, GML 3.2,
  `SRSNAME=EPSG:4326` avec axe latitude-longitude remis en longitude-latitude.
- Volume : **128 TRI lus en entier** (111 FXX, 2 GLP, 1 GUY, 1 MTQ, 1 MYT,
  12 REU), **918 polygones entiers, 861 192 sommets**, tous anneaux conservés,
  aucun point dérivé.
- Zones de bruit stratégiques : non posées. Blocage chiffré :
  - **42 jeux** « zones de bruit stratégiques » (84 ressources WFS) et
    **155 jeux** « cartes de bruit stratégiques » (300 ressources WFS) ;
    les cartes WFS GeoIDE sont sans en-tête CORS et coupées par lots
    (10 entités = 8,0 s pour la carte autoroute type A de jour) ;
  - le jeu national Cerema (`67ed4eea6f9ca69ddb4ed961`) est fait de **97
    archives ZIP départementales, 525,2 Mo de shapefiles**, sans WFS national ;
  - le service ArcGIS Cerema `cartagene.cerema.fr` est en `TilesOnly`
    (query, FeatureServer et WFS indisponibles, erreur 500).
- Fichier : `public/atlas/open-bases-v2-bruit-tri.js`.

## 6. Recensement des équipements sportifs — RES (`ouv-fr-res`)

- Source : data.gouv.fr, « Data ES - Recensement des équipements sportifs et
  lieux de pratique (Complet) » (`6a5036faf53d94a0ff7fa58f`), ministère des
  Sports, MAJ 2026-12-14 ; le jeu Géo2France `6892aaf0e2d522cdf0bc20b5`
  pointe vers le même recensement (WMS `dataes_sat`).
- Fichier : export CSV ODS complet, 354 545 927 octets, séparateur `;`,
  lu en continu jusqu'à la dernière ligne (champs entre guillemets avec sauts
  de ligne recollés).
- Volume : **333 623 lignes lues, 333 623 équipements posés** :
  - **332 404 géolocalisés** par la source (`equip_x`/`equip_y` WGS 84) ;
  - **1 219 points dérivés** au centre de la commune (`new_code`) fourni par
    `geo.api.gouv.fr` : 1 215 lignes sans coordonnée + 4 coordonnées `(0,0)`
    invalides (Ax-les-Thermes `09032` x2, Bassignac-le-Haut `19018` x2) ;
  - 0 sans localisation ; méthode déclarée dans la fiche.
- Fichier : `public/atlas/open-bases-v2-res.js`.

## Contrôles

- `npm run lint:atlas` : 0.
- `npm run check:boundaries` : 0.
- `npm run build` : 0.
- Chaque lecteur a été exécuté en Node sur la source complète (IRVE 171 167,
  covoiturage 2 191, ICPE 135 950, TRI 128, RES 333 623) ; aucun plafond.
