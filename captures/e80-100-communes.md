# Étape 80 — test prod 130 communes (100 tirées + 30 DROM-COM)

- **Date** : 2026-12-24T12:00:34.549Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261225
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 100 métropole + 0 Outre-mer sur 100 tirées (graine 20261225, mulberry32, Fisher-Yates) + 30 DROM-COM supplémentaires
- **Échecs de requête** : 32
- **Budget** : moyenne 4.02 / 10, max 9 / 10, dépassements 0
- **nbval par dimension** : commune 98/130 · parcellaire 84/130 · zonage 98/130 · ppr 0/130 · monuments 84/130 · sites 8/130 · verdicts 84/130 · budget 98/130
- **nbval moyen** : 4.26 / 8 — distribution : 0→32 3→14 6→76 7→8
- **PPR WFS lu** : 0/130 · **communes avec contrainte parcellaire** : 29/130 · **DROM-COM** : 30

| # | code | commune | dept | DROM-COM | nbval | PPR | sites | monuments | verdicts | contraintes | budget | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 38494 | Soleymieu | 38 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 612 |
| 2 | 77190 | Fontains | 77 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 653 |
| 3 | 80569 | Morcourt | 80 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 411 |
| 4 | 29280 | Telgruc-sur-Mer | 29 | non | 6/8 | non | non | ok | contraintes_non_publiees,bloquee,bloquee,contraintes_non_publiees,bloquee,bloquee,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 432 |
| 5 | 24545 | Teillots | 24 | non | 6/8 | non | non | ok | bloquee,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 421 |
| 6 | 68158 | Jettingen | 68 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 271 |
| 7 | 24401 | Sainte-Eulalie-d'Ans | 24 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 617 |
| 8 | 14184 | Cottun | 14 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 405 |
| 9 | 13050 | Lambesc | 13 | non | 0/8 | non | non | non | — | 0 | ?/10 | 16742 |
| 10 | 50356 | Moon-sur-Elle | 50 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 494 |
| 11 | 07183 | Pradons | 07 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 390 |
| 12 | 55189 | Fleury-devant-Douaumont | 55 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 3 | 1/10 | 268 |
| 13 | 91577 | Saintry-sur-Seine | 91 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 620 |
| 14 | 45216 | Mormant-sur-Vernisson | 45 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 548 |
| 15 | 25335 | Liebvillers | 25 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 684 |
| 16 | 54312 | Lesménils | 54 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 442 |
| 17 | 11439 | Villespy | 11 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 324 |
| 18 | 66020 | Bolquère | 66 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 416 |
| 19 | 31284 | Lauzerville | 31 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 391 |
| 20 | 47285 | Samazan | 47 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 351 |
| 21 | 60037 | Babœuf | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10412 |
| 22 | 55175 | Érize-la-Brûlée | 55 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 260 |
| 23 | 54179 | Éply | 54 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 665 |
| 24 | 88326 | Neuvillers-sur-Fave | 88 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 861 |
| 25 | 01215 | Surjoux-Lhopital | 01 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 1001 |
| 26 | 55439 | Ronvaux | 55 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 255 |
| 27 | 95277 | Gonesse | 95 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9589 |
| 28 | 27277 | La Baronnie | 27 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 2517 |
| 29 | 42300 | Sevelinges | 42 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 341 |
| 30 | 06009 | Bairols | 06 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 401 |
| 31 | 35117 | Gaël | 35 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 542 |
| 32 | 61500 | La Ventrouze | 61 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees | 2 | 1/10 | 383 |
| 33 | 60278 | Golancourt | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9477 |
| 34 | 14496 | Périgny | 14 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3471 |
| 35 | 51428 | Les Petites-Loges | 51 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 453 |
| 36 | 2A228 | Pietrosella | 2A | non | 0/8 | non | non | non | — | 0 | ?/10 | 9482 |
| 37 | 64279 | Itxassou | 64 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 1/10 | 4871 |
| 38 | 56264 | Kernascléden | 56 | non | 0/8 | non | non | non | — | 0 | ?/10 | 12403 |
| 39 | 66097 | Lesquerde | 66 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9703 |
| 40 | 01331 | Saint-Alban | 01 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 649 |
| 41 | 14027 | Les Monts d'Aunay | 14 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 428 |
| 42 | 38254 | Monteynard | 38 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10115 |
| 43 | 76182 | Cliponville | 76 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 2407 |
| 44 | 21072 | Bézouotte | 21 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,bloquee,bloquee,contraintes_non_publiees | 1 | 1/10 | 267 |
| 45 | 42254 | Saint-Marcel-de-Félines | 42 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,bloquee,contraintes_non_publiees | 1 | 1/10 | 445 |
| 46 | 2B332 | Urtaca | 2B | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3799 |
| 47 | 03176 | Monétay-sur-Allier | 03 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10248 |
| 48 | 65104 | Boulin | 65 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1508 |
| 49 | 88385 | Remoncourt | 88 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,bloquee,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 3377 |
| 50 | 57268 | Guébling | 57 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 285 |
| 51 | 70041 | Autrey-lès-Gray | 70 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 1/10 | 267 |
| 52 | 77424 | Saint-Martin-du-Boschet | 77 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 305 |
| 53 | 16039 | Bernac | 16 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 13712 |
| 54 | 52494 | Treix | 52 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10231 |
| 55 | 10129 | Dosches | 10 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 339 |
| 56 | 62131 | Bihucourt | 62 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 385 |
| 57 | 31413 | Pelleport | 31 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10065 |
| 58 | 18172 | Orval | 18 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10045 |
| 59 | 59218 | Étrœungt | 59 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9880 |
| 60 | 17339 | Saint-Germain-de-Lusignan | 17 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 2886 |
| 61 | 52113 | Chassigny | 52 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 9/10 | 3656 |
| 62 | 72021 | Avoise | 72 | non | 6/8 | non | non | ok | bloquee,bloquee,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 6 | 9/10 | 7372 |
| 63 | 38526 | Vatilieu | 38 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 2221 |
| 64 | 65237 | Juncalas | 65 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 240 |
| 65 | 15096 | Lascelle | 15 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 4687 |
| 66 | 41208 | Saint-Étienne-des-Guérets | 41 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3838 |
| 67 | 57609 | Saint-Epvre | 57 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1193 |
| 68 | 34310 | Thézan-lès-Béziers | 34 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 8111 |
| 69 | 67312 | Mutzenhouse | 67 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 436 |
| 70 | 08236 | Jandun | 08 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 613 |
| 71 | 67186 | Hegeney | 67 | non | 7/8 | non | ok | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1626 |
| 72 | 25325 | Landresse | 25 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1603 |
| 73 | 85102 | Grand'Landes | 85 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10687 |
| 74 | 76530 | Robertot | 76 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1195 |
| 75 | 76654 | Saint-Vaast-du-Val | 76 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3746 |
| 76 | 16038 | Benest | 16 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9567 |
| 77 | 22146 | Mellionnec | 22 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 1/10 | 608 |
| 78 | 55477 | Savonnières-en-Perthois | 55 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 3140 |
| 79 | 76324 | Grèges | 76 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 2938 |
| 80 | 88163 | Essegney | 88 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 1337 |
| 81 | 51059 | Bignicourt-sur-Marne | 51 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 1280 |
| 82 | 85113 | L'Île-d'Yeu | 85 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9005 |
| 83 | 60423 | Montmacq | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10096 |
| 84 | 60280 | Gourchelles | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 12912 |
| 85 | 22317 | Saint-Méloir-des-Bois | 22 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10472 |
| 86 | 80422 | Hautvillers-Ouville | 80 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10002 |
| 87 | 72134 | Flée | 72 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees | 2 | 9/10 | 8348 |
| 88 | 23058 | Le Chauchet | 23 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 13324 |
| 89 | 78557 | Saint-Hilarion | 78 | non | 7/8 | non | ok | ok | bloquee,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 9/10 | 1899 |
| 90 | 44026 | Carquefou | 44 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 9/10 | 8674 |
| 91 | 88459 | Soncourt | 88 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 3958 |
| 92 | 61240 | Macé | 61 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3569 |
| 93 | 76492 | Ouville-la-Rivière | 76 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,bloquee | 1 | 9/10 | 3748 |
| 94 | 71164 | Curtil-sous-Burnand | 71 | non | 6/8 | non | non | ok | bloquee,bloquee,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 9/10 | 3594 |
| 95 | 56158 | Plescop | 56 | non | 0/8 | non | non | non | — | 0 | ?/10 | 8893 |
| 96 | 24025 | Bars | 24 | non | 0/8 | non | non | non | — | 0 | ?/10 | 10301 |
| 97 | 03006 | Arfeuilles | 03 | non | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 9433 |
| 98 | 85008 | Aubigny-Les Clouzeaux | 85 | non | 0/8 | non | non | non | — | 0 | ?/10 | 8506 |
| 99 | 83055 | Fayence | 83 | non | 0/8 | non | non | non | — | 0 | ?/10 | 9795 |
| 100 | 51414 | Olizy | 51 | non | 6/8 | non | non | ok | contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 1 | 1/10 | 634 |
| 101 | 97302 | Cayenne | 973 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 8818 |
| 102 | 97616 | Sada | 976 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 10665 |
| 103 | 97410 | Saint-Benoît | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 9206 |
| 104 | 97231 | Les Trois-Îlets | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 8845 |
| 105 | 97202 | Les Anses-d'Arlet | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 9433 |
| 106 | 97305 | Macouria | 973 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 6097 |
| 107 | 98738 | Punaauia | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 247 |
| 108 | 97208 | Fonds-Saint-Denis | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 11804 |
| 109 | 97131 | Terre-de-Haut | 971 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee | 2 | 9/10 | 3701 |
| 110 | 98822 | Poindimié | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 347 |
| 111 | 98716 | Fakarava | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 253 |
| 112 | 97121 | Pointe-Noire | 971 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 9319 |
| 113 | 98819 | Ouégoa | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 246 |
| 114 | 98749 | Takaroa | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 265 |
| 115 | 98612 | Sigave | 986 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 241 |
| 116 | 97413 | Saint-Leu | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 11265 |
| 117 | 98751 | Tatakoto | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 366 |
| 118 | 97111 | Deshaies | 971 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 7864 |
| 119 | 98717 | Fangatau | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 269 |
| 120 | 97614 | Ouangani | 976 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 6983 |
| 121 | 97409 | Saint-André | 974 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees | 10 | 9/10 | 2189 |
| 122 | 98817 | Le Mont-Dore | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 255 |
| 123 | 98740 | Rangiroa | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 267 |
| 124 | 97603 | Bandrele | 976 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 3855 |
| 125 | 97314 | Ouanary | 973 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 437 |
| 126 | 98831 | Voh | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 323 |
| 127 | 97234 | Bellefontaine | 972 | oui | 6/8 | non | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 9/10 | 4013 |
| 128 | 98752 | Teva I Uta | 987 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 299 |
| 129 | 98805 | Dumbéa | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 215 |
| 130 | 98816 | Moindou | 988 | oui | 3/8 | non | non | non | — | 0 | 1/10 | 276 |

