# Étape 88 — dossier instantané, passe chaud (100 communes, graine 2026122591)

- **Date UTC** : 2026-12-25T04:28:05.286Z — **base** : http://127.0.0.1:8899 — **route** : /api/ai/constructibilite (SSE)
- **Tirage** : geo.api.gouv.fr (34969 communes publiées avec centre) ; Fisher-Yates + mulberry32 (graine 2026122591) — échantillon : 100 communes (46 < 500 hab., 1 outre-mer)
- **Réglages** : concurrence 1, cache conservé (chaud), délai 600 ms, retries 2
- **Premier écran utile (coeur)** : p50 82 ms · p95 85 ms · min 81 ms · max 95 ms · moyenne 82.66 ms — objectif < 1000 ms au p95 : ATTEINT
- **Dossier complet (final)** : p50 167 ms · p95 191 ms · min 164 ms · max 245 ms · moyenne 170.43 ms — objectif p95 < 900 ms : ATTEINT

| Étape (serveur) | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|
| invalidationMs | 0 | 0 | 0 |
| coeurPrepaMs | 81 | 81 | 83 |
| premierEcranMs | 81 | 81 | 83 |
| dimsCacheMs | 81 | 86 | 94 |
| packMs | 0 | 0 | 0 |
| ecrituresMs | 0 | 0 | 0 |
| zonesReseauMs | 0 | 0 | 0 |
| totalMs | 162 | 167 | 175 |

| Dimension (arrivée SSE) | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|
| commune | 82 | 85 | 95 |
| parcellaire | 166 | 178 | 196 |
| zonage | 166 | 178 | 196 |
| ppr | 165 | 178 | 196 |
| monuments | 165 | 178 | 196 |
| sites | 166 | 178 | 196 |
| verdicts | 166 | 178 | 196 |
| budget | 166 | 178 | 196 |
- **Échecs de requête** : 0 / 100 — **dépassements de budget** : 0
- **Budget** : max 0/10, moyenne 0/10
- **Premiers écrans complets** : 100/100 (commune, code, population, position, couverture, synthèse parcelles) — sans coeur : 0
- **nbval par dimension** : commune 100/100 · parcellaire 100/100 · zonage 100/100 · ppr 100/100 · monuments 100/100 · sites 100/100 · verdicts 100/100 · budget 100/100 — moyenne 8/8
- **Cache par dimension** : commune R2 100/calcul 0/relecture 0 · parcellaire R2 100/calcul 0/relecture 0 · zonage R2 100/calcul 0/relecture 0 · ppr R2 100/calcul 0/relecture 0 · monuments R2 100/calcul 0/relecture 0 · sites R2 100/calcul 0/relecture 0 · verdicts R2 100/calcul 0/relecture 0 · budget R2 0/calcul 0/relecture 0

