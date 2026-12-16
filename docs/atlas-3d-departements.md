# Relevé des 101 départements exercés — 3D des bâtiments et relief

- URL publique mesurée : https://sextant-application-wgbp6l.freebuff.site
- Déploiement associé : `prod-20261216-dom-relief-raw-1`
- Tête de `main` mesurée : `e8747c96e74e277d1d1d91e04abf2fb9d4766484`
- Branche relief `terrain-data` : `cf3b49e6f86eefc30934c9d435e01701276c55a2` (493 tuiles DOM z7/z9/z11, 0 absente, 0 invalide ; 22841904 octets)
- Date de mesure : 2026-12-16T03:14:55.698Z → 2026-12-16T03:23:57.360Z (UTC)
- Fichier de données complet (liste des tuiles comprises) : `docs/atlas-3d-departements.json`

## Synthèse

- 101 départements exercés, 101 avec résultat complet ; 5 DOM.
- Somme annoncée : 82983782 · chargée : 1544998 · dessinée : 628194 · tuiles utilisées : 1302.
- Départements et emprises découverts à l’exécution via geo.api.gouv.fr et le WFS ADMINEXPRESS (aucun code départemental figé).
- Mesures lues dans ATLAS_BUILDINGS.stats(), ATLAS_BUILDINGS.tiles() (tuiles prêtes) et ATLAS_TERRAIN.debug() après chargement du relief et des tuiles BD TOPO.
- Dans le JSON, `tuilesUtilisees` liste les tuiles BD TOPO au zoom 15 au format `x/y` (chaque tuile = `15/x/y`).

### Relief DOM publié et lu

| Code | Département | Commune suivie | Résolution z11 | Tuiles z11 | Tuiles DOM | Chargées | Dessinées | Relief lu |
|---|---|---|---:|---:|---:|---:|---:|---|
| 971 | Guadeloupe | Les Abymes | 73.41 m/px | 25 | 30/30 | 11316 | 6720 | z11, 9 tuile(s) BD TOPO |
| 972 | Martinique | Fort-de-France | 73.96 m/px | 16 | 21/21 | 22648 | 6720 | z11, 6 tuile(s) BD TOPO |
| 973 | Guyane | Cayenne | 76.26 m/px | 378 | 414/414 | 2865 | 1594 | z11, 6 tuile(s) BD TOPO |
| 974 | La Réunion | Saint-Denis | 71.3 m/px | 16 | 21/21 | 10582 | 4620 | z11, 8 tuile(s) BD TOPO |
| 976 | Mayotte | Mamoudzou | 74.53 m/px | 6 | 8/8 | 5072 | 4236 | z11, 6 tuile(s) BD TOPO |

## Les 101 départements

