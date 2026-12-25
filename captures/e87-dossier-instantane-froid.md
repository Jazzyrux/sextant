# Étape 87 — dossier instantané, passe froid (100 communes, graine 2026122588)

- **Date UTC** : 2026-12-25T03:55:24.386Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **route** : /api/ai/constructibilite (SSE)
- **Tirage** : geo.api.gouv.fr (34969 communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine 2026122588) — échantillon : 100 communes (57 < 500 hab., 1 outre-mer)
- **Réglages** : concurrence 1, cache effacé avant chaque commune, délai 600 ms, retries 2
- **Premier écran utile (coeur)** : p50 605 ms · p95 989 ms · min 460 ms · max 1204 ms · moyenne 654.87 ms — objectif < 1500 ms au p95 : ATTEINT
- **Dossier complet (final)** : p50 2568 ms · p95 3227 ms · min 1776 ms · max 4140 ms · moyenne 2557.51 ms
- **Échecs de requête** : 0 / 100 — **dépassements de budget** : 0
- **Budget** : max 2/10, moyenne 1.18/10
- **Premiers écrans complets** : 100/100 (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : 0
- **nbval par dimension** : commune 100/100 · parcellaire 100/100 · zonage 100/100 · ppr 100/100 · monuments 100/100 · sites 100/100 · verdicts 100/100 · budget 100/100 — moyenne 8/8
- **Cache par dimension** : commune R2 0/calcul 100/relecture 0 · parcellaire R2 0/calcul 100/relecture 0 · zonage R2 0/calcul 100/relecture 0 · ppr R2 0/calcul 100/relecture 0 · monuments R2 0/calcul 100/relecture 0 · sites R2 0/calcul 100/relecture 0 · verdicts R2 0/calcul 100/relecture 0 · budget R2 0/calcul 0/relecture 0

| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 73188 | Notre-Dame-des-Millières | 73 | 988 | 588 | 2787 | 8/8 | 1/10 | R2 (écriture) | — |
| 2 | 45266 | Ruan | 45 | 200 | 495 | 1799 | 8/8 | 1/10 | R2 (écriture) | — |
| 3 | 91687 | Viry-Châtillon | 91 | 30838 | 777 | 2702 | 8/8 | 1/10 | R2 (écriture) | — |
| 4 | 62716 | Rodelinghem | 62 | 558 | 483 | 1998 | 8/8 | 1/10 | R2 (écriture) | — |
| 5 | 70513 | Vaivre-et-Montoille | 70 | 2422 | 778 | 2651 | 8/8 | 1/10 | R2 (écriture) | — |
| 6 | 33051 | Biganos | 33 | 11431 | 806 | 4140 | 8/8 | 2/10 | R2 (écriture) | — |
| 7 | 19041 | Chanac-les-Mines | 19 | 437 | 844 | 2782 | 8/8 | 1/10 | R2 (écriture) | — |
| 8 | 65244 | Lagarde | 65 | 530 | 503 | 1969 | 8/8 | 1/10 | R2 (écriture) | — |
| 9 | 32232 | Maravat | 32 | 50 | 533 | 2514 | 8/8 | 2/10 | R2 (écriture) | — |
| 10 | 32386 | Saint-Lizier-du-Planté | 32 | 148 | 532 | 1890 | 8/8 | 1/10 | R2 (écriture) | — |
| 11 | 41122 | Maray | 41 | 221 | 831 | 2794 | 8/8 | 2/10 | R2 (écriture) | — |
| 12 | 71343 | Paris-l'Hôpital | 71 | 285 | 593 | 2274 | 8/8 | 1/10 | R2 (écriture) | — |
| 13 | 38267 | Mottier | 38 | 825 | 560 | 2266 | 8/8 | 1/10 | R2 (écriture) | — |
| 14 | 01331 | Saint-Alban | 01 | 195 | 493 | 1937 | 8/8 | 1/10 | R2 (écriture) | — |
| 15 | 45171 | Isdes | 45 | 524 | 801 | 2671 | 8/8 | 1/10 | R2 (écriture) | — |
| 16 | 58004 | Alluy | 58 | 365 | 838 | 2755 | 8/8 | 1/10 | R2 (écriture) | — |
| 17 | 38372 | Saint-Bueil | 38 | 716 | 491 | 2055 | 8/8 | 1/10 | R2 (écriture) | — |
| 18 | 50013 | Anneville-en-Saire | 50 | 370 | 757 | 2863 | 8/8 | 1/10 | R2 (écriture) | — |
| 19 | 36215 | Ségry | 36 | 484 | 517 | 2305 | 8/8 | 1/10 | R2 (écriture) | — |
| 20 | 71568 | Vérissey | 71 | 53 | 828 | 2682 | 8/8 | 1/10 | R2 (écriture) | — |
| 21 | 62515 | Ligny-Thilloy | 62 | 514 | 586 | 1990 | 8/8 | 1/10 | R2 (écriture) | — |
| 22 | 31268 | Lalouret-Laffiteau | 31 | 134 | 588 | 3633 | 8/8 | 2/10 | R2 (écriture) | — |
| 23 | 32376 | Sainte-Gemme | 32 | 121 | 502 | 2195 | 8/8 | 2/10 | R2 (écriture) | — |
| 24 | 21285 | Franxault | 21 | 504 | 529 | 2270 | 8/8 | 1/10 | R2 (écriture) | — |
| 25 | 80061 | Beaucamps-le-Jeune | 80 | 207 | 885 | 2831 | 8/8 | 1/10 | R2 (écriture) | — |
| 26 | 14689 | Thury-Harcourt-le-Hom | 14 | 3600 | 592 | 2811 | 8/8 | 1/10 | R2 (écriture) | — |
| 27 | 61473 | Sevrai | 61 | 292 | 494 | 1776 | 8/8 | 1/10 | R2 (écriture) | — |
| 28 | 59482 | Quesnoy-sur-Deûle | 59 | 6805 | 582 | 2586 | 8/8 | 1/10 | R2 (écriture) | — |
| 29 | 32193 | Larée | 32 | 237 | 731 | 2676 | 8/8 | 2/10 | R2 (écriture) | — |
| 30 | 69153 | Poleymieux-au-Mont-d'Or | 69 | 1412 | 843 | 2970 | 8/8 | 1/10 | R2 (écriture) | — |
| 31 | 12207 | Rullac-Saint-Cirq | 12 | 340 | 631 | 2949 | 8/8 | 1/10 | R2 (écriture) | — |
| 32 | 51092 | Broyes | 51 | 340 | 655 | 2517 | 8/8 | 1/10 | R2 (écriture) | — |
| 33 | 59578 | Steenbecque | 59 | 1602 | 671 | 2627 | 8/8 | 1/10 | R2 (écriture) | — |
| 34 | 77339 | Noisy-sur-École | 77 | 1797 | 582 | 2995 | 8/8 | 1/10 | R2 (écriture) | — |
| 35 | 35278 | Saint-Grégoire | 35 | 9957 | 603 | 2715 | 8/8 | 1/10 | R2 (écriture) | — |
| 36 | 70546 | Vereux | 70 | 208 | 624 | 2288 | 8/8 | 1/10 | R2 (écriture) | — |
| 37 | 76196 | Criquetot-l'Esneval | 76 | 2668 | 1023 | 3068 | 8/8 | 1/10 | R2 (écriture) | — |
| 38 | 44073 | Héric | 44 | 6585 | 584 | 3009 | 8/8 | 1/10 | R2 (écriture) | — |
| 39 | 29089 | Kergloff | 29 | 897 | 467 | 2036 | 8/8 | 1/10 | R2 (écriture) | — |
| 40 | 76171 | La Chapelle-Saint-Ouen | 76 | 147 | 881 | 2951 | 8/8 | 1/10 | R2 (écriture) | — |
| 41 | 58158 | Mars-sur-Allier | 58 | 301 | 559 | 2367 | 8/8 | 1/10 | R2 (écriture) | — |
| 42 | 02542 | Neuflieux | 02 | 80 | 599 | 2393 | 8/8 | 2/10 | R2 (écriture) | — |
| 43 | 35240 | Le Rheu | 35 | 9839 | 627 | 2686 | 8/8 | 1/10 | R2 (écriture) | — |
| 44 | 42044 | Le Chambon-Feugerolles | 42 | 12314 | 1005 | 3227 | 8/8 | 1/10 | R2 (écriture) | — |
| 45 | 35103 | Eancé | 35 | 429 | 522 | 2501 | 8/8 | 1/10 | R2 (écriture) | — |
| 46 | 22157 | Le Moustoir | 22 | 656 | 494 | 2064 | 8/8 | 1/10 | R2 (écriture) | — |
| 47 | 65146 | Chis | 65 | 297 | 595 | 2293 | 8/8 | 1/10 | R2 (écriture) | — |
| 48 | 43190 | Saint-Germain-Laprade | 43 | 3432 | 469 | 2628 | 8/8 | 1/10 | R2 (écriture) | — |
| 49 | 73123 | La Giettaz | 73 | 381 | 979 | 3257 | 8/8 | 1/10 | R2 (écriture) | — |
| 50 | 02496 | Monnes | 02 | 90 | 567 | 2252 | 8/8 | 1/10 | R2 (écriture) | — |
| 51 | 60120 | Cambronne-lès-Clermont | 60 | 1146 | 519 | 2690 | 8/8 | 2/10 | R2 (écriture) | — |
| 52 | 65279 | Lortet | 65 | 210 | 735 | 2794 | 8/8 | 1/10 | R2 (écriture) | — |
| 53 | 38264 | La Morte | 38 | 143 | 473 | 2371 | 8/8 | 1/10 | R2 (écriture) | — |
| 54 | 91432 | Morangis | 91 | 14129 | 694 | 2549 | 8/8 | 1/10 | R2 (écriture) | — |
| 55 | 78564 | Saint-Martin-de-Bréthencourt | 78 | 690 | 586 | 3074 | 8/8 | 2/10 | R2 (écriture) | — |
| 56 | 50425 | Rauville-la-Bigot | 50 | 1082 | 635 | 3285 | 8/8 | 1/10 | R2 (écriture) | — |
| 57 | 32225 | Malabat | 32 | 100 | 744 | 2457 | 8/8 | 1/10 | R2 (écriture) | — |
| 58 | 61060 | Brethel | 61 | 133 | 699 | 2325 | 8/8 | 1/10 | R2 (écriture) | — |
| 59 | 46340 | Saint-Pierre-Lafeuille | 46 | 419 | 506 | 2364 | 8/8 | 1/10 | R2 (écriture) | — |
| 60 | 09006 | Alliat | 09 | 57 | 547 | 2197 | 8/8 | 1/10 | R2 (écriture) | — |
| 61 | 16423 | Xambes | 16 | 257 | 754 | 2409 | 8/8 | 1/10 | R2 (écriture) | — |
| 62 | 68348 | Vieux-Thann | 68 | 2866 | 705 | 2478 | 8/8 | 1/10 | R2 (écriture) | — |
| 63 | 12035 | Brasc | 12 | 170 | 515 | 2334 | 8/8 | 1/10 | R2 (écriture) | — |
| 64 | 24163 | Étouars | 24 | 166 | 478 | 2119 | 8/8 | 2/10 | R2 (écriture) | — |
| 65 | 64042 | Argagnon | 64 | 690 | 678 | 2741 | 8/8 | 1/10 | R2 (écriture) | — |
| 66 | 41019 | Boisseau | 41 | 110 | 570 | 2481 | 8/8 | 2/10 | R2 (écriture) | — |
| 67 | 43059 | La Chapelle-Geneste | 43 | 110 | 678 | 2710 | 8/8 | 2/10 | R2 (écriture) | — |
| 68 | 09277 | Saint-Ybars | 09 | 651 | 1030 | 3111 | 8/8 | 1/10 | R2 (écriture) | — |
| 69 | 89057 | Brosses | 89 | 265 | 824 | 2848 | 8/8 | 1/10 | R2 (écriture) | — |
| 70 | 21632 | Thorey-en-Plaine | 21 | 1176 | 548 | 2108 | 8/8 | 1/10 | R2 (écriture) | — |
| 71 | 85163 | Noirmoutier-en-l'Île | 85 | 4505 | 502 | 2819 | 8/8 | 1/10 | R2 (écriture) | — |
| 72 | 10383 | Trancault | 10 | 182 | 1015 | 2685 | 8/8 | 1/10 | R2 (écriture) | — |
| 73 | 80668 | Remiencourt | 80 | 164 | 507 | 2160 | 8/8 | 1/10 | R2 (écriture) | — |
| 74 | 55549 | Véry | 55 | 79 | 1204 | 2980 | 8/8 | 2/10 | R2 (écriture) | — |
| 75 | 58299 | Trucy-l'Orgueilleux | 58 | 217 | 681 | 2646 | 8/8 | 2/10 | R2 (écriture) | — |
| 76 | 70478 | Saulx | 70 | 874 | 646 | 2381 | 8/8 | 1/10 | R2 (écriture) | — |
| 77 | 35241 | La Richardais | 35 | 2664 | 610 | 2247 | 8/8 | 1/10 | R2 (écriture) | — |
| 78 | 83017 | Belgentier | 83 | 2373 | 863 | 2801 | 8/8 | 1/10 | R2 (écriture) | — |
| 79 | 02598 | Pernant | 02 | 682 | 460 | 2218 | 8/8 | 2/10 | R2 (écriture) | — |
| 80 | 61476 | Suré | 61 | 277 | 570 | 2431 | 8/8 | 1/10 | R2 (écriture) | — |
| 81 | 25569 | Trépot | 25 | 565 | 686 | 2678 | 8/8 | 1/10 | R2 (écriture) | — |
| 82 | 70008 | Ainvelle | 70 | 149 | 576 | 2489 | 8/8 | 2/10 | R2 (écriture) | — |
| 83 | 33546 | Vignonet | 33 | 459 | 477 | 1843 | 8/8 | 1/10 | R2 (écriture) | — |
| 84 | 58103 | Dornecy | 58 | 451 | 575 | 2641 | 8/8 | 1/10 | R2 (écriture) | — |
| 85 | 10256 | Montsuzain | 10 | 391 | 634 | 2289 | 8/8 | 2/10 | R2 (écriture) | — |
| 86 | 80690 | Rumigny | 80 | 613 | 586 | 2099 | 8/8 | 1/10 | R2 (écriture) | — |
| 87 | 16008 | Ambérac | 16 | 315 | 989 | 2789 | 8/8 | 1/10 | R2 (écriture) | — |
| 88 | 95409 | Moisselles | 95 | 1261 | 605 | 2279 | 8/8 | 1/10 | R2 (écriture) | — |
| 89 | 54241 | Gugney | 54 | 67 | 724 | 2422 | 8/8 | 1/10 | R2 (écriture) | — |
| 90 | 22036 | La Chapelle-Blanche | 22 | 211 | 657 | 2690 | 8/8 | 1/10 | R2 (écriture) | — |
| 91 | 68168 | Knœringue | 68 | 381 | 576 | 2217 | 8/8 | 1/10 | R2 (écriture) | — |
| 92 | 88053 | Belval | 88 | 148 | 548 | 2636 | 8/8 | 2/10 | R2 (écriture) | — |
| 93 | 51301 | Isse | 51 | 112 | 621 | 2281 | 8/8 | 1/10 | R2 (écriture) | — |
| 94 | 27680 | Verneusses | 27 | 176 | 672 | 2568 | 8/8 | 1/10 | R2 (écriture) | — |
| 95 | 97207 | Ducos | 972 | 18105 | 475 | 2641 | 8/8 | 1/10 | R2 (écriture) | — |
| 96 | 62152 | Boisleux-Saint-Marc | 62 | 254 | 681 | 2437 | 8/8 | 1/10 | R2 (écriture) | — |
| 97 | 59271 | Grande-Synthe | 59 | 20239 | 696 | 2781 | 8/8 | 1/10 | R2 (écriture) | — |
| 98 | 51656 | Vraux | 51 | 460 | 795 | 2750 | 8/8 | 1/10 | R2 (écriture) | — |
| 99 | 35012 | Bain-de-Bretagne | 35 | 7674 | 760 | 3289 | 8/8 | 1/10 | R2 (écriture) | — |
| 100 | 67387 | Reichsfeld | 67 | 284 | 661 | 2724 | 8/8 | 1/10 | R2 (écriture) | — |

## Unités manquantes de l'échantillon (statut daté de couverture.json)

- **commune** : aucune unité non couverte dans l'échantillon.
- **parcellaire** : aucune unité non couverte dans l'échantillon.
- **zonage** : aucune unité non couverte dans l'échantillon.
- **ppr** : aucune unité non couverte dans l'échantillon.
- **monuments** : aucune unité non couverte dans l'échantillon.
- **sites** : aucune unité non couverte dans l'échantillon.
- **verdicts** : aucune unité non couverte dans l'échantillon.
- **budget** : aucune unité non couverte dans l'échantillon.
