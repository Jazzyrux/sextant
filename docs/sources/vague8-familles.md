# Vague 8 ATLAS — familles France : monuments, sols pollués, chaleur, EuroVelo, arrêts GTFS

Cinq familles livrées, une abandonnée avec blocage chiffré. Chaque couche
livrée est lue en entier à son activation (CSV POP en continu, pagination
ArcGIS complète, ZIP ou GeoJSON national entier, ou seul `stops.txt` des
agrégats GTFS en flux), sans plafond ni échantillonnage.
`public/atlas/open-bases-v8.js` charge les modules `open-bases-v8-*.js` ;
`services/pipeline/` et `public/data/` n’ont pas été modifiés.

Règle appliquée : une donnée localisable est toujours posée ; sans coordonnée,
le point est dérivé et la fiche le dit. Les linéaires sont posés avec leur
géométrie complète, tous sommets conservés, jamais en points.

## 1. Monuments historiques — `ouv-fr-monuments-historiques`

- Source : data.gouv.fr / ministère de la Culture, base POP Mérimée, CSV
  national `merimee.csv` (100 227 312 octets), lu en continu jusqu’à la
  dernière ligne. Le stockage S3 Culture n’envoie pas de CORS : la lecture
  navigateur passe par le relais `/api/atlas/wfs?url=…` du Worker
  (`scripts/site-worker.mjs`, hôte `ministere-culture.s3.sbg.io.cloud.ovh.net`,
  chemin `/POP/merimee.csv`).
- Bilan : **46 785 notices lues et posées** : **44 517** points publiés
  (coordonnées WGS 84) + **2 268** points dérivés au centre de la commune
  (`geo.api.gouv.fr`, table de repli des anciennes communes fusionnées). Les
  2 268 points dérivés sont déclarés dans la fiche (`pointDerive`, libellé
  « point dérivé au centre de la commune »).
- Géométrie parcellaire : le CSV POP ne publie aucune géométrie parcellaire ;
  le champ `Cadastre` est une référence textuelle, conservée dans la fiche.
  Aucun polygone parcellaire n’est inventé ni extrait d’une autre source.
- `nbval` : **100/100** sur 100 notices tirées au hasard ; contrôle des 2 268
  dérivés : **2 268/2 268**, écart strictement nul sur commune/centre.
- Commit : `fb574385324a3b6289717b15c296df9b7c48d67e`.

## 2. Sols pollués et SIS — `ouv-fr-sites-sols-pollues`, `ouv-fr-sites-sols-pollues-emprises`, `ouv-fr-sis`, `ouv-fr-sis-reperes`

- Source : Géorisques / data.gouv.fr, services ArcGIS FeatureServer 2025
  (`services.arcgis.com/d3voDfTFbHOCRwVR`), pagination complète
  `resultOffset` / `resultRecordCount=2000`, `orderByFields=OBJECTID`,
  jusqu’au total `returnCountOnly` ; aucun plafond.
- Bilan :
  - `ouv-fr-sites-sols-pollues` : **11 216 entités lues et posées**, 11 216
    points publiés, 6 pages ; aucun point dérivé ;
  - `ouv-fr-sites-sols-pollues-emprises` : **7 468 entités lues et posées**,
    7 468 polygones/multipolygones, 13 051 anneaux, 480 795 sommets, 4 pages ;
    aucun point dérivé ;
  - `ouv-fr-sis` : **5 518 entités lues et posées** en polygones (5 519 lues
    au total), 8 391 anneaux, 274 138 sommets, 3 pages ; aucun point dérivé
    dans cette couche ;
  - `ouv-fr-sis-reperes` : **1 entité lue et posée**, le SIS
    `SSP00069220101` (Nantes, code INSEE 44109) sans géométrie et aux
    coordonnées publiées invalides (`x_wgs84`/`y_wgs84` ≈ 0,0) ; point dérivé
    au centre de la commune (lat 47.2382, lon −1.5603), déclaré dans la fiche.
- `nbval` : **100/100** sur chacune des trois couches principales ; **1/1**
  sur le repère dérivé.
- Commit : `bb98bad6893ccff77d1f9594e67ee06f2cd08398`.

## 3. Carrières — famille abandonnée, blocage chiffré

Aucune couche livrée. Il n’existe pas de source nationale ouverte unique
réunissant carrières actives et anciennes :