| # | code | commune | dept | pop | coeur ms | total ms | nbval | budget | cache | échec / cause |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 59442 | Obrechies | 59 | 283 | 83 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 2 | 51083 | Braux-Saint-Remy | 51 | 80 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 3 | 51350 | Margny | 51 | 119 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 4 | 27437 | Nojeon-en-Vexin | 27 | 352 | 85 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 5 | 68267 | Reiningue | 68 | 1894 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 6 | 62160 | Boulogne-sur-Mer | 62 | 40539 | 83 | 170 | 8/8 | 0/10 | R2 (lecture) | — |
| 7 | 14404 | Martainville | 14 | 116 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 8 | 39420 | Pimorin | 39 | 209 | 81 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 9 | 57263 | Grundviller | 57 | 674 | 84 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 10 | 62304 | Erny-Saint-Julien | 62 | 338 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 11 | 08468 | Vaux-Villaine | 08 | 186 | 83 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 12 | 85106 | La Guérinière | 85 | 1377 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 13 | 77070 | Chailly-en-Brie | 77 | 1576 | 83 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 14 | 61499 | Les Ventes-de-Bourse | 61 | 148 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 15 | 70388 | Noidans-lès-Vesoul | 70 | 1973 | 82 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 16 | 58150 | Lys | 58 | 104 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 17 | 03013 | Avermes | 03 | 4074 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 18 | 59295 | Hazebrouck | 59 | 21912 | 81 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 19 | 34023 | Balaruc-les-Bains | 34 | 7139 | 82 | 175 | 8/8 | 0/10 | R2 (lecture) | — |
| 20 | 40157 | Lit-et-Mixe | 40 | 1719 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 21 | 42115 | Jonzieux | 42 | 1227 | 84 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 22 | 46070 | Cieurac | 46 | 660 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 23 | 34057 | Castelnau-le-Lez | 34 | 26058 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 24 | 80260 | Drucat | 80 | 887 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 25 | 81090 | Fénols | 81 | 244 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 26 | 71395 | Saint-Bonnet-de-Vieille-Vigne | 71 | 215 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 27 | 14650 | Saint-Pierre-du-Fresne | 14 | 183 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 28 | 10067 | Buchères | 10 | 2055 | 83 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 29 | 21501 | Pouilly-en-Auxois | 21 | 1533 | 81 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 30 | 33144 | Cudos | 33 | 793 | 83 | 233 | 8/8 | 0/10 | R2 (lecture) | — |
| 31 | 11117 | Davejean | 11 | 163 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 32 | 38045 | Biviers | 38 | 2377 | 87 | 172 | 8/8 | 0/10 | R2 (lecture) | — |
| 33 | 82132 | Montricoux | 82 | 1172 | 84 | 177 | 8/8 | 0/10 | R2 (lecture) | — |
| 34 | 32449 | Toujouse | 32 | 293 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 35 | 08407 | Séchault | 08 | 59 | 82 | 245 | 8/8 | 0/10 | R2 (lecture) | — |
| 36 | 38180 | Gillonnay | 38 | 1009 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 37 | 50093 | Cametours | 50 | 434 | 82 | 199 | 8/8 | 0/10 | R2 (lecture) | — |
| 38 | 95250 | Fosses | 95 | 10570 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 39 | 22186 | Pléneuf-Val-André | 22 | 3988 | 83 | 172 | 8/8 | 0/10 | R2 (lecture) | — |
| 40 | 36134 | Mouhet | 36 | 418 | 83 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 41 | 40028 | Bastennes | 40 | 237 | 84 | 170 | 8/8 | 0/10 | R2 (lecture) | — |
| 42 | 02538 | Nanteuil-Notre-Dame | 02 | 86 | 82 | 191 | 8/8 | 0/10 | R2 (lecture) | — |
| 43 | 60430 | Morienval | 60 | 1035 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 44 | 28380 | Sours | 28 | 1959 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 45 | 94021 | Chevilly-Larue | 94 | 19826 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 46 | 10410 | Villadin | 10 | 108 | 81 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 47 | 14284 | Fourneaux-le-Val | 14 | 155 | 83 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 48 | 71559 | Varennes-sous-Dun | 71 | 519 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 49 | 22168 | Perros-Guirec | 22 | 7336 | 82 | 175 | 8/8 | 0/10 | R2 (lecture) | — |
| 50 | 2B315 | Santo-Pietro-di-Venaco | 2B | 305 | 82 | 169 | 8/8 | 0/10 | R2 (lecture) | — |
| 51 | 44105 | Mouais | 44 | 352 | 82 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 52 | 28005 | Alluyes | 28 | 756 | 83 | 170 | 8/8 | 0/10 | R2 (lecture) | — |
| 53 | 34077 | Clapiers | 34 | 6006 | 86 | 173 | 8/8 | 0/10 | R2 (lecture) | — |
| 54 | 43059 | La Chapelle-Geneste | 43 | 110 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 55 | 59024 | Auberchicourt | 59 | 4626 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 56 | 70210 | Écromagny | 70 | 149 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 57 | 60570 | Saint-Crépin-Ibouvillers | 60 | 1637 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 58 | 70153 | Cintrey | 70 | 96 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 59 | 05109 | Puy-Saint-Pierre | 05 | 518 | 81 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 60 | 17029 | Bagnizeau | 17 | 177 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 61 | 32094 | Caupenne-d'Armagnac | 32 | 446 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 62 | 80714 | Saint-Quentin-la-Motte-Croix-au-Bailly | 80 | 1252 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 63 | 77236 | Jaulnes | 77 | 344 | 81 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 64 | 68113 | Guémar | 68 | 1490 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 65 | 97102 | Anse-Bertrand | 971 | 4412 | 82 | 191 | 8/8 | 0/10 | R2 (lecture) | — |
| 66 | 55125 | Contrisson | 55 | 764 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 67 | 12065 | Centrès | 12 | 462 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 68 | 51016 | Arrigny | 51 | 227 | 83 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 69 | 63190 | Larodde | 63 | 296 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 70 | 26243 | Le Poët-Laval | 26 | 954 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 71 | 22122 | Laurenan | 22 | 744 | 84 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 72 | 29004 | Bannalec | 29 | 5725 | 83 | 219 | 8/8 | 0/10 | R2 (lecture) | — |
| 73 | 64452 | Ponson-Dessus | 64 | 261 | 84 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 74 | 70471 | Sainte-Reine | 70 | 23 | 84 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 75 | 30128 | Générac | 30 | 4046 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 76 | 51422 | Pargny-lès-Reims | 51 | 497 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 77 | 07214 | Saint-Apollinaire-de-Rias | 07 | 195 | 84 | 173 | 8/8 | 0/10 | R2 (lecture) | — |
| 78 | 74128 | Fillinges | 74 | 3671 | 83 | 186 | 8/8 | 0/10 | R2 (lecture) | — |
| 79 | 76335 | Gueutteville | 76 | 75 | 82 | 164 | 8/8 | 0/10 | R2 (lecture) | — |
| 80 | 78278 | Goupillières | 78 | 570 | 82 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 81 | 39035 | Balanod | 39 | 323 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 82 | 26182 | Mirabel-aux-Baronnies | 26 | 1502 | 82 | 169 | 8/8 | 0/10 | R2 (lecture) | — |
| 83 | 44187 | Saint-Père-en-Retz | 44 | 4894 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 84 | 25500 | Ronchaux | 25 | 103 | 82 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 85 | 44003 | Ancenis-Saint-Géréon | 44 | 11600 | 81 | 169 | 8/8 | 0/10 | R2 (lecture) | — |
| 86 | 38344 | Roussillon | 38 | 8595 | 83 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 87 | 24537 | Siorac-de-Ribérac | 24 | 258 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 88 | 89195 | Gron | 89 | 1288 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 89 | 88165 | Étival-Clairefontaine | 88 | 2437 | 82 | 168 | 8/8 | 0/10 | R2 (lecture) | — |
| 90 | 07259 | Saint-Just-d'Ardèche | 07 | 1577 | 83 | 167 | 8/8 | 0/10 | R2 (lecture) | — |
| 91 | 70109 | Buthiers | 70 | 336 | 84 | 166 | 8/8 | 0/10 | R2 (lecture) | — |
| 92 | 59006 | L'Orée de Mormal | 59 | 619 | 84 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 93 | 35017 | La Baussaine | 35 | 675 | 82 | 165 | 8/8 | 0/10 | R2 (lecture) | — |
| 94 | 70166 | Comberjon | 70 | 141 | 84 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 95 | 30328 | Théziers | 30 | 1087 | 82 | 171 | 8/8 | 0/10 | R2 (lecture) | — |
| 96 | 95690 | Wy-dit-Joli-Village | 95 | 326 | 84 | 170 | 8/8 | 0/10 | R2 (lecture) | — |
| 97 | 62869 | Wailly | 62 | 1062 | 95 | 184 | 8/8 | 0/10 | R2 (lecture) | — |
| 98 | 55023 | Avocourt | 55 | 120 | 83 | 175 | 8/8 | 0/10 | R2 (lecture) | — |
| 99 | 80063 | Beauchamps | 80 | 937 | 86 | 174 | 8/8 | 0/10 | R2 (lecture) | — |
| 100 | 23054 | Charron | 23 | 195 | 86 | 176 | 8/8 | 0/10 | R2 (lecture) | — |

## Unités manquantes de l'échantillon (statut daté de couverture.json)

- **commune** : aucune unité non couverte dans l'échantillon.
- **parcellaire** : aucune unité non couverte dans l'échantillon.
- **zonage** : aucune unité non couverte dans l'échantillon.
- **ppr** : aucune unité non couverte dans l'échantillon.
- **monuments** : aucune unité non couverte dans l'échantillon.
- **sites** : aucune unité non couverte dans l'échantillon.
- **verdicts** : aucune unité non couverte dans l'échantillon.
- **budget** : aucune unité non couverte dans l'échantillon.
