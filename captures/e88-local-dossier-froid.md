# Étape 88 — dossier instantané, passe froid (100 communes, graine 2026122591)

- **Date UTC** : 2026-12-25T04:26:48.214Z — **base** : http://127.0.0.1:8899 — **route** : /api/ai/constructibilite (SSE)
- **Tirage** : geo.api.gouv.fr (34969 communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine 2026122591) — échantillon : 100 communes (46 < 500 hab., 1 outre-mer)
- **Réglages** : concurrence 1, cache effacé avant chaque commune, délai 600 ms, retries 2
- **Premier écran utile (coeur)** : p50 171 ms · p95 189 ms · min 166 ms · max 220 ms · moyenne 173.37 ms — objectif < 1500 ms au p95 : ATTEINT
- **Dossier complet (final)** : p50 327 ms · p95 361 ms · min 323 ms · max 421 ms · moyenne 332.07 ms — objectif p95 < 1500 ms et max < 2000 ms : ATTEINT

| Étape (serveur) | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|
| invalidationMs | 80 | 81 | 82 |
| coeurPrepaMs | 167 | 183 | 208 |
| premierEcranMs | 168 | 183 | 208 |
| dimsCacheMs | 81 | 81 | 83 |
| packMs | 8 | 24 | 47 |
| ecrituresMs | 81 | 86 | 96 |
| zonesReseauMs | 0 | 0 | 0 |
| totalMs | 323 | 330 | 341 |