## Échecs
- 13050 Lambesc (13) : HTTP 502 — HTTP 502
- 60037 Babœuf (60) : HTTP 502 — HTTP 502
- 95277 Gonesse (95) : HTTP 502 — HTTP 502
- 60278 Golancourt (60) : HTTP 502 — HTTP 502
- 2A228 Pietrosella (2A) : HTTP 502 — HTTP 502
- 56264 Kernascléden (56) : HTTP 502 — HTTP 502
- 66097 Lesquerde (66) : HTTP 502 — HTTP 502
- 38254 Monteynard (38) : HTTP 502 — HTTP 502
- 03176 Monétay-sur-Allier (03) : HTTP 502 — HTTP 502
- 52494 Treix (52) : HTTP 502 — HTTP 502
- 31413 Pelleport (31) : HTTP 502 — HTTP 502
- 18172 Orval (18) : HTTP 502 — HTTP 502
- 59218 Étrœungt (59) : HTTP 502 — HTTP 502
- 85102 Grand'Landes (85) : HTTP 502 — HTTP 502
- 16038 Benest (16) : HTTP 502 — HTTP 502
- 85113 L'Île-d'Yeu (85) : HTTP 502 — HTTP 502
- 60423 Montmacq (60) : HTTP 502 — HTTP 502
- 60280 Gourchelles (60) : HTTP 502 — HTTP 502
- 22317 Saint-Méloir-des-Bois (22) : HTTP 502 — HTTP 502
- 80422 Hautvillers-Ouville (80) : HTTP 502 — HTTP 502
- 56158 Plescop (56) : HTTP 502 — HTTP 502
- 24025 Bars (24) : HTTP 502 — HTTP 502
- 85008 Aubigny-Les Clouzeaux (85) : HTTP 502 — HTTP 502
- 83055 Fayence (83) : HTTP 502 — HTTP 502
- 97302 Cayenne (973) : HTTP 502 — HTTP 502
- 97616 Sada (976) : HTTP 502 — HTTP 502
- 97410 Saint-Benoît (974) : HTTP 502 — HTTP 502
- 97231 Les Trois-Îlets (972) : HTTP 502 — HTTP 502
- 97202 Les Anses-d'Arlet (972) : HTTP 502 — HTTP 502
- 97208 Fonds-Saint-Denis (972) : HTTP 502 — HTTP 502
- 97121 Pointe-Noire (971) : HTTP 502 — HTTP 502
- 97413 Saint-Leu (974) : HTTP 502 — HTTP 502