| Code | Département | Commune suivie | Annoncées | Chargées | Dessinées | Tuiles | Relief | Date (UTC) | Tête |
|---|---|---|---:|---:|---:|---:|---|---|---|
| 01 | Ain | Bourg-en-Bresse | 1359007 | 11606 | 4620 | 15 | z11 | 2026-12-16T03:15:00.356Z | `e8747c96` |
| 02 | Aisne | Saint-Quentin | 975959 | 24898 | 7140 | 12 | z11 | 2026-12-16T03:15:04.275Z | `e8747c96` |
| 03 | Allier | Montluçon | 688966 | 16373 | 3360 | 12 | z11 | 2026-12-16T03:15:07.617Z | `e8747c96` |
| 04 | Alpes-de-Haute-Provence | Manosque | 381562 | 11889 | 3780 | 12 | z11 | 2026-12-16T03:15:10.708Z | `e8747c96` |
| 05 | Hautes-Alpes | Gap | 317092 | 8220 | 3780 | 12 | z11 | 2026-12-16T03:15:13.875Z | `e8747c96` |
| 06 | Alpes-Maritimes | Nice | 615598 | 8844 | 4200 | 10 | z11 | 2026-12-16T03:15:17.096Z | `e8747c96` |
| 07 | Ardèche | Annonay | 799816 | 7586 | 3360 | 12 | z11 | 2026-12-16T03:15:20.871Z | `e8747c96` |
| 08 | Ardennes | Charleville-Mézières | 405826 | 16271 | 3360 | 20 | z11 | 2026-12-16T03:15:25.145Z | `e8747c96` |
| 09 | Ariège | Pamiers | 432205 | 9817 | 4620 | 12 | z11 | 2026-12-16T03:15:28.455Z | `e8747c96` |
| 10 | Aube | Troyes | 438432 | 24084 | 2100 | 16 | z11 | 2026-12-16T03:15:32.588Z | `e8747c96` |
| 11 | Aude | Narbonne | 859864 | 19139 | 6300 | 12 | z11 | 2026-12-16T03:15:36.462Z | `e8747c96` |
| 12 | Aveyron | Rodez | 940408 | 9070 | 4200 | 15 | z11 | 2026-12-16T03:15:40.110Z | `e8747c96` |
| 13 | Bouches-du-Rhône | Marseille | 1557156 | 30916 | 3360 | 12 | z11 | 2026-12-16T03:15:44.201Z | `e8747c96` |
| 14 | Calvados | Caen | 751263 | 14603 | 4200 | 16 | z11 | 2026-12-16T03:15:48.155Z | `e8747c96` |
| 15 | Cantal | Aurillac | 347662 | 6608 | 4620 | 12 | z11 | 2026-12-16T03:15:51.161Z | `e8747c96` |
| 16 | Charente | Angoulême | 817915 | 19584 | 3780 | 12 | z11 | 2026-12-16T03:15:54.199Z | `e8747c96` |
| 17 | Charente-Maritime | La Rochelle | 1413846 | 19922 | 9240 | 12 | z11 | 2026-12-16T03:15:58.073Z | `e8747c96` |
| 18 | Cher | Bourges | 635502 | 18151 | 3360 | 15 | z11 | 2026-12-16T03:16:04.525Z | `e8747c96` |
| 19 | Corrèze | Brive-la-Gaillarde | 513892 | 16819 | 3780 | 12 | z11 | 2026-12-16T03:16:07.939Z | `e8747c96` |
| 21 | Côte-d'Or | Dijon | 597286 | 18407 | 7140 | 12 | z11 | 2026-12-16T03:16:12.135Z | `e8747c96` |
| 22 | Côtes-d'Armor | Saint-Brieuc | 964124 | 14650 | 3780 | 15 | z11 | 2026-12-16T03:16:15.740Z | `e8747c96` |
| 23 | Creuse | Guéret | 383427 | 7189 | 3780 | 12 | z11 | 2026-12-16T03:16:19.203Z | `e8747c96` |
| 24 | Dordogne | Périgueux | 1060589 | 16434 | 3780 | 12 | z11 | 2026-12-16T03:16:22.366Z | `e8747c96` |
| 25 | Doubs | Besançon | 487457 | 10181 | 3360 | 12 | z11 | 2026-12-16T03:16:25.375Z | `e8747c96` |
| 26 | Drôme | Valence | 1049429 | 16322 | 4200 | 12 | z11 | 2026-12-16T03:16:28.390Z | `e8747c96` |
| 27 | Eure | Évreux | 1120238 | 12183 | 5040 | 12 | z11 | 2026-12-16T03:16:31.482Z | `e8747c96` |
| 28 | Eure-et-Loir | Chartres | 736474 | 19800 | 3780 | 20 | z11 | 2026-12-16T03:16:35.793Z | `e8747c96` |
| 29 | Finistère | Brest | 986169 | 11048 | 4200 | 12 | z11 | 2026-12-16T03:16:38.862Z | `e8747c96` |
| 2A | Corse-du-Sud | Ajaccio | 179886 | 5105 | 2620 | 12 | z11 | 2026-12-16T03:16:42.595Z | `e8747c96` |
| 2B | Haute-Corse | Bastia | 237709 | 4986 | 2979 | 12 | z11 | 2026-12-16T03:16:45.705Z | `e8747c96` |
| 30 | Gard | Nîmes | 1443554 | 22770 | 14293 | 12 | z11 | 2026-12-16T03:16:55.181Z | `e8747c96` |
| 31 | Haute-Garonne | Toulouse | 1678949 | 29605 | 12951 | 15 | z11 | 2026-12-16T03:17:03.862Z | `e8747c96` |
| 32 | Gers | Auch | 533383 | 12298 | 8405 | 12 | z11 | 2026-12-16T03:17:08.986Z | `e8747c96` |
| 33 | Gironde | Bordeaux | 1781160 | 35291 | 18925 | 12 | z11 | 2026-12-16T03:17:20.205Z | `e8747c96` |
| 34 | Hérault | Montpellier | 1027466 | 10439 | 7168 | 12 | z11 | 2026-12-16T03:17:24.523Z | `e8747c96` |
| 35 | Ille-et-Vilaine | Rennes | 1163189 | 14857 | 9652 | 12 | z11 | 2026-12-16T03:17:30.899Z | `e8747c96` |
| 36 | Indre | Châteauroux | 501756 | 18920 | 13681 | 12 | z11 | 2026-12-16T03:17:36.879Z | `e8747c96` |
| 37 | Indre-et-Loire | Tours | 848684 | 30548 | 3780 | 16 | z11 | 2026-12-16T03:17:40.930Z | `e8747c96` |
| 38 | Isère | Grenoble | 1886828 | 12612 | 3360 | 12 | z11 | 2026-12-16T03:17:44.425Z | `e8747c96` |
| 39 | Jura | Dole | 492760 | 9502 | 4200 | 15 | z11 | 2026-12-16T03:17:48.465Z | `e8747c96` |
| 40 | Landes | Mont-de-Marsan | 806623 | 14626 | 9701 | 12 | z11 | 2026-12-16T03:17:54.377Z | `e8747c96` |
| 41 | Loir-et-Cher | Blois | 1077285 | 10419 | 8114 | 12 | z11 | 2026-12-16T03:18:03.143Z | `e8747c96` |
| 42 | Loire | Saint-Étienne | 1031334 | 13842 | 8933 | 12 | z11 | 2026-12-16T03:18:08.545Z | `e8747c96` |
| 43 | Haute-Loire | Le Puy-en-Velay | 425840 | 10872 | 3360 | 15 | z11 | 2026-12-16T03:18:12.485Z | `e8747c96` |
| 44 | Loire-Atlantique | Nantes | 1610049 | 18270 | 2520 | 15 | z11 | 2026-12-16T03:18:15.702Z | `e8747c96` |
| 45 | Loiret | Orléans | 760915 | 15661 | 7560 | 12 | z11 | 2026-12-16T03:18:19.929Z | `e8747c96` |
| 46 | Lot | Cahors | 574587 | 6911 | 5292 | 12 | z11 | 2026-12-16T03:18:24.795Z | `e8747c96` |
| 47 | Lot-et-Garonne | Agen | 608712 | 19462 | 10080 | 12 | z11 | 2026-12-16T03:18:30.184Z | `e8747c96` |
| 48 | Lozère | Mende | 191006 | 4831 | 4008 | 12 | z11 | 2026-12-16T03:18:34.220Z | `e8747c96` |
| 49 | Maine-et-Loire | Angers | 1094401 | 20221 | 13295 | 12 | z11 | 2026-12-16T03:18:43.732Z | `e8747c96` |
| 50 | Manche | Cherbourg-en-Cotentin | 793581 | 12386 | 9149 | 12 | z11 | 2026-12-16T03:18:48.228Z | `e8747c96` |
| 51 | Marne | Reims | 616604 | 21273 | 11760 | 12 | z11 | 2026-12-16T03:18:53.306Z | `e8747c96` |
| 52 | Haute-Marne | Saint-Dizier | 349534 | 12635 | 4620 | 15 | z11 | 2026-12-16T03:18:57.522Z | `e8747c96` |
| 53 | Mayenne | Laval | 581627 | 19870 | 6300 | 20 | z11 | 2026-12-16T03:19:02.626Z | `e8747c96` |
| 54 | Meurthe-et-Moselle | Nancy | 1410254 | 15427 | 9768 | 12 | z11 | 2026-12-16T03:19:09.825Z | `e8747c96` |
| 55 | Meuse | Verdun | 356979 | 9019 | 5460 | 15 | z11 | 2026-12-16T03:19:14.204Z | `e8747c96` |
| 56 | Morbihan | Lorient | 1063696 | 15717 | 7668 | 15 | z11 | 2026-12-16T03:19:21.617Z | `e8747c96` |
| 57 | Moselle | Metz | 1441813 | 9806 | 7667 | 12 | z11 | 2026-12-16T03:19:49.700Z | `e8747c96` |
| 58 | Nièvre | Nevers | 436243 | 16816 | 8343 | 20 | z11 | 2026-12-16T03:19:56.208Z | `e8747c96` |
| 59 | Nord | Lille | 2686396 | 27810 | 12758 | 15 | z11 | 2026-12-16T03:20:24.315Z | `e8747c96` |
| 60 | Oise | Beauvais | 883146 | 19244 | 11158 | 15 | z11 | 2026-12-16T03:20:41.023Z | `e8747c96` |
| 61 | Orne | Alençon | 724461 | 14460 | 9810 | 15 | z11 | 2026-12-16T03:20:46.599Z | `e8747c96` |
| 62 | Pas-de-Calais | Calais | 2242684 | 18108 | 15365 | 12 | z11 | 2026-12-16T03:21:00.695Z | `e8747c96` |
| 63 | Puy-de-Dôme | Clermont-Ferrand | 905644 | 15879 | 9148 | 12 | z11 | 2026-12-16T03:21:06.468Z | `e8747c96` |
| 64 | Pyrénées-Atlantiques | Pau | 759715 | 14537 | 7911 | 12 | z11 | 2026-12-16T03:21:11.325Z | `e8747c96` |
| 65 | Hautes-Pyrénées | Tarbes | 512423 | 19691 | 8820 | 12 | z11 | 2026-12-16T03:21:15.810Z | `e8747c96` |
| 66 | Pyrénées-Orientales | Perpignan | 492287 | 22395 | 7140 | 15 | z11 | 2026-12-16T03:21:20.494Z | `e8747c96` |
| 67 | Bas-Rhin | Strasbourg | 1055309 | 10098 | 5895 | 15 | z11 | 2026-12-16T03:21:26.057Z | `e8747c96` |
| 68 | Haut-Rhin | Mulhouse | 829089 | 22914 | 10080 | 12 | z11 | 2026-12-16T03:21:30.253Z | `e8747c96` |
| 69 | Rhône | Lyon | 1130375 | 17112 | 8095 | 16 | z11 | 2026-12-16T03:21:53.381Z | `e8747c96` |
| 70 | Haute-Saône | Vesoul | 511377 | 7745 | 5901 | 12 | z11 | 2026-12-16T03:21:57.864Z | `e8747c96` |
| 71 | Saône-et-Loire | Chalon-sur-Saône | 1037180 | 6019 | 4381 | 12 | z11 | 2026-12-16T03:22:03.115Z | `e8747c96` |
| 72 | Sarthe | Le Mans | 800903 | 30255 | 10920 | 12 | z11 | 2026-12-16T03:22:08.333Z | `e8747c96` |
| 73 | Savoie | Chambéry | 797528 | 8905 | 6080 | 12 | z11 | 2026-12-16T03:22:13.234Z | `e8747c96` |
| 74 | Haute-Savoie | Annecy | 679304 | 8887 | 4669 | 12 | z11 | 2026-12-16T03:22:18.717Z | `e8747c96` |
| 75 | Paris | Paris | 238797 | 14799 | 7560 | 12 | z11 | 2026-12-16T03:22:23.105Z | `e8747c96` |
| 76 | Seine-Maritime | Le Havre | 1207587 | 19372 | 15066 | 12 | z11 | 2026-12-16T03:22:30.744Z | `e8747c96` |
| 77 | Seine-et-Marne | Meaux | 1779695 | 11214 | 4200 | 16 | z11 | 2026-12-16T03:22:34.819Z | `e8747c96` |
| 78 | Yvelines | Versailles | 1015748 | 8814 | 5040 | 12 | z11 | 2026-12-16T03:22:38.263Z | `e8747c96` |
| 79 | Deux-Sèvres | Niort | 861801 | 23072 | 3780 | 12 | z11 | 2026-12-16T03:22:41.547Z | `e8747c96` |
| 80 | Somme | Amiens | 1149690 | 47249 | 3360 | 16 | z11 | 2026-12-16T03:22:45.792Z | `e8747c96` |
| 81 | Tarn | Albi | 750987 | 18423 | 3360 | 12 | z11 | 2026-12-16T03:22:48.959Z | `e8747c96` |
| 82 | Tarn-et-Garonne | Montauban | 536918 | 14285 | 5880 | 12 | z11 | 2026-12-16T03:22:52.833Z | `e8747c96` |
| 83 | Var | Toulon | 997644 | 14674 | 3780 | 12 | z11 | 2026-12-16T03:22:57.206Z | `e8747c96` |
| 84 | Vaucluse | Avignon | 840150 | 14370 | 5460 | 12 | z11 | 2026-12-16T03:23:00.895Z | `e8747c96` |
| 85 | Vendée | La Roche-sur-Yon | 1115449 | 16698 | 3360 | 12 | z11 | 2026-12-16T03:23:04.722Z | `e8747c96` |
| 86 | Vienne | Poitiers | 777565 | 17614 | 7560 | 12 | z11 | 2026-12-16T03:23:08.618Z | `e8747c96` |
| 87 | Haute-Vienne | Limoges | 609730 | 13710 | 3780 | 12 | z11 | 2026-12-16T03:23:12.014Z | `e8747c96` |
| 88 | Vosges | Épinal | 580200 | 10076 | 4200 | 12 | z11 | 2026-12-16T03:23:15.770Z | `e8747c96` |
| 89 | Yonne | Auxerre | 751453 | 13619 | 2520 | 12 | z11 | 2026-12-16T03:23:19.159Z | `e8747c96` |
| 90 | Territoire de Belfort | Belfort | 184080 | 6359 | 3923 | 12 | z11 | 2026-12-16T03:23:22.391Z | `e8747c96` |
| 91 | Essonne | Évry-Courcouronnes | 796405 | 5364 | 2912 | 12 | z11 | 2026-12-16T03:23:25.999Z | `e8747c96` |
| 92 | Hauts-de-Seine | Boulogne-Billancourt | 414499 | 14598 | 2940 | 16 | z11 | 2026-12-16T03:23:29.602Z | `e8747c96` |
| 93 | Seine-Saint-Denis | Saint-Denis | 703359 | 12326 | 3360 | 15 | z11 | 2026-12-16T03:23:33.070Z | `e8747c96` |
| 94 | Val-de-Marne | Vitry-sur-Seine | 512196 | 17467 | 2940 | 15 | z11 | 2026-12-16T03:23:37.009Z | `e8747c96` |
| 95 | Val-d'Oise | Argenteuil | 999687 | 18742 | 3360 | 15 | z11 | 2026-12-16T03:23:40.588Z | `e8747c96` |
| 971 | Guadeloupe | Les Abymes | 386116 | 11316 | 6720 | 9 | z11 | 2026-12-16T03:23:43.840Z | `e8747c96` |
| 972 | Martinique | Fort-de-France | 378718 | 22648 | 6720 | 6 | z11 | 2026-12-16T03:23:46.925Z | `e8747c96` |
| 973 | Guyane | Cayenne | 90342 | 2865 | 1594 | 6 | z11 | 2026-12-16T03:23:51.242Z | `e8747c96` |
| 974 | La Réunion | Saint-Denis | 539478 | 10582 | 4620 | 8 | z11 | 2026-12-16T03:23:54.433Z | `e8747c96` |
| 976 | Mayotte | Mamoudzou | 74096 | 5072 | 4236 | 6 | z11 | 2026-12-16T03:23:57.360Z | `e8747c96` |

## Limites techniques constatées (chiffrées)

- jsDelivr refusait des tuiles avec HTTP 403 « Package size exceeded the configured limit of 50 MB » une fois la branche terrain-data portée à 1702 tuiles ; bascule sur raw.githubusercontent.com (image/png, CORS *) au SHA cf3b49e6f86eefc30934c9d435e01701276c55a2 avant la mesure.
- 59 Nord : le WFS BDTOPO hits a répondu en 38,2 s, au-delà du délai applicatif de 12 s × 3 tentatives ; activeDepartment reste en error. Les entités annoncées (2 686 396) ont été relevées sur la même requête WFS directe le 2026-12-16, les autres champs viennent de l’app.
- 57 Moselle : total départemental arrivé dans departmentTotals après la fenêtre de mesure de 28 s ; la valeur ok (1 441 813) a été reportée depuis la même page.
