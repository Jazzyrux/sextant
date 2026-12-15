# Vague 8 ATLAS — familles France : monuments, sols pollués, chaleur, EuroVelo

Quatre familles livrées, deux abandonnées avec blocage chiffré. Chaque couche
livrée est lue en entier à son activation (CSV POP en continu, pagination
ArcGIS complète, ZIP ou GeoJSON national entier), sans plafond ni
échantillonnage. `public/atlas/open-bases-v8.js` charge les modules
`open-bases-v8-*.js` ; `services/pipeline/` et `public/data/` n’ont pas été
modifiés.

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

## 6. Arrêts de transport collectif (GTFS agrégés) — famille abandonnée, blocage chiffré

Aucune couche livrée : les sources agrégées dépassent le volume d’une lecture
entière navigateur sans plafond, et il n’existe pas de fichier national
agrégé par réseau avec lignes et points complets.

- Jeu national « Arrêts de transport en France » (data.gouv.fr
  `651d2ece3af956b8dd0d7648`) : **1 CSV de 436 967 705 octets**, sans champ
  région et sans géométrie de lignes (`shapes`), donc inutilisable pour des
  lignes et points complets par réseau ou région.
- Point d’accès national : **820 jeux GTFS** recensés, majoritairement un
  réseau par jeu ; aucun agrégat national par réseau.
- **8 agrégats régionaux GTFS** identifiés (Auvergne-Rhône-Alpes,
  Nouvelle-Aquitaine, Grand Est, Pays de la Loire, Bretagne, Normandie,
  Centre-Val de Loire, Île-de-France). Pour les 7 dont la taille est annoncée :
  - ZIP compressés : **41 255 473 à 175 305 495 octets** (41,3 à 175,3 Mo ;
    Auvergne-Rhône-Alpes est servi en flux sans `Content-Length`) ;
  - `shapes.txt` décompressé : **131 011 618 à 415 165 246 octets**
    (131 à 415 Mo) ;
  - `stops.txt` décompressé : **1 074 633 à 5 057 156 octets** (1,07 à
    5,06 Mo) ;
  - `stop_times.txt` décompressé : **131 788 792 à 1 228 151 719 octets**
    (132 Mo à 1,23 Go).
- Les autres régions ne proposent que des réseaux régionaux ou urbains
  séparés (Occitanie, Hauts-de-France, Provence, Bourgogne-Franche-Comté,
  Corse et Outre-mer), pas d’agrégat GTFS complet. Livrer un extrait ou un
  seul réseau contournerait la règle « aucun plafond » ; la famille est donc
  remontée comme blocage chiffré, pas comme limite assumée.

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

Rendu navigateur réel (Chromium piloté, page de production `dist/` servie,
relais local pour le CSV POP) : pour chaque couche, activation par la case de
`#liveTray`, statut `chargée`, compteur annoncé = compteur dessiné dans
`ATLAS_LIVE.progress` et dans le bandeau « Éléments réels dessinés », avec
captures dans `audit-shots/v8-ouv-fr-*.png`. Pour EuroVelo : 10/10 itinéraires,
compteur 10, aucun point publié. Pour la chaleur : 1 035/1 035 tracés et
217/217 points. Les gestes, le relief, le fondu DVF et les parcelles n’ont pas
été modifiés.

`npm run lint:atlas`, `npm run check:boundaries` et `npm run build` sont à 0.