| Dimension (arrivée SSE) | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|
| commune | 171 | 189 | 220 |
| parcellaire | 326 | 343 | 378 |
| zonage | 326 | 343 | 378 |
| ppr | 326 | 343 | 377 |
| monuments | 326 | 343 | 378 |
| sites | 326 | 343 | 378 |
| verdicts | 326 | 343 | 378 |
| budget | 326 | 343 | 378 |
- **Échecs de requête** : 0 / 100 — **dépassements de budget** : 0
- **Budget** : max 0/10, moyenne 0/10
- **Premiers écrans complets** : 100/100 (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : 0
- **nbval par dimension** : commune 100/100 · parcellaire 100/100 · zonage 100/100 · ppr 100/100 · monuments 100/100 · sites 100/100 · verdicts 100/100 · budget 100/100 — moyenne 8/8
- **Cache par dimension** : commune R2 0/calcul 100/relecture 0 · parcellaire R2 0/calcul 100/relecture 0 · zonage R2 0/calcul 100/relecture 0 · ppr R2 0/calcul 100/relecture 0 · monuments R2 0/calcul 100/relecture 0 · sites R2 0/calcul 100/relecture 0 · verdicts R2 0/calcul 100/relecture 0 · budget R2 0/calcul 0/relecture 0

| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 59442 | Obrechies | 59 | 283 | 201 | 361 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 2 | 51083 | Braux-Saint-Remy | 51 | 80 | 175 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 3 | 51350 | Margny | 51 | 119 | 171 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 4 | 27437 | Nojeon-en-Vexin | 27 | 352 | 182 | 337 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 5 | 68267 | Reiningue | 68 | 1894 | 172 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 6 | 62160 | Boulogne-sur-Mer | 62 | 40539 | 176 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 7 | 14404 | Martainville | 14 | 116 | 174 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 8 | 39420 | Pimorin | 39 | 209 | 170 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 9 | 57263 | Grundviller | 57 | 674 | 176 | 337 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 10 | 62304 | Erny-Saint-Julien | 62 | 338 | 220 | 333 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 11 | 08468 | Vaux-Villaine | 08 | 186 | 176 | 333 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 12 | 85106 | La Guérinière | 85 | 1377 | 169 | 335 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 13 | 77070 | Chailly-en-Brie | 77 | 1576 | 172 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 14 | 61499 | Les Ventes-de-Bourse | 61 | 148 | 173 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 15 | 70388 | Noidans-lès-Vesoul | 70 | 1973 | 171 | 350 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 16 | 58150 | Lys | 58 | 104 | 167 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 17 | 03013 | Avermes | 03 | 4074 | 175 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 18 | 59295 | Hazebrouck | 59 | 21912 | 170 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 19 | 34023 | Balaruc-les-Bains | 34 | 7139 | 189 | 344 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 20 | 40157 | Lit-et-Mixe | 40 | 1719 | 167 | 323 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 21 | 42115 | Jonzieux | 42 | 1227 | 167 | 369 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 22 | 46070 | Cieurac | 46 | 660 | 167 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 23 | 34057 | Castelnau-le-Lez | 34 | 26058 | 168 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 24 | 80260 | Drucat | 80 | 887 | 168 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 25 | 81090 | Fénols | 81 | 244 | 167 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 26 | 71395 | Saint-Bonnet-de-Vieille-Vigne | 71 | 215 | 171 | 332 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 27 | 14650 | Saint-Pierre-du-Fresne | 14 | 183 | 168 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 28 | 10067 | Buchères | 10 | 2055 | 171 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 29 | 21501 | Pouilly-en-Auxois | 21 | 1533 | 190 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 30 | 33144 | Cudos | 33 | 793 | 188 | 421 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 31 | 11117 | Davejean | 11 | 163 | 175 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 32 | 38045 | Biviers | 38 | 2377 | 170 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 33 | 82132 | Montricoux | 82 | 1172 | 166 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 34 | 32449 | Toujouse | 32 | 293 | 168 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 35 | 08407 | Séchault | 08 | 59 | 179 | 405 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 36 | 38180 | Gillonnay | 38 | 1009 | 169 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 37 | 50093 | Cametours | 50 | 434 | 174 | 349 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 38 | 95250 | Fosses | 95 | 10570 | 171 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 39 | 22186 | Pléneuf-Val-André | 22 | 3988 | 179 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 40 | 36134 | Mouhet | 36 | 418 | 167 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 41 | 40028 | Bastennes | 40 | 237 | 174 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 42 | 02538 | Nanteuil-Notre-Dame | 02 | 86 | 184 | 361 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 43 | 60430 | Morienval | 60 | 1035 | 175 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 44 | 28380 | Sours | 28 | 1959 | 175 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 45 | 94021 | Chevilly-Larue | 94 | 19826 | 177 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 46 | 10410 | Villadin | 10 | 108 | 168 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 47 | 14284 | Fourneaux-le-Val | 14 | 155 | 171 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 48 | 71559 | Varennes-sous-Dun | 71 | 519 | 168 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 49 | 22168 | Perros-Guirec | 22 | 7336 | 176 | 339 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 50 | 2B315 | Santo-Pietro-di-Venaco | 2B | 305 | 172 | 328 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 51 | 44105 | Mouais | 44 | 352 | 167 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 52 | 28005 | Alluyes | 28 | 756 | 173 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 53 | 34077 | Clapiers | 34 | 6006 | 169 | 331 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 54 | 43059 | La Chapelle-Geneste | 43 | 110 | 167 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 55 | 59024 | Auberchicourt | 59 | 4626 | 179 | 328 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 56 | 70210 | Écromagny | 70 | 149 | 167 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 57 | 60570 | Saint-Crépin-Ibouvillers | 60 | 1637 | 186 | 328 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 58 | 70153 | Cintrey | 70 | 96 | 174 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 59 | 05109 | Puy-Saint-Pierre | 05 | 518 | 181 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 60 | 17029 | Bagnizeau | 17 | 177 | 169 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 61 | 32094 | Caupenne-d'Armagnac | 32 | 446 | 169 | 328 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 62 | 80714 | Saint-Quentin-la-Motte-Croix-au-Bailly | 80 | 1252 | 197 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 63 | 77236 | Jaulnes | 77 | 344 | 173 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 64 | 68113 | Guémar | 68 | 1490 | 173 | 328 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 65 | 97102 | Anse-Bertrand | 971 | 4412 | 169 | 349 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 66 | 55125 | Contrisson | 55 | 764 | 171 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 67 | 12065 | Centrès | 12 | 462 | 166 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 68 | 51016 | Arrigny | 51 | 227 | 177 | 332 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 69 | 63190 | Larodde | 63 | 296 | 178 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 70 | 26243 | Le Poët-Laval | 26 | 954 | 169 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 71 | 22122 | Laurenan | 22 | 744 | 172 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 72 | 29004 | Bannalec | 29 | 5725 | 193 | 399 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 73 | 64452 | Ponson-Dessus | 64 | 261 | 170 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 74 | 70471 | Sainte-Reine | 70 | 23 | 177 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 75 | 30128 | Générac | 30 | 4046 | 169 | 333 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 76 | 51422 | Pargny-lès-Reims | 51 | 497 | 170 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 77 | 07214 | Saint-Apollinaire-de-Rias | 07 | 195 | 168 | 330 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 78 | 74128 | Fillinges | 74 | 3671 | 168 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 79 | 76335 | Gueutteville | 76 | 75 | 169 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 80 | 78278 | Goupillières | 78 | 570 | 169 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 81 | 39035 | Balanod | 39 | 323 | 186 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 82 | 26182 | Mirabel-aux-Baronnies | 26 | 1502 | 168 | 334 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 83 | 44187 | Saint-Père-en-Retz | 44 | 4894 | 168 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 84 | 25500 | Ronchaux | 25 | 103 | 171 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 85 | 44003 | Ancenis-Saint-Géréon | 44 | 11600 | 166 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 86 | 38344 | Roussillon | 38 | 8595 | 171 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 87 | 24537 | Siorac-de-Ribérac | 24 | 258 | 167 | 324 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 88 | 89195 | Gron | 89 | 1288 | 166 | 324 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 89 | 88165 | Étival-Clairefontaine | 88 | 2437 | 175 | 331 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 90 | 07259 | Saint-Just-d'Ardèche | 07 | 1577 | 169 | 324 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 91 | 70109 | Buthiers | 70 | 336 | 170 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 92 | 59006 | L'Orée de Mormal | 59 | 619 | 169 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 93 | 35017 | La Baussaine | 35 | 675 | 170 | 329 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 94 | 70166 | Comberjon | 70 | 141 | 173 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 95 | 30328 | Théziers | 30 | 1087 | 168 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 96 | 95690 | Wy-dit-Joli-Village | 95 | 326 | 166 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 97 | 62869 | Wailly | 62 | 1062 | 171 | 327 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 98 | 55023 | Avocourt | 55 | 120 | 169 | 325 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 99 | 80063 | Beauchamps | 80 | 937 | 176 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |
| 100 | 23054 | Charron | 23 | 195 | 170 | 326 | 8/8 | 0/10 | pack précalculé → R2 (écriture) | — |

## Unités manquantes de l'échantillon (statut daté de couverture.json)

- **commune** : aucune unité non couverte dans l'échantillon.
- **parcellaire** : aucune unité non couverte dans l'échantillon.
- **zonage** : aucune unité non couverte dans l'échantillon.
- **ppr** : aucune unité non couverte dans l'échantillon.
- **monuments** : aucune unité non couverte dans l'échantillon.
- **sites** : aucune unité non couverte dans l'échantillon.
- **verdicts** : aucune unité non couverte dans l'échantillon.
- **budget** : aucune unité non couverte dans l'échantillon.
