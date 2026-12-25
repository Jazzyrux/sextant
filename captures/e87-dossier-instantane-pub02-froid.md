# Étape 87 — dossier instantané, passe froid (100 communes, graine 2026122588)

- **Date UTC** : 2026-12-25T03:38:34.363Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **route** : /api/ai/constructibilite (SSE)
- **Tirage** : geo.api.gouv.fr (34969 communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine 2026122588) — échantillon : 100 communes (57 < 500 hab., 1 outre-mer)
- **Réglages** : concurrence 1, cache effacé avant chaque commune, délai 600 ms, retries 2
- **Premier écran utile (coeur)** : p50 760 ms · p95 1196 ms · min 479 ms · max 2472 ms · moyenne 788.94 ms — objectif < 1500 ms au p95 : ATTEINT
- **Dossier complet (final)** : p50 2679 ms · p95 3792 ms · min 1736 ms · max 4502 ms · moyenne 2758.41 ms
- **Échecs de requête** : 0 / 100 — **dépassements de budget** : 0
- **Budget** : max 2/10, moyenne 1.18/10
- **Premiers écrans complets** : 100/100 (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : 0
- **nbval par dimension** : commune 100/100 · parcellaire 100/100 · zonage 100/100 · ppr 100/100 · monuments 100/100 · sites 100/100 · verdicts 100/100 · budget 100/100 — moyenne 8/8
- **Cache par dimension** : commune R2 0/calcul 100/relecture 0 · parcellaire R2 0/calcul 100/relecture 0 · zonage R2 0/calcul 100/relecture 0 · ppr R2 0/calcul 100/relecture 0 · monuments R2 0/calcul 100/relecture 0 · sites R2 0/calcul 100/relecture 0 · verdicts R2 0/calcul 100/relecture 0 · budget R2 0/calcul 0/relecture 0

| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 73188 | Notre-Dame-des-Millières | 73 | 988 | 666 | 2849 | 8/8 | 1/10 | R2 (écriture) | — |
| 2 | 45266 | Ruan | 45 | 200 | 1041 | 2679 | 8/8 | 1/10 | R2 (écriture) | — |
| 3 | 91687 | Viry-Châtillon | 91 | 30838 | 1021 | 3001 | 8/8 | 1/10 | R2 (écriture) | — |
| 4 | 62716 | Rodelinghem | 62 | 558 | 926 | 2651 | 8/8 | 1/10 | R2 (écriture) | — |
| 5 | 70513 | Vaivre-et-Montoille | 70 | 2422 | 1245 | 3344 | 8/8 | 1/10 | R2 (écriture) | — |
| 6 | 33051 | Biganos | 33 | 11431 | 857 | 3930 | 8/8 | 2/10 | R2 (écriture) | — |
| 7 | 19041 | Chanac-les-Mines | 19 | 437 | 1040 | 3086 | 8/8 | 1/10 | R2 (écriture) | — |
| 8 | 65244 | Lagarde | 65 | 530 | 829 | 2828 | 8/8 | 1/10 | R2 (écriture) | — |
| 9 | 32232 | Maravat | 32 | 50 | 1200 | 4502 | 8/8 | 2/10 | R2 (écriture) | — |
| 10 | 32386 | Saint-Lizier-du-Planté | 32 | 148 | 660 | 2617 | 8/8 | 1/10 | R2 (écriture) | — |
| 11 | 41122 | Maray | 41 | 221 | 888 | 2489 | 8/8 | 2/10 | R2 (écriture) | — |
| 12 | 71343 | Paris-l'Hôpital | 71 | 285 | 1012 | 2612 | 8/8 | 1/10 | R2 (écriture) | — |
| 13 | 38267 | Mottier | 38 | 825 | 1130 | 3144 | 8/8 | 1/10 | R2 (écriture) | — |
| 14 | 01331 | Saint-Alban | 01 | 195 | 768 | 2285 | 8/8 | 1/10 | R2 (écriture) | — |
| 15 | 45171 | Isdes | 45 | 524 | 594 | 2641 | 8/8 | 1/10 | R2 (écriture) | — |
| 16 | 58004 | Alluy | 58 | 365 | 672 | 2055 | 8/8 | 1/10 | R2 (écriture) | — |
| 17 | 38372 | Saint-Bueil | 38 | 716 | 955 | 3070 | 8/8 | 1/10 | R2 (écriture) | — |
| 18 | 50013 | Anneville-en-Saire | 50 | 370 | 846 | 2967 | 8/8 | 1/10 | R2 (écriture) | — |
| 19 | 36215 | Ségry | 36 | 484 | 859 | 2584 | 8/8 | 1/10 | R2 (écriture) | — |
| 20 | 71568 | Vérissey | 71 | 53 | 505 | 2230 | 8/8 | 1/10 | R2 (écriture) | — |
| 21 | 62515 | Ligny-Thilloy | 62 | 514 | 508 | 2180 | 8/8 | 1/10 | R2 (écriture) | — |
| 22 | 31268 | Lalouret-Laffiteau | 31 | 134 | 769 | 3792 | 8/8 | 2/10 | R2 (écriture) | — |
| 23 | 32376 | Sainte-Gemme | 32 | 121 | 620 | 2254 | 8/8 | 2/10 | R2 (écriture) | — |
| 24 | 21285 | Franxault | 21 | 504 | 941 | 2865 | 8/8 | 1/10 | R2 (écriture) | — |
| 25 | 80061 | Beaucamps-le-Jeune | 80 | 207 | 860 | 2539 | 8/8 | 1/10 | R2 (écriture) | — |
| 26 | 14689 | Thury-Harcourt-le-Hom | 14 | 3600 | 783 | 2517 | 8/8 | 1/10 | R2 (écriture) | — |
| 27 | 61473 | Sevrai | 61 | 292 | 961 | 2737 | 8/8 | 1/10 | R2 (écriture) | — |
| 28 | 59482 | Quesnoy-sur-Deûle | 59 | 6805 | 811 | 2933 | 8/8 | 1/10 | R2 (écriture) | — |
| 29 | 32193 | Larée | 32 | 237 | 669 | 2814 | 8/8 | 2/10 | R2 (écriture) | — |
| 30 | 69153 | Poleymieux-au-Mont-d'Or | 69 | 1412 | 769 | 3064 | 8/8 | 1/10 | R2 (écriture) | — |
| 31 | 12207 | Rullac-Saint-Cirq | 12 | 340 | 1251 | 3948 | 8/8 | 1/10 | R2 (écriture) | — |
| 32 | 51092 | Broyes | 51 | 340 | 824 | 3340 | 8/8 | 1/10 | R2 (écriture) | — |
| 33 | 59578 | Steenbecque | 59 | 1602 | 500 | 2490 | 8/8 | 1/10 | R2 (écriture) | — |
| 34 | 77339 | Noisy-sur-École | 77 | 1797 | 844 | 3085 | 8/8 | 1/10 | R2 (écriture) | — |
| 35 | 35278 | Saint-Grégoire | 35 | 9957 | 727 | 2792 | 8/8 | 1/10 | R2 (écriture) | — |
| 36 | 70546 | Vereux | 70 | 208 | 701 | 2392 | 8/8 | 1/10 | R2 (écriture) | — |
| 37 | 76196 | Criquetot-l'Esneval | 76 | 2668 | 860 | 2634 | 8/8 | 1/10 | R2 (écriture) | — |
| 38 | 44073 | Héric | 44 | 6585 | 839 | 3349 | 8/8 | 1/10 | R2 (écriture) | — |
| 39 | 29089 | Kergloff | 29 | 897 | 851 | 3039 | 8/8 | 1/10 | R2 (écriture) | — |
| 40 | 76171 | La Chapelle-Saint-Ouen | 76 | 147 | 636 | 2497 | 8/8 | 1/10 | R2 (écriture) | — |
| 41 | 58158 | Mars-sur-Allier | 58 | 301 | 978 | 2952 | 8/8 | 1/10 | R2 (écriture) | — |
| 42 | 02542 | Neuflieux | 02 | 80 | 894 | 2620 | 8/8 | 2/10 | R2 (écriture) | — |
| 43 | 35240 | Le Rheu | 35 | 9839 | 778 | 3150 | 8/8 | 1/10 | R2 (écriture) | — |
| 44 | 42044 | Le Chambon-Feugerolles | 42 | 12314 | 747 | 2466 | 8/8 | 1/10 | R2 (écriture) | — |
| 45 | 35103 | Eancé | 35 | 429 | 664 | 2657 | 8/8 | 1/10 | R2 (écriture) | — |
| 46 | 22157 | Le Moustoir | 22 | 656 | 912 | 2939 | 8/8 | 1/10 | R2 (écriture) | — |
| 47 | 65146 | Chis | 65 | 297 | 732 | 2810 | 8/8 | 1/10 | R2 (écriture) | — |
| 48 | 43190 | Saint-Germain-Laprade | 43 | 3432 | 1095 | 3946 | 8/8 | 1/10 | R2 (écriture) | — |
| 49 | 73123 | La Giettaz | 73 | 381 | 545 | 3142 | 8/8 | 1/10 | R2 (écriture) | — |
| 50 | 02496 | Monnes | 02 | 90 | 695 | 2377 | 8/8 | 1/10 | R2 (écriture) | — |
| 51 | 60120 | Cambronne-lès-Clermont | 60 | 1146 | 761 | 3050 | 8/8 | 2/10 | R2 (écriture) | — |
| 52 | 65279 | Lortet | 65 | 210 | 507 | 2261 | 8/8 | 1/10 | R2 (écriture) | — |
| 53 | 38264 | La Morte | 38 | 143 | 645 | 2869 | 8/8 | 1/10 | R2 (écriture) | — |
| 54 | 91432 | Morangis | 91 | 14129 | 708 | 2770 | 8/8 | 1/10 | R2 (écriture) | — |
| 55 | 78564 | Saint-Martin-de-Bréthencourt | 78 | 690 | 877 | 3207 | 8/8 | 2/10 | R2 (écriture) | — |
| 56 | 50425 | Rauville-la-Bigot | 50 | 1082 | 480 | 2253 | 8/8 | 1/10 | R2 (écriture) | — |
| 57 | 32225 | Malabat | 32 | 100 | 632 | 2491 | 8/8 | 1/10 | R2 (écriture) | — |
| 58 | 61060 | Brethel | 61 | 133 | 494 | 1736 | 8/8 | 1/10 | R2 (écriture) | — |
| 59 | 46340 | Saint-Pierre-Lafeuille | 46 | 419 | 742 | 2642 | 8/8 | 1/10 | R2 (écriture) | — |
| 60 | 09006 | Alliat | 09 | 57 | 714 | 2051 | 8/8 | 1/10 | R2 (écriture) | — |
| 61 | 16423 | Xambes | 16 | 257 | 931 | 2759 | 8/8 | 1/10 | R2 (écriture) | — |
| 62 | 68348 | Vieux-Thann | 68 | 2866 | 1196 | 2868 | 8/8 | 1/10 | R2 (écriture) | — |
| 63 | 12035 | Brasc | 12 | 170 | 711 | 2980 | 8/8 | 1/10 | R2 (écriture) | — |
| 64 | 24163 | Étouars | 24 | 166 | 2472 | 4348 | 8/8 | 2/10 | R2 (écriture) | — |
| 65 | 64042 | Argagnon | 64 | 690 | 786 | 2730 | 8/8 | 1/10 | R2 (écriture) | — |
| 66 | 41019 | Boisseau | 41 | 110 | 571 | 2569 | 8/8 | 2/10 | R2 (écriture) | — |
| 67 | 43059 | La Chapelle-Geneste | 43 | 110 | 556 | 2415 | 8/8 | 2/10 | R2 (écriture) | — |
| 68 | 09277 | Saint-Ybars | 09 | 651 | 552 | 2750 | 8/8 | 1/10 | R2 (écriture) | — |
| 69 | 89057 | Brosses | 89 | 265 | 808 | 2743 | 8/8 | 1/10 | R2 (écriture) | — |
| 70 | 21632 | Thorey-en-Plaine | 21 | 1176 | 751 | 2651 | 8/8 | 1/10 | R2 (écriture) | — |
| 71 | 85163 | Noirmoutier-en-l'Île | 85 | 4505 | 780 | 2869 | 8/8 | 1/10 | R2 (écriture) | — |
| 72 | 10383 | Trancault | 10 | 182 | 764 | 2133 | 8/8 | 1/10 | R2 (écriture) | — |
| 73 | 80668 | Remiencourt | 80 | 164 | 644 | 2286 | 8/8 | 1/10 | R2 (écriture) | — |
| 74 | 55549 | Véry | 55 | 79 | 893 | 2884 | 8/8 | 2/10 | R2 (écriture) | — |
| 75 | 58299 | Trucy-l'Orgueilleux | 58 | 217 | 621 | 2647 | 8/8 | 2/10 | R2 (écriture) | — |
| 76 | 70478 | Saulx | 70 | 874 | 479 | 1881 | 8/8 | 1/10 | R2 (écriture) | — |
| 77 | 35241 | La Richardais | 35 | 2664 | 506 | 1908 | 8/8 | 1/10 | R2 (écriture) | — |
| 78 | 83017 | Belgentier | 83 | 2373 | 760 | 2486 | 8/8 | 1/10 | R2 (écriture) | — |
| 79 | 02598 | Pernant | 02 | 682 | 527 | 2216 | 8/8 | 2/10 | R2 (écriture) | — |
| 80 | 61476 | Suré | 61 | 277 | 738 | 2690 | 8/8 | 1/10 | R2 (écriture) | — |
| 81 | 25569 | Trépot | 25 | 565 | 779 | 2337 | 8/8 | 1/10 | R2 (écriture) | — |
| 82 | 70008 | Ainvelle | 70 | 149 | 705 | 3160 | 8/8 | 2/10 | R2 (écriture) | — |
| 83 | 33546 | Vignonet | 33 | 459 | 620 | 2492 | 8/8 | 1/10 | R2 (écriture) | — |
| 84 | 58103 | Dornecy | 58 | 451 | 668 | 2431 | 8/8 | 1/10 | R2 (écriture) | — |
| 85 | 10256 | Montsuzain | 10 | 391 | 780 | 2934 | 8/8 | 2/10 | R2 (écriture) | — |
| 86 | 80690 | Rumigny | 80 | 613 | 654 | 2529 | 8/8 | 1/10 | R2 (écriture) | — |
| 87 | 16008 | Ambérac | 16 | 315 | 629 | 2482 | 8/8 | 1/10 | R2 (écriture) | — |
| 88 | 95409 | Moisselles | 95 | 1261 | 670 | 2387 | 8/8 | 1/10 | R2 (écriture) | — |
| 89 | 54241 | Gugney | 54 | 67 | 943 | 2803 | 8/8 | 1/10 | R2 (écriture) | — |
| 90 | 22036 | La Chapelle-Blanche | 22 | 211 | 525 | 2197 | 8/8 | 1/10 | R2 (écriture) | — |
| 91 | 68168 | Knœringue | 68 | 381 | 518 | 2146 | 8/8 | 1/10 | R2 (écriture) | — |
| 92 | 88053 | Belval | 88 | 148 | 992 | 3513 | 8/8 | 2/10 | R2 (écriture) | — |
| 93 | 51301 | Isse | 51 | 112 | 632 | 2503 | 8/8 | 1/10 | R2 (écriture) | — |
| 94 | 27680 | Verneusses | 27 | 176 | 815 | 2277 | 8/8 | 1/10 | R2 (écriture) | — |
| 95 | 97207 | Ducos | 972 | 18105 | 817 | 3585 | 8/8 | 1/10 | R2 (écriture) | — |
| 96 | 62152 | Boisleux-Saint-Marc | 62 | 254 | 660 | 2358 | 8/8 | 1/10 | R2 (écriture) | — |
| 97 | 59271 | Grande-Synthe | 59 | 20239 | 655 | 2799 | 8/8 | 1/10 | R2 (écriture) | — |
| 98 | 51656 | Vraux | 51 | 460 | 1265 | 3117 | 8/8 | 1/10 | R2 (écriture) | — |
| 99 | 35012 | Bain-de-Bretagne | 35 | 7674 | 746 | 3590 | 8/8 | 1/10 | R2 (écriture) | — |
| 100 | 67387 | Reichsfeld | 67 | 284 | 737 | 2174 | 8/8 | 1/10 | R2 (écriture) | — |

## Unités manquantes de l'échantillon (statut daté de couverture.json)

- **commune** : aucune unité non couverte dans l'échantillon.
- **parcellaire** : aucune unité non couverte dans l'échantillon.
- **zonage** : aucune unité non couverte dans l'échantillon.
- **ppr** : aucune unité non couverte dans l'échantillon.
- **monuments** : aucune unité non couverte dans l'échantillon.
- **sites** : aucune unité non couverte dans l'échantillon.
- **verdicts** : aucune unité non couverte dans l'échantillon.
- **budget** : aucune unité non couverte dans l'échantillon.