- la base CARMA (BRGM, rapport RP-70597-FR) recense **104 037 carrières** dont
  **3 339 actives** fin 2020 ; elle n’est pas publiée en bloc ouvert ;
- sur data.gouv.fr, la recherche « carrières » rend **91 jeux**, tous
  régionaux, départementaux ou d’étude (exemples : BFC 275 carrières actives ;
  Grand Est 400 actives et 19 847 anciennes, hors couche ouverte) ;
- les services Géorisques ArcGIS n’exposent pas de service national carrières ;
- les points d’accès BRGM testés répondent 404 ou sont bloqués par un WAF
  (`Request Rejected`).

Le blocage est donc l’absence de source nationale ouverte, pas un plafond de
lecture.

## 4. Réseaux de chaleur — `ouv-fr-reseaux-chaleur`, `ouv-fr-reseaux-chaleur-sans-traces`

- Source : data.gouv.fr / France Chaleur Urbaine, ZIP national
  `171126-opendata-fcu.zip` (61 716 436 octets), lu en entier, sans plafond.
  Géométries sources en Lambert-93 (EPSG:2154), converties en WGS 84 sans
  retirer aucun sommet.
- Bilan :
  - `ouv-fr-reseaux-chaleur` : **1 035 réseaux lus et posés**, 267 724
    lignes, 2 217 548 sommets complets ; 1 035 tracés dessinés ;
  - `ouv-fr-reseaux-chaleur-sans-traces` : **217 réseaux lus et posés**,
    217 points publiés (réseaux sans tracé), convertis Lambert-93 → WGS 84 ;
  - aucun point dérivé.
- `nbval` : **100/100** sur chacune des deux couches.
- Commit : `bd3202bb63fa99f1d0567ea70c07a718fd73cd14`.

## 5. Véloroutes EuroVelo France — `ouv-fr-eurovelo-france`

- Source : data.gouv.fr ne publie aucun jeu national EuroVelo France
  (recherche « EuroVelo » : 1 seul résultat, EuroVelo 5 au Luxembourg ; les
  28 jeux « véloroutes » sont départementaux ou régionaux ; l’ancien jeu
  national on3V 2017 pointe vers `datacat.datalocale.fr`, DNS disparu).
  Repli documenté sur la source nationale ouverte officielle ADEME /
  Velodatamap (Réseau vélo et marche) : GeoJSON
  `eloroute_velodatamap_2026.geojson` (41 446 736 octets, 637 véloroutes),
  lu en entier.
- Bilan : **637 véloroutes lues**, **10 itinéraires EuroVelo France retenus et
  posés** (EV1, EV3, EV4, EV5, EV6, EV8, EV12, EV15, EV17, EV19) :
  **1 654 lignes**, **307 931 sommets complets**, y compris les géométries
  `GeometryCollection` de lignes ; aucun point dérivé, aucun point publié.
- `nbval` : **100/100** sur 100 sommets tirés au hasard ; contrôle exhaustif
  complémentaire : 10/10 itinéraires et 307 931/307 931 sommets identiques à
  la source.
- Commit : `52ea1608e4f105488bc2b7dd24be86d0db6cd0f6`.

## 6. Arrêts de transport collectif (GTFS agrégés) — 8 couches régionales + synthèse `ouv-fr-arrets-transport`

- Sources : les **8 agrégats régionaux GTFS** de transport.data.gouv.fr /
  data.gouv.fr (Oùra, Nouvelle-Aquitaine Mobilités, Fluo Grand Est,
  Destinéo / Aléop, Korrigo, JVMALIN, Atoumod, Île-de-France Mobilités).
  **Seule l’entrée `stops.txt` est extraite** de chaque archive ZIP ;
  `stop_times.txt` et `shapes.txt` ne sont jamais lus. Les 8 `stops.txt` font
  265 816 à 1 705 929 octets compressés et 1 074 633 à 5 057 156 octets
  décompressés (30 322 à 53 660 arrêts lus par région).
