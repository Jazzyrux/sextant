# Étape 80 — test prod 130 communes (100 tirées + 30 DROM-COM)

- **Date** : 2026-12-24T16:27:48.491Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261225
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 100 métropole + 0 Outre-mer sur 100 tirées (graine 20261225, mulberry32, Fisher-Yates) + 30 DROM-COM supplémentaires
- **Échecs de requête** : 45
- **Budget** : moyenne 1.59 / 10, max 5 / 10, dépassements 0
- **nbval par dimension** : commune 85/130 · parcellaire 71/130 · zonage 85/130 · ppr 85/130 · monuments 71/130 · sites 66/130 · verdicts 71/130 · budget 85/130
- **nbval moyen** : 4.76 / 8 — distribution : 0→45 4→14 7→5 8→66
- **PPR WFS lu** : 85/130 · **communes avec contrainte parcellaire** : 47/130 · **DROM-COM** : 30

| # | code | commune | dept | DROM-COM | nbval | PPR | sites | monuments | verdicts | contraintes | budget | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 38494 | Soleymieu | 38 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (673) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 4025 |
| 2 | 77190 | Fontains | 77 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (206) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 3035 |
| 3 | 80569 | Morcourt | 80 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (226) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 2196 |
| 4 | 29280 | Telgruc-sur-Mer | 29 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (103) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 3381 |
| 5 | 24545 | Teillots | 24 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (199) | ok | ok | bloquee,constructible,bloquee,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2915 |
| 6 | 68158 | Jettingen | 68 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (239) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2593 |
| 7 | 24401 | Sainte-Eulalie-d'Ans | 24 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (199) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 3157 |
| 8 | 14184 | Cottun | 14 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (470) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2436 |
| 9 | 13050 | Lambesc | 13 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (239) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 11 | 3/10 | 4492 |
| 10 | 50356 | Moon-sur-Elle | 50 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (182) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2795 |
| 11 | 07183 | Pradons | 07 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (163) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2700 |
| 12 | 55189 | Fleury-devant-Douaumont | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | constructible,bloquee,constructible,bloquee,constructible,bloquee,constructible,bloquee | 4 | 1/10 | 2305 |
| 13 | 91577 | Saintry-sur-Seine | 91 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (132) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2675 |
| 14 | 45216 | Mormant-sur-Vernisson | 45 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (117) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2408 |
| 15 | 25335 | Liebvillers | 25 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (207) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2327 |
| 16 | 54312 | Lesménils | 54 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (218) | ok | ok | bloquee,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2609 |
| 17 | 11439 | Villespy | 11 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (725) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 3035 |
| 18 | 66020 | Bolquère | 66 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (606) | ok | ok | constructible,constructible,bloquee,constructible,constructible,bloquee,constructible,constructible | 2 | 1/10 | 2862 |
| 19 | 31284 | Lauzerville | 31 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (712) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 2491 |
| 20 | 47285 | Samazan | 47 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (143) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2943 |
| 21 | 60037 | Babœuf | 60 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (191) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2576 |
| 22 | 55175 | Érize-la-Brûlée | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 2304 |
| 23 | 54179 | Éply | 54 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (218) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2530 |
| 24 | 88326 | Neuvillers-sur-Fave | 88 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2295 |
| 25 | 01215 | Surjoux-Lhopital | 01 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (191) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 1/10 | 2886 |
| 26 | 55439 | Ronvaux | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 2645 |
| 27 | 95277 | Gonesse | 95 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (178) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 5 | 2/10 | 3515 |
| 28 | 27277 | La Baronnie | 27 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (152) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 4133 |
| 29 | 42300 | Sevelinges | 42 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (182) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 2875 |
| 30 | 06009 | Bairols | 06 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (189) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2689 |
| 31 | 35117 | Gaël | 35 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (188) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 2/10 | 4987 |
| 32 | 61500 | La Ventrouze | 61 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (106) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 1/10 | 2367 |
| 33 | 60278 | Golancourt | 60 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (191) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2266 |
| 34 | 14496 | Périgny | 14 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (470) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 2945 |
| 35 | 51428 | Les Petites-Loges | 51 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (399) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2329 |
| 36 | 2A228 | Pietrosella | 2A | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (58) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 3 | 1/10 | 3164 |
| 37 | 64279 | Itxassou | 64 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (195) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 2/10 | 3745 |
| 38 | 56264 | Kernascléden | 56 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (135) | ok | ok | constructible,constructible,constructible,constructible,bloquee,constructible,constructible,constructible | 2 | 1/10 | 2587 |
| 39 | 66097 | Lesquerde | 66 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (606) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 2831 |
| 40 | 01331 | Saint-Alban | 01 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (191) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2298 |
| 41 | 14027 | Les Monts d'Aunay | 14 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2249 |
| 42 | 38254 | Monteynard | 38 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (673) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 2705 |
| 43 | 76182 | Cliponville | 76 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (466) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 3520 |
| 44 | 21072 | Bézouotte | 21 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (121) | ok | ok | constructible,bloquee,constructible,bloquee,bloquee,bloquee,constructible,bloquee | 1 | 1/10 | 2175 |
| 45 | 42254 | Saint-Marcel-de-Félines | 42 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (182) | ok | ok | constructible,bloquee,constructible,bloquee,constructible,constructible,bloquee,constructible | 1 | 1/10 | 2919 |
| 46 | 2B332 | Urtaca | 2B | non | 0/8 | non | non | non | — | 0 | ?/10 | 2332 |
| 47 | 03176 | Monétay-sur-Allier | 03 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (98) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2524 |
| 48 | 65104 | Boulin | 65 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1848 |
| 49 | 88385 | Remoncourt | 88 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2455 |
| 50 | 57268 | Guébling | 57 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2213 |
| 51 | 70041 | Autrey-lès-Gray | 70 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 2/10 | 2634 |
| 52 | 77424 | Saint-Martin-du-Boschet | 77 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2374 |
| 53 | 16039 | Bernac | 16 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (115) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 3117 |
| 54 | 52494 | Treix | 52 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (34) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2294 |
| 55 | 10129 | Dosches | 10 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2445 |
| 56 | 62131 | Bihucourt | 62 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (358) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2396 |
| 57 | 31413 | Pelleport | 31 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (712) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 3354 |
| 58 | 18172 | Orval | 18 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2374 |
| 59 | 59218 | Étrœungt | 59 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (333) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 3372 |
| 60 | 17339 | Saint-Germain-de-Lusignan | 17 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1437 |
| 61 | 52113 | Chassigny | 52 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (34) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 1/10 | 2300 |
| 62 | 72021 | Avoise | 72 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2051 |
| 63 | 38526 | Vatilieu | 38 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1871 |
| 64 | 65237 | Juncalas | 65 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (423) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2382 |
| 65 | 15096 | Lascelle | 15 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1819 |
| 66 | 41208 | Saint-Étienne-des-Guérets | 41 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2452 |
| 67 | 57609 | Saint-Epvre | 57 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (183) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2107 |
| 68 | 34310 | Thézan-lès-Béziers | 34 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1637 |
| 69 | 67312 | Mutzenhouse | 67 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (238) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 2237 |
| 70 | 08236 | Jandun | 08 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV (117) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2653 |
| 71 | 67186 | Hegeney | 67 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1938 |
| 72 | 25325 | Landresse | 25 | non | 0/8 | non | non | non | — | 0 | ?/10 | 3824 |
| 73 | 85102 | Grand'Landes | 85 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (171) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 2793 |
| 74 | 76530 | Robertot | 76 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2034 |
| 75 | 76654 | Saint-Vaast-du-Val | 76 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (466) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 2374 |
| 76 | 16038 | Benest | 16 | non | 0/8 | non | non | non | — | 0 | ?/10 | 3285 |
| 77 | 22146 | Mellionnec | 22 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2050 |
| 78 | 55477 | Savonnières-en-Perthois | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 2435 |
| 79 | 76324 | Grèges | 76 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1561 |
| 80 | 88163 | Essegney | 88 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2197 |
| 81 | 51059 | Bignicourt-sur-Marne | 51 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2007 |
| 82 | 85113 | L'Île-d'Yeu | 85 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (171) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 9 | 5/10 | 6099 |
| 83 | 60423 | Montmacq | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2000 |
| 84 | 60280 | Gourchelles | 60 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1950 |
| 85 | 22317 | Saint-Méloir-des-Bois | 22 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2286 |
| 86 | 80422 | Hautvillers-Ouville | 80 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1321 |
| 87 | 72134 | Flée | 72 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (125) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 2600 |
| 88 | 23058 | Le Chauchet | 23 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2380 |
| 89 | 78557 | Saint-Hilarion | 78 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1916 |
| 90 | 44026 | Carquefou | 44 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (122) | ok | ok | constructible,constructible,bloquee,constructible,bloquee,constructible,constructible,constructible | 3 | 3/10 | 4787 |
| 91 | 88459 | Soncourt | 88 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2201 |
| 92 | 61240 | Macé | 61 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2069 |
| 93 | 76492 | Ouville-la-Rivière | 76 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2022 |
| 94 | 71164 | Curtil-sous-Burnand | 71 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (114) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 2599 |
| 95 | 56158 | Plescop | 56 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2021 |
| 96 | 24025 | Bars | 24 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2479 |
| 97 | 03006 | Arfeuilles | 03 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (98) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 3727 |
| 98 | 85008 | Aubigny-Les Clouzeaux | 85 | non | 0/8 | non | non | non | — | 0 | ?/10 | 1403 |
| 99 | 83055 | Fayence | 83 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2536 |
| 100 | 51414 | Olizy | 51 | non | 0/8 | non | non | non | — | 0 | ?/10 | 2098 |
| 101 | 97302 | Cayenne | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | bloquee,bloquee,contraintes_non_publiees,contraintes_non_publiees,bloquee,bloquee,bloquee,bloquee | 25 | 3/10 | 3955 |
| 102 | 97616 | Sada | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 2/10 | 3088 |
| 103 | 97410 | Saint-Benoît | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2843 |
| 104 | 97231 | Les Trois-Îlets | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 1943 |
| 105 | 97202 | Les Anses-d'Arlet | 972 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (207) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 7 | 1/10 | 2652 |
| 106 | 97305 | Macouria | 973 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2148 |
| 107 | 98738 | Punaauia | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3789 |
| 108 | 97208 | Fonds-Saint-Denis | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 1772 |
| 109 | 97131 | Terre-de-Haut | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | contraintes_non_publiees,contraintes_non_publiees,bloquee,contraintes_non_publiees,bloquee,contraintes_non_publiees,bloquee,bloquee | 7 | 1/10 | 2397 |
| 110 | 98822 | Poindimié | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3130 |
| 111 | 98716 | Fakarava | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3166 |
| 112 | 97121 | Pointe-Noire | 971 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2767 |
| 113 | 98819 | Ouégoa | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3077 |
| 114 | 98749 | Takaroa | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3056 |
| 115 | 98612 | Sigave | 986 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3364 |
| 116 | 97413 | Saint-Leu | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 6275 |
| 117 | 98751 | Tatakoto | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 2956 |
| 118 | 97111 | Deshaies | 971 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2359 |
| 119 | 98717 | Fangatau | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3643 |
| 120 | 97614 | Ouangani | 976 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2121 |
| 121 | 97409 | Saint-André | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2471 |
| 122 | 98817 | Le Mont-Dore | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3430 |
| 123 | 98740 | Rangiroa | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 2897 |
| 124 | 97603 | Bandrele | 976 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 2226 |
| 125 | 97314 | Ouanary | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 2400 |
| 126 | 98831 | Voh | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 2921 |
| 127 | 97234 | Bellefontaine | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 1396 |
| 128 | 98752 | Teva I Uta | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3238 |
| 129 | 98805 | Dumbéa | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 2933 |
| 130 | 98816 | Moindou | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 3102 |

