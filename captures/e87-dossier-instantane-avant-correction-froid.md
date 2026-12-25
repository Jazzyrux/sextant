# Étape 87 — dossier instantané, passe froid (100 communes, graine 2026122588)

- **Date UTC** : 2026-12-25T03:28:19.353Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **route** : /api/ai/constructibilite (SSE)
- **Tirage** : geo.api.gouv.fr (34969 communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine 2026122588) — échantillon : 100 communes (57 < 500 hab., 1 outre-mer)
- **Réglages** : concurrence 1, cache effacé avant chaque commune, délai 600 ms, retries 1
- **Premier écran utile (coeur)** : p50 2099 ms · p95 2480 ms · min 1860 ms · max 2861 ms · moyenne 2144.72 ms — objectif < 1500 ms au p95 : NON ATTEINT
- **Dossier complet (final)** : p50 4024 ms · p95 5028 ms · min 3149 ms · max 6662 ms · moyenne 4139.23 ms
- **Échecs de requête** : 1 / 100 — **dépassements de budget** : 0
- **Budget** : max 2/10, moyenne 1.18/10
- **Premiers écrans complets** : 100/100 (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : 0
- **nbval par dimension** : commune 99/100 · parcellaire 99/100 · zonage 99/100 · ppr 99/100 · monuments 99/100 · sites 99/100 · verdicts 99/100 · budget 99/100 — moyenne 7.92/8
- **Cache par dimension** : commune R2 0/calcul 100/relecture 0 · parcellaire R2 0/calcul 100/relecture 0 · zonage R2 0/calcul 99/relecture 0 · ppr R2 0/calcul 99/relecture 0 · monuments R2 0/calcul 99/relecture 0 · sites R2 0/calcul 99/relecture 0 · verdicts R2 0/calcul 99/relecture 0 · budget R2 0/calcul 0/relecture 0

| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 73188 | Notre-Dame-des-Millières | 73 | 988 | 2169 | 4239 | 8/8 | 1/10 | R2 (écriture) | — |
| 2 | 45266 | Ruan | 45 | 200 | 2285 | 4037 | 8/8 | 1/10 | R2 (écriture) | — |
| 3 | 91687 | Viry-Châtillon | 91 | 30838 | 2028 | 3993 | 8/8 | 1/10 | R2 (écriture) | — |
| 4 | 62716 | Rodelinghem | 62 | 558 | 2202 | 4079 | 8/8 | 1/10 | R2 (écriture) | — |
| 5 | 70513 | Vaivre-et-Montoille | 70 | 2422 | 2395 | 4335 | 8/8 | 1/10 | R2 (écriture) | — |
| 6 | 33051 | Biganos | 33 | 11431 | 2073 | 5527 | 8/8 | 2/10 | R2 (écriture) | — |
| 7 | 19041 | Chanac-les-Mines | 19 | 437 | 2861 | 4873 | 8/8 | 1/10 | R2 (écriture) | — |
| 8 | 65244 | Lagarde | 65 | 530 | 2685 | 4955 | 8/8 | 1/10 | R2 (écriture) | — |
| 9 | 32232 | Maravat | 32 | 50 | 2584 | 5028 | 8/8 | 2/10 | R2 (écriture) | — |
| 10 | 32386 | Saint-Lizier-du-Planté | 32 | 148 | 2445 | 4597 | 8/8 | 1/10 | R2 (écriture) | — |
| 11 | 41122 | Maray | 41 | 221 | 2448 | 4617 | 8/8 | 2/10 | R2 (écriture) | — |
| 12 | 71343 | Paris-l'Hôpital | 71 | 285 | 2243 | 3977 | 8/8 | 1/10 | R2 (écriture) | — |
| 13 | 38267 | Mottier | 38 | 825 | 2214 | 4323 | 8/8 | 1/10 | R2 (écriture) | — |
| 14 | 01331 | Saint-Alban | 01 | 195 | 2480 | 4749 | 8/8 | 1/10 | R2 (écriture) | — |
| 15 | 45171 | Isdes | 45 | 524 | 1994 | 3917 | 8/8 | 1/10 | R2 (écriture) | — |
| 16 | 58004 | Alluy | 58 | 365 | 2089 | 4100 | 8/8 | 1/10 | R2 (écriture) | — |
| 17 | 38372 | Saint-Bueil | 38 | 716 | 2203 | 3947 | 8/8 | 1/10 | R2 (écriture) | — |
| 18 | 50013 | Anneville-en-Saire | 50 | 370 | 2147 | 4073 | 8/8 | 1/10 | R2 (écriture) | — |
| 19 | 36215 | Ségry | 36 | 484 | 2007 | 3757 | 8/8 | 1/10 | R2 (écriture) | — |
| 20 | 71568 | Vérissey | 71 | 53 | 2170 | 3955 | 8/8 | 1/10 | R2 (écriture) | — |
| 21 | 62515 | Ligny-Thilloy | 62 | 514 | 2267 | 4064 | 8/8 | 1/10 | R2 (écriture) | — |
| 22 | 31268 | Lalouret-Laffiteau | 31 | 134 | 2381 | 6662 | 8/8 | 2/10 | R2 (écriture) | — |
| 23 | 32376 | Sainte-Gemme | 32 | 121 | 2099 | 4497 | 8/8 | 2/10 | R2 (écriture) | — |
| 24 | 21285 | Franxault | 21 | 504 | 2086 | 4003 | 8/8 | 1/10 | R2 (écriture) | — |
| 25 | 80061 | Beaucamps-le-Jeune | 80 | 207 | 2135 | 4872 | 8/8 | 1/10 | R2 (écriture) | — |
| 26 | 14689 | Thury-Harcourt-le-Hom | 14 | 3600 | 2062 | 4024 | 8/8 | 1/10 | R2 (écriture) | — |
| 27 | 61473 | Sevrai | 61 | 292 | 2070 | 3953 | 8/8 | 1/10 | R2 (écriture) | — |
| 28 | 59482 | Quesnoy-sur-Deûle | 59 | 6805 | 2184 | 3846 | 8/8 | 1/10 | R2 (écriture) | — |
| 29 | 32193 | Larée | 32 | 237 | 1993 | 4022 | 8/8 | 2/10 | R2 (écriture) | — |
| 30 | 69153 | Poleymieux-au-Mont-d'Or | 69 | 1412 | 2054 | 3663 | 8/8 | 1/10 | R2 (écriture) | — |
| 31 | 12207 | Rullac-Saint-Cirq | 12 | 340 | 2011 | 3792 | 8/8 | 1/10 | R2 (écriture) | — |
| 32 | 51092 | Broyes | 51 | 340 | 2088 | 3547 | 8/8 | 1/10 | R2 (écriture) | — |
| 33 | 59578 | Steenbecque | 59 | 1602 | 2221 | 4164 | 8/8 | 1/10 | R2 (écriture) | — |
| 34 | 77339 | Noisy-sur-École | 77 | 1797 | 2033 | 4155 | 8/8 | 1/10 | R2 (écriture) | — |
| 35 | 35278 | Saint-Grégoire | 35 | 9957 | 1931 | 4221 | 8/8 | 1/10 | R2 (écriture) | — |
| 36 | 70546 | Vereux | 70 | 208 | 2011 | 3647 | 8/8 | 1/10 | R2 (écriture) | — |
| 37 | 76196 | Criquetot-l'Esneval | 76 | 2668 | 2045 | 3498 | 8/8 | 1/10 | R2 (écriture) | — |
| 38 | 44073 | Héric | 44 | 6585 | 1924 | 4311 | 8/8 | 1/10 | R2 (écriture) | — |
| 39 | 29089 | Kergloff | 29 | 897 | 1868 | 3443 | 8/8 | 1/10 | R2 (écriture) | — |
| 40 | 76171 | La Chapelle-Saint-Ouen | 76 | 147 | 2231 | 4147 | 8/8 | 1/10 | R2 (écriture) | — |
| 41 | 58158 | Mars-sur-Allier | 58 | 301 | 2121 | 3863 | 8/8 | 1/10 | R2 (écriture) | — |
| 42 | 02542 | Neuflieux | 02 | 80 | 2207 | 3955 | 8/8 | 2/10 | R2 (écriture) | — |
| 43 | 35240 | Le Rheu | 35 | 9839 | 2125 | 4574 | 8/8 | 1/10 | R2 (écriture) | — |
| 44 | 42044 | Le Chambon-Feugerolles | 42 | 12314 | 1931 | 3744 | 8/8 | 1/10 | R2 (écriture) | — |
| 45 | 35103 | Eancé | 35 | 429 | 1925 | 3426 | 8/8 | 1/10 | R2 (écriture) | — |
| 46 | 22157 | Le Moustoir | 22 | 656 | 2032 | 3626 | 8/8 | 1/10 | R2 (écriture) | — |
| 47 | 65146 | Chis | 65 | 297 | 2317 | 4330 | 8/8 | 1/10 | R2 (écriture) | — |
| 48 | 43190 | Saint-Germain-Laprade | 43 | 3432 | 2361 | 5417 | 8/8 | 1/10 | R2 (écriture) | — |
| 49 | 73123 | La Giettaz | 73 | 381 | 1950 | 4405 | 8/8 | 1/10 | R2 (écriture) | — |
| 50 | 02496 | Monnes | 02 | 90 | 2098 | 3918 | 8/8 | 1/10 | R2 (écriture) | — |
| 51 | 60120 | Cambronne-lès-Clermont | 60 | 1146 | 2532 | 5197 | 8/8 | 2/10 | R2 (écriture) | — |
| 52 | 65279 | Lortet | 65 | 210 | 1943 | 3428 | 8/8 | 1/10 | R2 (écriture) | — |
| 53 | 38264 | La Morte | 38 | 143 | 2025 | 3951 | 8/8 | 1/10 | R2 (écriture) | — |
| 54 | 91432 | Morangis | 91 | 14129 | 2010 | 3742 | 8/8 | 1/10 | R2 (écriture) | — |
| 55 | 78564 | Saint-Martin-de-Bréthencourt | 78 | 690 | 2277 | 4740 | 8/8 | 2/10 | R2 (écriture) | — |
| 56 | 50425 | Rauville-la-Bigot | 50 | 1082 | 2177 | 4399 | 8/8 | 1/10 | R2 (écriture) | — |
| 57 | 32225 | Malabat | 32 | 100 | 2013 | 3534 | 8/8 | 1/10 | R2 (écriture) | — |
| 58 | 61060 | Brethel | 61 | 133 | 2289 | 4019 | 8/8 | 1/10 | R2 (écriture) | — |
| 59 | 46340 | Saint-Pierre-Lafeuille | 46 | 419 | 2258 | 4228 | 8/8 | 1/10 | R2 (écriture) | — |
| 60 | 09006 | Alliat | 09 | 57 | 1950 | 3801 | 8/8 | 1/10 | R2 (écriture) | — |
| 61 | 16423 | Xambes | 16 | 257 | 2150 | 3828 | 8/8 | 1/10 | R2 (écriture) | — |
| 62 | 68348 | Vieux-Thann | 68 | 2866 | 2263 | 3977 | 8/8 | 1/10 | R2 (écriture) | — |
| 63 | 12035 | Brasc | 12 | 170 | 2199 | 4609 | 8/8 | 1/10 | R2 (écriture) | — |
| 64 | 24163 | Étouars | 24 | 166 | 2080 | 4583 | 8/8 | 2/10 | R2 (écriture) | — |
| 65 | 64042 | Argagnon | 64 | 690 | 2018 | 3472 | 8/8 | 1/10 | R2 (écriture) | — |
| 66 | 41019 | Boisseau | 41 | 110 | 2249 | 4477 | 8/8 | 2/10 | R2 (écriture) | — |
| 67 | 43059 | La Chapelle-Geneste | 43 | 110 | 2451 | 4779 | 8/8 | 2/10 | R2 (écriture) | — |
| 68 | 09277 | Saint-Ybars | 09 | 651 | 1999 | 4048 | 8/8 | 1/10 | R2 (écriture) | — |
| 69 | 89057 | Brosses | 89 | 265 | 2137 | 4188 | 8/8 | 1/10 | R2 (écriture) | — |
| 70 | 21632 | Thorey-en-Plaine | 21 | 1176 | 2297 | 4024 | 8/8 | 1/10 | R2 (écriture) | — |
| 71 | 85163 | Noirmoutier-en-l'Île | 85 | 4505 | 2065 | 4575 | 8/8 | 1/10 | R2 (écriture) | — |
| 72 | 10383 | Trancault | 10 | 182 | 1956 | 3756 | 8/8 | 1/10 | R2 (écriture) | — |
| 73 | 80668 | Remiencourt | 80 | 164 | 2161 | 3878 | 8/8 | 1/10 | R2 (écriture) | — |
| 74 | 55549 | Véry | 55 | 79 | 2766 | 4582 | 8/8 | 2/10 | R2 (écriture) | — |
| 75 | 58299 | Trucy-l'Orgueilleux | 58 | 217 | 2191 | 4082 | 8/8 | 2/10 | R2 (écriture) | — |
| 76 | 70478 | Saulx | 70 | 874 | 2015 | 3752 | 8/8 | 1/10 | R2 (écriture) | — |
| 77 | 35241 | La Richardais | 35 | 2664 | 2001 | 3811 | 8/8 | 1/10 | R2 (écriture) | — |
| 78 | 83017 | Belgentier | 83 | 2373 | 1927 | 3749 | 8/8 | 1/10 | R2 (écriture) | — |
| 79 | 02598 | Pernant | 02 | 682 | 2144 | 4786 | 8/8 | 2/10 | R2 (écriture) | — |
| 80 | 61476 | Suré | 61 | 277 | 1939 | 3813 | 8/8 | 1/10 | R2 (écriture) | — |
| 81 | 25569 | Trépot | 25 | 565 | 1931 | 3441 | 8/8 | 1/10 | R2 (écriture) | — |
| 82 | 70008 | Ainvelle | 70 | 149 | 2246 | 4082 | 8/8 | 2/10 | R2 (écriture) | — |
| 83 | 33546 | Vignonet | 33 | 459 | 2378 | — | 0/8 | ?/10 | — | erreur_client : flux SSE terminé sans événement final |
| 84 | 58103 | Dornecy | 58 | 451 | 2025 | 3801 | 8/8 | 1/10 | R2 (écriture) | — |
| 85 | 10256 | Montsuzain | 10 | 391 | 1972 | 3938 | 8/8 | 2/10 | R2 (écriture) | — |
| 86 | 80690 | Rumigny | 80 | 613 | 2402 | 4367 | 8/8 | 1/10 | R2 (écriture) | — |
| 87 | 16008 | Ambérac | 16 | 315 | 2142 | 3794 | 8/8 | 1/10 | R2 (écriture) | — |
| 88 | 95409 | Moisselles | 95 | 1261 | 2209 | 3799 | 8/8 | 1/10 | R2 (écriture) | — |
| 89 | 54241 | Gugney | 54 | 67 | 1902 | 3643 | 8/8 | 1/10 | R2 (écriture) | — |
| 90 | 22036 | La Chapelle-Blanche | 22 | 211 | 1907 | 3867 | 8/8 | 1/10 | R2 (écriture) | — |
| 91 | 68168 | Knœringue | 68 | 381 | 1962 | 3715 | 8/8 | 1/10 | R2 (écriture) | — |
| 92 | 88053 | Belval | 88 | 148 | 2016 | 4300 | 8/8 | 2/10 | R2 (écriture) | — |
| 93 | 51301 | Isse | 51 | 112 | 2144 | 4068 | 8/8 | 1/10 | R2 (écriture) | — |
| 94 | 27680 | Verneusses | 27 | 176 | 1954 | 3913 | 8/8 | 1/10 | R2 (écriture) | — |
| 95 | 97207 | Ducos | 972 | 18105 | 2161 | 4899 | 8/8 | 1/10 | R2 (écriture) | — |
| 96 | 62152 | Boisleux-Saint-Marc | 62 | 254 | 2069 | 3830 | 8/8 | 1/10 | R2 (écriture) | — |
| 97 | 59271 | Grande-Synthe | 59 | 20239 | 2070 | 4272 | 8/8 | 1/10 | R2 (écriture) | — |
| 98 | 51656 | Vraux | 51 | 460 | 1860 | 3149 | 8/8 | 1/10 | R2 (écriture) | — |
| 99 | 35012 | Bain-de-Bretagne | 35 | 7674 | 1944 | 4224 | 8/8 | 1/10 | R2 (écriture) | — |
| 100 | 67387 | Reichsfeld | 67 | 284 | 2213 | 4007 | 8/8 | 1/10 | R2 (écriture) | — |

## Échecs et causes
- **erreur_client** (1) : flux SSE terminé sans événement final — Vignonet (33546)

## Unités manquantes de l'échantillon (statut daté de couverture.json)

- **commune** : aucune unité non couverte dans l'échantillon.
- **parcellaire** : aucune unité non couverte dans l'échantillon.
- **zonage** : aucune unité non couverte dans l'échantillon.
- **ppr** : aucune unité non couverte dans l'échantillon.
- **monuments** : aucune unité non couverte dans l'échantillon.
- **sites** : aucune unité non couverte dans l'échantillon.
- **verdicts** : aucune unité non couverte dans l'échantillon.
- **budget** : aucune unité non couverte dans l'échantillon.