- Extraction en flux et mémoire maîtrisée :
  - les 7 serveurs qui acceptent HTTP Range reçoivent des requêtes Range sur
    le répertoire central, l’en-tête local et le seul segment compressé de
    `stops.txt` ; la décompression (`DecompressionStream('deflate-raw')`) et la
    lecture CSV se font en flux, sans archive en mémoire ;
  - Oùra ignore Range et répond HTTP 200 avec `Content-Length` (111 782 888
    octets au relevé, archive dynamique) : l’archive est parcourue en flux,
    les entrées précédentes (dont `shapes.txt`) sont sautées sans être
    conservées, et seule `stops.txt` (607 027 octets compressés, 2 470 074
    octets décompressés) est décompressée en flux ;
  - les 3 hôtes sans CORS (`mobi-iti-pdl.okina.fr`,
    `fr.ftp.opendatasoft.com`, `eu.ftp.opendatasoft.com`) passent par le relais
    `/api/atlas/wfs?url=…` ; le Worker (`scripts/site-worker.mjs`) accepte les
    8 hôtes GTFS et transmet `Range`, le statut 206 et `Content-Range`.
- Conversion : un point par arrêt (`stop_lat`, `stop_lon`), avec `stopId` /
  `stopName` (alias `stop_id` / `stop_name`), `region` et `reseau`
  (organisation du jeu agrégé ; `stops.txt` ne fournit pas d’`agency_id`).
  Les coordonnées absentes/invalides, les `(0,0)` et les arrêts hors emprise
  régionale ne sont pas posés ; ils sont comptés et déclarés dans `derived`.
  Aucun point dérivé. Les `stop_id` sources sont conservés tels quels (les
  espaces internes ne sont pas écrasés : `MOVIA:TOUL -  AVANCEE…` reste
  distinct de `MOVIA:TOUL - AVANCEE…`).
- Bilan par région (lus dans `stops.txt`, posés dans l’emprise, exclus) :
  - Auvergne-Rhône-Alpes : **30 322 lus**, **30 319 posés** (2 hors emprise,
    1 zéro), `nbval` 100/100 — commit `94c96e0c` (avec le lecteur ZIP en flux
    et le relais Range) ;
  - Nouvelle-Aquitaine : **44 972 lus**, **44 908 posés** (64 hors emprise),
    `nbval` 100/100 — commit `c13b83cc` ;
  - Grand Est : **43 297 lus**, **43 141 posés** (132 hors emprise, 24 zéros),
    `nbval` 100/100 — commit `0eed3784` ;
  - Pays de la Loire : **16 951 lus**, **16 757 posés** (194 hors emprise),
    `nbval` 100/100 — commit `26926091` ;
  - Bretagne : **29 307 lus**, **29 239 posés** (36 hors emprise, 32 zéros),
    `nbval` 100/100 — commit `8ec4125c` ;
  - Centre-Val de Loire : **17 450 lus**, **17 450 posés** (aucune exclusion),
    `nbval` 100/100 — commit `4510654b` ;
  - Normandie : **12 548 lus**, **12 503 posés** (45 hors emprise : liaisons
    maritimes et internationales), `nbval` 100/100 — commit `d1323a92` ;
  - Île-de-France : **53 660 lus**, **53 636 posés** (24 hors emprise),
    `nbval` 100/100 — commit `96a797a4` ;
  - synthèse `ouv-fr-arrets-transport` : **248 507 arrêts lus**, **247 953
    posés** (57 zéros, 497 hors emprise), **0 doublon** de `stop_id` dans les
    8 régions et tous feeds confondus, `nbval` 100/100 par région (800/800) —
    commit `2fe53e95`.
- `nbval` : pour chaque région, 100 arrêts tirés au hasard contrôlés contre
  le `stops.txt` source : `stop_id` présent, `stop_lat`/`stop_lon` exacts et
  présents, point dans la bbox régionale, aucun doublon d’identifiant dans
  l’échantillon ni dans la couche ; 800/800 contrôles valides.

## Contrôles