## Échecs
- 14027 Les Monts d'Aunay (14) : HTTP 502 — HTTP 502 — Site unavailable
- 2B332 Urtaca (2B) : HTTP 502 — HTTP 502 — Site unavailable
- 65104 Boulin (65) : HTTP 502 — HTTP 502 — Site unavailable
- 57268 Guébling (57) : HTTP 502 — HTTP 502 — Site unavailable
- 77424 Saint-Martin-du-Boschet (77) : HTTP 502 — HTTP 502 — Site unavailable
- 10129 Dosches (10) : HTTP 502 — HTTP 502 — Site unavailable
- 18172 Orval (18) : HTTP 502 — HTTP 502 — Site unavailable
- 17339 Saint-Germain-de-Lusignan (17) : HTTP 502 — HTTP 502 — Site unavailable
- 72021 Avoise (72) : HTTP 502 — HTTP 502 — Site unavailable
- 38526 Vatilieu (38) : HTTP 502 — HTTP 502 — Site unavailable
- 15096 Lascelle (15) : HTTP 502 — HTTP 502 — Site unavailable
- 41208 Saint-Étienne-des-Guérets (41) : HTTP 502 — HTTP 502 — Site unavailable
- 34310 Thézan-lès-Béziers (34) : HTTP 502 — HTTP 502 — Site unavailable
- 67186 Hegeney (67) : HTTP 502 — HTTP 502 — Site unavailable
- 25325 Landresse (25) : HTTP 502 — HTTP 502 — Site unavailable
- 76530 Robertot (76) : HTTP 502 — HTTP 502 — Site unavailable
- 16038 Benest (16) : HTTP 502 — HTTP 502 — Site unavailable
- 22146 Mellionnec (22) : HTTP 502 — HTTP 502 — Site unavailable
- 76324 Grèges (76) : HTTP 502 — HTTP 502 — Site unavailable
- 88163 Essegney (88) : HTTP 502 — HTTP 502 — Site unavailable
- 51059 Bignicourt-sur-Marne (51) : HTTP 502 — HTTP 502 — Site unavailable
- 60423 Montmacq (60) : HTTP 502 — HTTP 502 — Site unavailable
- 60280 Gourchelles (60) : HTTP 502 — HTTP 502 — Site unavailable
- 22317 Saint-Méloir-des-Bois (22) : HTTP 502 — HTTP 502 — Site unavailable
- 80422 Hautvillers-Ouville (80) : HTTP 502 — HTTP 502 — Site unavailable
- 23058 Le Chauchet (23) : HTTP 502 — HTTP 502 — Site unavailable
- 78557 Saint-Hilarion (78) : HTTP 502 — HTTP 502 — Site unavailable
- 61240 Macé (61) : HTTP 502 — HTTP 502 — Site unavailable
- 76492 Ouville-la-Rivière (76) : HTTP 502 — HTTP 502 — Site unavailable
- 56158 Plescop (56) : HTTP 502 — HTTP 502 — Site unavailable
- 24025 Bars (24) : HTTP 502 — HTTP 502 — Site unavailable
- 85008 Aubigny-Les Clouzeaux (85) : HTTP 502 — HTTP 502 — Site unavailable
- 83055 Fayence (83) : HTTP 502 — HTTP 502 — Site unavailable
- 51414 Olizy (51) : HTTP 502 — HTTP 502 — Site unavailable
- 97410 Saint-Benoît (974) : HTTP 502 — HTTP 502 — Site unavailable
- 97231 Les Trois-Îlets (972) : HTTP 502 — HTTP 502 — Site unavailable
- 97305 Macouria (973) : HTTP 502 — HTTP 502 — Site unavailable
- 97208 Fonds-Saint-Denis (972) : HTTP 502 — HTTP 502 — Site unavailable
- 97121 Pointe-Noire (971) : HTTP 502 — HTTP 502 — Site unavailable
- 97413 Saint-Leu (974) : HTTP 502 — HTTP 502 — Site unavailable
- 97111 Deshaies (971) : HTTP 502 — HTTP 502 — Site unavailable
- 97614 Ouangani (976) : HTTP 502 — HTTP 502 — Site unavailable
- 97409 Saint-André (974) : HTTP 502 — HTTP 502 — Site unavailable
- 97603 Bandrele (976) : HTTP 502 — HTTP 502 — Site unavailable
- 97234 Bellefontaine (972) : HTTP 502 — HTTP 502 — Site unavailable