| Couche | Entités lues | Entités posées | `nbval` | Dessiné navigateur | Commit |
| --- | ---: | ---: | ---: | ---: | --- |
| `ouv-fr-monuments-historiques` | 46 785 notices | 46 785 (44 517 publiés + 2 268 dérivés) | 100/100 | 46 785 / 46 785, terminé | `fb574385` |
| `ouv-fr-sites-sols-pollues` | 11 216 sites | 11 216 points | 100/100 | 11 216 / 11 216, terminé | `bb98bad6` |
| `ouv-fr-sites-sols-pollues-emprises` | 7 468 emprises | 7 468 polygones | 100/100 | 7 468 / 7 468, terminé | `bb98bad6` |
| `ouv-fr-sis` | 5 519 SIS (5 518 polygones + 1 repère) | 5 518 polygones | 100/100 | 5 518 / 5 518, terminé | `bb98bad6` |
| `ouv-fr-sis-reperes` | 1 repère | 1 point dérivé (Nantes) | 1/1 | 1 / 1, terminé | `bb98bad6` |
| `ouv-fr-reseaux-chaleur` | 1 035 réseaux (267 724 lignes, 2 217 548 sommets) | 1 035 tracés | 100/100 | 1 035 / 1 035, terminé | `bd3202bb` |
| `ouv-fr-reseaux-chaleur-sans-traces` | 217 réseaux | 217 points | 100/100 | 217 / 217, terminé | `bd3202bb` |
| `ouv-fr-eurovelo-france` | 637 véloroutes (10 EuroVelo, 1 654 lignes, 307 931 sommets) | 10 itinéraires | 100/100 | 10 / 10, terminé | `52ea1608` |
| `ouv-fr-arrets-transport-auvergne-rhone-alpes` | 30 322 arrêts (`stops.txt`) | 30 319 points (2 hors emprise, 1 zéro) | 100/100 | 30 319 / 30 319, terminé | `94c96e0c` |
| `ouv-fr-arrets-transport-nouvelle-aquitaine` | 44 972 arrêts (`stops.txt`) | 44 908 points (64 hors emprise) | 100/100 | 44 908 / 44 908, terminé | `c13b83cc` |
| `ouv-fr-arrets-transport-grand-est` | 43 297 arrêts (`stops.txt`) | 43 141 points (132 hors emprise, 24 zéros) | 100/100 | 43 141 / 43 141, terminé | `0eed3784` |
| `ouv-fr-arrets-transport-pays-de-la-loire` | 16 951 arrêts (`stops.txt`) | 16 757 points (194 hors emprise) | 100/100 | 16 757 / 16 757, terminé | `26926091` |
| `ouv-fr-arrets-transport-bretagne` | 29 307 arrêts (`stops.txt`) | 29 239 points (36 hors emprise, 32 zéros) | 100/100 | 29 239 / 29 239, terminé | `8ec4125c` |
| `ouv-fr-arrets-transport-centre-val-de-loire` | 17 450 arrêts (`stops.txt`) | 17 450 points | 100/100 | 17 450 / 17 450, terminé | `4510654b` |
| `ouv-fr-arrets-transport-normandie` | 12 548 arrêts (`stops.txt`) | 12 503 points (45 hors emprise) | 100/100 | 12 503 / 12 503, terminé | `d1323a92` |
| `ouv-fr-arrets-transport-ile-de-france` | 53 660 arrêts (`stops.txt`) | 53 636 points (24 hors emprise) | 100/100 | 53 636 / 53 636, terminé | `96a797a4` |
| `ouv-fr-arrets-transport` | 248 507 arrêts (8 `stops.txt`) | 247 953 points (57 zéros, 497 hors emprise) | 100/100 × 8 régions | 247 953 / 247 953, terminé | `2fe53e95` |

Rendu navigateur réel (Chromium piloté, page de production `dist/` servie,
relais local pour le CSV POP et les archives GTFS) : pour chaque couche,
activation par la case de `#liveTray`, statut `chargée`, compteur annoncé
(catalogue) = compteur de `ATLAS_LIVE.entry` = `ATLAS_LIVE.progress.drawn` =
bandeau « Éléments réels dessinés », avec captures dans
`audit-shots/v8-ouv-fr-*.png` (dont `audit-shots/v8-ouv-fr-arrets-*.png` pour
les 9 couches GTFS, DVF masquée). Pour les 8 régions : 30 319 ; 44 908 ;
43 141 ; 16 757 ; 29 239 ; 17 450 ; 12 503 ; 53 636 points dessinés, et
247 953 pour la synthèse, aucune erreur console. Pour EuroVelo :
10/10 itinéraires, compteur 10, aucun point publié. Pour la chaleur :
1 035/1 035 tracés et 217/217 points. Les gestes, le relief, le fondu DVF et
les parcelles n’ont pas été modifiés.

`npm run lint:atlas`, `npm run check:boundaries` et `npm run build` sont à 0.
