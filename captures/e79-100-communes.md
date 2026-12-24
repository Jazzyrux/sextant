# Étape 79 — test 130 communes (métropole + Outre-mer + 30 DROM-COM)

- **Date** : 2026-12-24T11:01:36.102Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261226
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 85 métropole + 15 Outre-mer (graine 20261226, mulberry32, Fisher-Yates) + 30 communes DROM-COM supplémentaires
- **Temps** : 188 s pour 130 appels (concurrence 4), 186798 ms cumulés de requêtes parallèles.
- **Réussite** : 130/130 invocations ok ; 0 échec(s) de requête.
- **Budget** : max 10/10 sous-requêtes par invocation ; plafond respecté : oui.

## nbval par dimension (nombre de faits/valeurs trouvés)

| Dimension | nbval total | nbval médian / commune | communes avec valeur | communes sans valeur |
|---|---:|---:|---:|---:|
| urbanisme | 194 | 1 | 130 | 0 |
| chantiers | 986 | 7 | 130 | 0 |
| meteo | 260 | 2 | 130 | 0 |
| politique | 130 | 1 | 130 | 0 |
| saisonnalite | 272 | 2 | 130 | 0 |
| inegalites | 142 | 1 | 104 | 26 |
| constructibilite | 236 | 2 | 130 | 0 |
| eau | 240 | 2 | 130 | 0 |
| projections | 597 | 5 | 130 | 0 |

## Les 30 communes DROM-COM supplémentaires

| Dimension | nbval total | communes avec valeur | sur |
|---|---:|---:|---:|
| urbanisme | 40 | 30 | 30 |
| chantiers | 156 | 30 | 30 |
| meteo | 60 | 30 | 30 |
| politique | 30 | 30 | 30 |
| saisonnalite | 74 | 30 | 30 |
| inegalites | 23 | 13 | 30 |
| constructibilite | 43 | 30 | 30 |
| eau | 30 | 30 | 30 |
| projections | 113 | 30 | 30 |

## Repli de revenu (échelle publiée écrite à l’écran)

- **81 communes** sur 130 utilisent une échelle de repli FiLoSoFi : commune 71, departement 10.
- Marbaix (59) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Glénouze (86) : revenu commune 2020, INSEE FiLoSoFi, IRIS non publié
- Genté (16) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Verdun-sur-Garonne (82) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Émalleville (27) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Saint-Yrieix-sous-Aixe (87) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Taillis (35) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Saint-Hippolyte (37) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié

## Comparaison avec l’étape précédente (captures/e78-100-communes.json, graine 20261225, 2026-12-24T10:18:10.573Z)

| Dimension | nbval avant | nbval après (100 communes) | écart | communes avec valeur avant | après | écart |
|---|---:|---:|---:|---:|---:|---:|
| urbanisme | 201 | 154 | -47 | 130 | 100 | -30 |
| chantiers | 1013 | 830 | -183 | 130 | 100 | -30 |
| meteo | 240 | 200 | -40 | 130 | 100 | -30 |
| politique | 130 | 100 | -30 | 130 | 100 | -30 |
| saisonnalite | 241 | 198 | -43 | 126 | 100 | -26 |
| inegalites | 144 | 119 | -25 | 105 | 91 | -14 |
| constructibilite | ? | 193 | ? | ? | 100 | ? |
| eau | 232 | 210 | -22 | 130 | 100 | -30 |
| projections | 601 | 484 | -117 | 130 | 100 | -30 |

## Ce qui reste « non trouvé » (source essayée et raison)

### inegalites — 26 commune(s) sans valeur
- Saül (973) : IRIS : aucun revenu médian publié pour cette commune (1 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Vieux-Habitants (971) : IRIS : aucun revenu médian publié pour cette commune (3 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Hao (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Tubuai (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Rangiroa (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Saint-Élie (973) : IRIS : aucun revenu médian publié pour cette commune (1 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Awala-Yalimapo (973) : IRIS : aucun revenu médian publié pour cette commune (1 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Ouvéa (988) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- La Terre-Adélie (984) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Ponérihouen (988, DROM-COM) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Terre-de-Bas (971, DROM-COM) : IRIS : aucun revenu médian publié pour cette commune (1 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Saint-Barthélemy (977, DROM-COM) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant ce territoire ; constat daté du 2026-12-24) — — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- … et 14 autre(s) dans le JSON.

## Échecs par source et code HTTP (comptes du Worker)

| Source | Code | Communes concernées | Exemples |
|---|---|---:|---|
| Vigilance Météo-France (API DonneesPubliquesVigilance) | TOKEN_ABSENT | 130 | Marbaix (59), Glénouze (86), Genté (16) |
| Bison Futé / DIR — événements routiers DATEX II | HTTP_525 | 9 | Saint-Hippolyte (37), Vitrac (15), Charmoy (89) |
| Bison Futé / DIR — RRN (reprise bornée) | HTTP_525 | 3 | Vitrac (15), Vieux-Habitants (971), Rangiroa (987) |
| API Carto GPU (IGN) — zonage PLU | 20 | 1 | Château-Chinon (Ville) (58) |

## Détail par commune

| # | Code | Commune | Dept | OM | ok | HTTP | essais | sous-req | ms | nbval (urb/ch/met/pol/sai/ineg/con/eau/proj) |
|---:|---|---|---|---|---|---:|---:|---:|---:|---|
| 1 | 59374 | Marbaix | 59 | non | oui | 200 | 1 | 10 | 7666 | 2/7/2/1/2/1/2/3/5 |
| 2 | 86106 | Glénouze | 86 | non | oui | 200 | 1 | 10 | 5502 | 2/6/2/1/2/1/2/3/5 |
| 3 | 16151 | Genté | 16 | non | oui | 200 | 1 | 10 | 8089 | 2/13/2/1/2/1/2/2/5 |
| 4 | 82190 | Verdun-sur-Garonne | 82 | non | oui | 200 | 1 | 9 | 5543 | 2/11/2/1/2/1/2/2/5 |
| 5 | 27216 | Émalleville | 27 | non | oui | 200 | 1 | 10 | 4351 | 2/8/2/1/2/1/2/3/5 |
| 6 | 87188 | Saint-Yrieix-sous-Aixe | 87 | non | oui | 200 | 1 | 9 | 2624 | 2/9/2/1/2/1/2/2/5 |
| 7 | 35330 | Taillis | 35 | non | oui | 200 | 1 | 10 | 4080 | 2/13/2/1/2/1/2/3/5 |
| 8 | 37221 | Saint-Hippolyte | 37 | non | oui | 200 | 1 | 10 | 4800 | 2/7/2/1/2/1/2/2/5 |
| 9 | 01123 | Cormoranche-sur-Saône | 01 | non | oui | 200 | 1 | 10 | 3236 | 2/8/2/1/2/1/2/3/5 |
| 10 | 62276 | Douvrin | 62 | non | oui | 200 | 1 | 9 | 2728 | 2/11/2/1/2/4/2/2/5 |
| 11 | 41245 | Séris | 41 | non | oui | 200 | 1 | 9 | 2824 | 2/7/2/1/2/1/2/2/5 |
| 12 | 27534 | Saint-Didier-des-Bois | 27 | non | oui | 200 | 1 | 10 | 3309 | 2/9/2/1/2/1/2/3/5 |
| 13 | 53052 | Champfrémont | 53 | non | oui | 200 | 1 | 10 | 3569 | 2/7/2/1/2/1/2/2/5 |
| 14 | 84026 | Cadenet | 84 | non | oui | 200 | 1 | 9 | 2727 | 2/10/2/1/2/1/2/2/5 |
| 15 | 23193 | Sainte-Feyre | 23 | non | oui | 200 | 1 | 10 | 4279 | 2/9/2/1/2/1/2/3/5 |
| 16 | 76275 | Fontenay | 76 | non | oui | 200 | 1 | 10 | 4010 | 2/15/2/1/2/1/2/3/5 |
| 17 | 54386 | Moriviller | 54 | non | oui | 200 | 1 | 9 | 2692 | 1/8/2/1/2/1/2/2/5 |
| 18 | 25317 | Jallerange | 25 | non | oui | 200 | 1 | 9 | 2140 | 1/6/2/1/2/1/2/2/5 |
| 19 | 70427 | Purgerot | 70 | non | oui | 200 | 1 | 10 | 4628 | 1/5/2/1/2/1/2/3/5 |
| 20 | 89061 | Butteaux | 89 | non | oui | 200 | 1 | 9 | 2444 | 1/8/2/1/2/1/2/2/5 |
| 21 | 71445 | Saint-Marcel | 71 | non | oui | 200 | 1 | 10 | 5015 | 2/9/2/1/2/4/2/3/5 |
| 22 | 12119 | Laguiole | 12 | non | oui | 200 | 1 | 9 | 2444 | 1/5/2/1/2/1/2/2/5 |
| 23 | 54219 | Gellenoncourt | 54 | non | oui | 200 | 1 | 10 | 3619 | 2/9/2/1/2/1/2/3/5 |
| 24 | 58259 | Saint-Parize-en-Viry | 58 | non | oui | 200 | 1 | 10 | 3131 | 1/7/2/1/2/1/2/3/5 |
| 25 | 55329 | Mécrin | 55 | non | oui | 200 | 1 | 10 | 3061 | 1/9/2/1/2/1/2/3/5 |
| 26 | 51166 | Contault | 51 | non | oui | 200 | 1 | 10 | 4495 | 1/8/2/1/2/1/2/3/5 |
| 27 | 27395 | Mélicourt | 27 | non | oui | 200 | 1 | 10 | 3786 | 1/7/2/1/2/1/2/3/5 |
| 28 | 71030 | Bergesserin | 71 | non | oui | 200 | 1 | 10 | 3875 | 1/5/2/1/2/1/2/2/5 |
| 29 | 39333 | Moirans-en-Montagne | 39 | non | oui | 200 | 1 | 9 | 2774 | 1/8/2/1/2/1/2/1/5 |
| 30 | 68205 | Meyenheim | 68 | non | oui | 200 | 1 | 10 | 4001 | 2/10/2/1/2/1/2/2/5 |
| 31 | 90080 | Phaffans | 90 | non | oui | 200 | 1 | 9 | 2595 | 1/13/2/1/2/1/2/2/5 |
| 32 | 54316 | Limey-Remenauville | 54 | non | oui | 200 | 1 | 10 | 4173 | 2/10/2/1/2/1/2/3/5 |
| 33 | 11137 | Félines-Termenès | 11 | non | oui | 200 | 1 | 10 | 3615 | 1/5/2/1/2/1/2/2/5 |
| 34 | 11001 | Aigues-Vives | 11 | non | oui | 200 | 1 | 9 | 2763 | 1/8/2/1/2/1/2/2/5 |
| 35 | 57645 | Semécourt | 57 | non | oui | 200 | 1 | 9 | 2637 | 2/14/2/1/2/1/2/2/5 |
| 36 | 35339 | Trans-la-Forêt | 35 | non | oui | 200 | 1 | 10 | 3362 | 2/9/2/1/2/1/2/3/5 |
| 37 | 23137 | Mourioux-Vieilleville | 23 | non | oui | 200 | 1 | 9 | 3080 | 2/7/2/1/2/1/2/1/5 |
| 38 | 21637 | Tichey | 21 | non | oui | 200 | 1 | 10 | 3722 | 1/6/2/1/2/1/2/3/5 |
| 39 | 55193 | Forges-sur-Meuse | 55 | non | oui | 200 | 1 | 10 | 3812 | 1/10/2/1/2/1/2/3/5 |
| 40 | 74143 | Les Houches | 74 | non | oui | 200 | 1 | 10 | 3492 | 2/15/2/1/2/1/2/2/5 |
| 41 | 55399 | Pareid | 55 | non | oui | 200 | 1 | 10 | 3689 | 1/8/2/1/2/1/2/3/5 |
| 42 | 14630 | Saint-Martin-des-Entrées | 14 | non | oui | 200 | 1 | 10 | 3983 | 2/11/2/1/2/1/2/2/5 |
| 43 | 77048 | Bourron-Marlotte | 77 | non | oui | 200 | 1 | 10 | 4540 | 2/8/2/1/1/1/2/3/5 |
| 44 | 95555 | Saint-Gratien | 95 | non | oui | 200 | 1 | 9 | 2842 | 2/12/2/1/1/5/2/2/5 |
| 45 | 05062 | Le Glaizil | 05 | non | oui | 200 | 1 | 9 | 2147 | 1/9/2/1/2/1/2/1/5 |
| 46 | 83019 | Bormes-les-Mimosas | 83 | non | oui | 200 | 1 | 9 | 2740 | 2/9/2/1/2/4/2/2/5 |
| 47 | 42333 | Villers | 42 | non | oui | 200 | 1 | 9 | 2952 | 2/11/2/1/2/1/2/2/5 |
| 48 | 85160 | Nesmy | 85 | non | oui | 200 | 1 | 9 | 3043 | 2/10/2/1/2/1/2/2/5 |
| 49 | 64214 | Espès-Undurein | 64 | non | oui | 200 | 1 | 9 | 2456 | 2/8/2/1/2/1/2/2/5 |
| 50 | 58108 | Empury | 58 | non | oui | 200 | 1 | 9 | 2016 | 1/6/2/1/2/1/2/2/5 |
| 51 | 86088 | Croutelle | 86 | non | oui | 200 | 1 | 10 | 3213 | 2/13/2/1/2/1/2/3/5 |
| 52 | 58062 | Château-Chinon (Ville) | 58 | non | oui | 200 | 1 | 9 | 11019 | 1/5/2/1/2/1/2/1/5 |
| 53 | 39377 | Mutigney | 39 | non | oui | 200 | 1 | 10 | 3250 | 1/5/2/1/2/1/2/3/5 |
| 54 | 39478 | Saint-Claude | 39 | non | oui | 200 | 1 | 9 | 2768 | 2/6/2/1/2/5/2/1/5 |
| 55 | 07195 | La Rochette | 07 | non | oui | 200 | 1 | 9 | 2649 | 1/9/2/1/2/1/2/2/5 |
| 56 | 27200 | Dardez | 27 | non | oui | 200 | 1 | 10 | 3207 | 2/8/2/1/2/1/2/3/5 |
| 57 | 64313 | Lantabat | 64 | non | oui | 200 | 1 | 10 | 3067 | 2/10/2/1/2/1/2/3/5 |
| 58 | 51321 | Lhéry | 51 | non | oui | 200 | 1 | 10 | 2991 | 1/11/2/1/2/1/2/2/5 |
| 59 | 02594 | Passy-en-Valois | 02 | non | oui | 200 | 1 | 10 | 3696 | 2/10/2/1/2/1/2/2/5 |
| 60 | 07129 | Lamastre | 07 | non | oui | 200 | 1 | 9 | 2184 | 2/9/2/1/2/1/2/2/5 |
| 61 | 82083 | Lachapelle | 82 | non | oui | 200 | 1 | 10 | 3239 | 2/6/2/1/2/1/2/2/5 |
| 62 | 72196 | Mézières-sur-Ponthouin | 72 | non | oui | 200 | 1 | 9 | 2518 | 1/7/2/1/2/1/2/2/5 |
| 63 | 76401 | Arelaune-en-Seine | 76 | non | oui | 200 | 1 | 10 | 4209 | 2/10/2/1/2/1/2/3/5 |
| 64 | 62779 | Sarton | 62 | non | oui | 200 | 1 | 9 | 2016 | 2/7/2/1/2/1/2/2/5 |
| 65 | 54008 | Allain | 54 | non | oui | 200 | 1 | 9 | 1944 | 2/11/2/1/2/1/2/2/5 |
| 66 | 77320 | Mouroux | 77 | non | oui | 200 | 1 | 9 | 2532 | 1/9/2/1/1/1/2/2/5 |
| 67 | 34264 | Saint-Jean-de-Buèges | 34 | non | oui | 200 | 1 | 10 | 4057 | 1/9/2/1/2/1/2/2/5 |
| 68 | 82089 | Lamagistère | 82 | non | oui | 200 | 1 | 10 | 3982 | 2/7/2/1/2/1/2/3/5 |
| 69 | 2B243 | Polveroso | 2B | non | oui | 200 | 1 | 10 | 4598 | 1/9/2/1/1/1/2/3/5 |
| 70 | 10077 | Champigny-sur-Aube | 10 | non | oui | 200 | 1 | 10 | 3340 | 1/7/2/1/2/1/2/2/5 |
| 71 | 24335 | Port-Sainte-Foy-et-Ponchapt | 24 | non | oui | 200 | 1 | 9 | 2075 | 2/7/2/1/2/1/2/2/5 |
| 72 | 94046 | Maisons-Alfort | 94 | non | oui | 200 | 1 | 9 | 3443 | 2/14/2/1/1/4/2/2/5 |
| 73 | 32144 | Gazax-et-Baccarisse | 32 | non | oui | 200 | 1 | 9 | 2705 | 1/5/2/1/2/1/2/2/5 |
| 74 | 88490 | Valleroy-le-Sec | 88 | non | oui | 200 | 1 | 10 | 4254 | 1/10/2/1/2/1/2/2/5 |
| 75 | 62456 | Houchin | 62 | non | oui | 200 | 3 | 10 | 30078 | 2/11/2/1/2/1/2/3/5 |
| 76 | 50538 | Saint-Pierre-de-Semilly | 50 | non | oui | 200 | 1 | 9 | 3828 | 2/13/2/1/2/1/2/2/5 |
| 77 | 18105 | Gron | 18 | non | oui | 200 | 5 | 9 | 66427 | 2/7/2/1/2/1/2/2/5 |
| 78 | 16244 | Nersac | 16 | non | oui | 200 | 1 | 10 | 3351 | 2/12/2/1/2/1/2/2/5 |
| 79 | 72312 | Saint-Pierre-des-Bois | 72 | non | oui | 200 | 4 | 9 | 42051 | 2/7/2/1/2/1/2/2/5 |
| 80 | 15264 | Vitrac | 15 | non | oui | 200 | 3 | 10 | 28285 | 2/9/2/1/2/1/2/2/5 |
| 81 | 89085 | Charmoy | 89 | non | oui | 200 | 2 | 10 | 19441 | 1/6/2/1/2/1/2/3/4 |
| 82 | 02183 | Chevregny | 02 | non | oui | 200 | 1 | 9 | 4106 | 1/13/2/1/2/1/2/2/5 |
| 83 | 10208 | La Louptière-Thénard | 10 | non | oui | 200 | 1 | 9 | 3947 | 1/8/2/1/2/1/2/2/5 |
| 84 | 68116 | Gundolsheim | 68 | non | oui | 200 | 2 | 10 | 12364 | 2/10/2/1/2/1/2/2/5 |
| 85 | 57558 | Puttigny | 57 | non | oui | 200 | 2 | 9 | 16846 | 1/9/2/1/2/1/2/2/5 |
| 86 | 97352 | Saül | 973 | oui | oui | 200 | 1 | 8 | 2418 | 1/4/2/1/1/0/2/1/5 |
| 87 | 97220 | Rivière-Pilote | 972 | oui | oui | 200 | 1 | 10 | 4652 | 2/7/2/1/1/5/2/1/5 |
| 88 | 97134 | Vieux-Habitants | 971 | oui | oui | 200 | 3 | 10 | 34474 | 2/6/2/1/1/0/2/1/4 |
| 89 | 98720 | Hao | 987 | oui | oui | 200 | 1 | 9 | 2368 | 1/4/2/1/4/0/1/1/3 |
| 90 | 98729 | Moorea-Maiao | 987 | oui | oui | 200 | 1 | 9 | 2086 | 1/5/2/1/4/1/1/1/3 |
| 91 | 98753 | Tubuai | 987 | oui | oui | 200 | 1 | 9 | 2119 | 1/4/2/1/4/0/1/1/3 |
| 92 | 98740 | Rangiroa | 987 | oui | oui | 200 | 2 | 10 | 12711 | 1/4/2/1/4/0/1/1/3 |
| 93 | 97222 | Le Robert | 972 | oui | oui | 200 | 1 | 10 | 6265 | 2/10/2/1/1/5/2/1/5 |
| 94 | 97358 | Saint-Élie | 973 | oui | oui | 200 | 1 | 8 | 6980 | 1/4/2/1/1/0/2/1/5 |
| 95 | 97361 | Awala-Yalimapo | 973 | oui | oui | 200 | 1 | 8 | 4173 | 1/4/2/1/1/0/2/1/5 |
| 96 | 97603 | Bandrele | 976 | oui | oui | 200 | 1 | 9 | 3978 | 1/6/2/1/1/1/2/1/5 |
| 97 | 98820 | Ouvéa | 988 | oui | oui | 200 | 2 | 9 | 9016 | 1/4/2/1/4/0/1/1/3 |
| 98 | 97606 | Chirongui | 976 | oui | oui | 200 | 1 | 9 | 2950 | 1/6/2/1/1/1/2/1/5 |
| 99 | 98414 | La Terre-Adélie | 984 | oui | oui | 200 | 2 | 9 | 13134 | 1/4/2/1/1/0/1/1/3 |
| 100 | 98735 | Papeete | 987 | oui | oui | 200 | 1 | 9 | 2204 | 1/6/2/1/4/1/1/1/3 |
| 101 | 98823 | Ponérihouen | 988 | oui | oui | 200 | 3 | 10 | 23099 | 1/4/2/1/4/0/1/1/3 |
| 102 | 97604 | Bouéni | 976 | oui | oui | 200 | 2 | 10 | 13412 | 1/4/2/1/1/1/2/1/5 |
| 103 | 97309 | Remire-Montjoly | 973 | oui | oui | 200 | 2 | 8 | 12633 | 2/7/2/1/1/1/2/1/5 |
| 104 | 97130 | Terre-de-Bas | 971 | oui | oui | 200 | 1 | 10 | 6314 | 2/7/2/1/1/0/2/1/5 |
| 105 | 97701 | Saint-Barthélemy | 977 | oui | oui | 200 | 1 | 9 | 6613 | 1/4/2/1/1/0/1/1/3 |
| 106 | 97107 | Capesterre-Belle-Eau | 971 | oui | oui | 200 | 1 | 9 | 5018 | 2/8/2/1/1/1/2/1/5 |
| 107 | 98755 | Tureia | 987 | oui | oui | 200 | 1 | 9 | 1983 | 1/4/2/1/4/0/1/1/3 |
| 108 | 98756 | Ua-Huka | 987 | oui | oui | 200 | 1 | 9 | 1902 | 1/4/2/1/4/0/1/1/3 |
| 109 | 97404 | L'Étang-Salé | 974 | oui | oui | 200 | 1 | 9 | 3341 | 2/7/2/1/1/4/2/1/5 |
| 110 | 97357 | Grand-Santi | 973 | oui | oui | 200 | 1 | 8 | 2674 | 1/4/2/1/1/0/2/1/5 |
| 111 | 98731 | Nuku-Hiva | 987 | oui | oui | 200 | 1 | 9 | 1901 | 1/4/2/1/4/0/1/1/3 |
| 112 | 98611 | Alo | 986 | oui | oui | 200 | 1 | 9 | 1803 | 1/4/2/1/3/0/1/1/3 |
| 113 | 98725 | Mahina | 987 | oui | oui | 200 | 1 | 9 | 1723 | 1/4/2/1/4/1/1/1/3 |
| 114 | 98722 | Hitiaa O Te Ra | 987 | oui | oui | 200 | 1 | 9 | 2080 | 1/4/2/1/4/0/1/1/3 |
| 115 | 97233 | Le Morne-Vert | 972 | oui | oui | 200 | 1 | 10 | 5617 | 2/6/2/1/1/1/2/1/4 |
| 116 | 98830 | Touho | 988 | oui | oui | 200 | 1 | 9 | 2189 | 1/4/2/1/4/0/1/1/3 |
| 117 | 98832 | Yaté | 988 | oui | oui | 200 | 1 | 9 | 1803 | 1/4/2/1/4/0/1/1/3 |
| 118 | 98724 | Huahine | 987 | oui | oui | 200 | 1 | 9 | 2043 | 1/4/2/1/4/0/1/1/3 |
| 119 | 98613 | Uvea | 986 | oui | oui | 200 | 1 | 9 | 1920 | 1/4/2/1/3/0/1/1/3 |
| 120 | 97423 | Les Trois-Bassins | 974 | oui | oui | 200 | 1 | 10 | 5725 | 2/6/2/1/1/4/2/1/5 |
| 121 | 97215 | Macouba | 972 | oui | oui | 200 | 1 | 9 | 3999 | 2/7/2/1/1/1/2/1/5 |
| 122 | 98712 | Arue | 987 | oui | oui | 200 | 1 | 9 | 2479 | 1/4/2/1/4/1/1/1/3 |
| 123 | 98730 | Napuka | 987 | oui | oui | 200 | 1 | 9 | 2247 | 1/4/2/1/4/0/1/1/3 |
| 124 | 97617 | Tsingoni | 976 | oui | oui | 200 | 1 | 10 | 5213 | 2/7/2/1/1/1/2/1/5 |
| 125 | 98738 | Punaauia | 987 | oui | oui | 200 | 1 | 9 | 2265 | 1/6/2/1/4/1/1/1/3 |
| 126 | 97106 | Bouillante | 971 | oui | oui | 200 | 1 | 9 | 3899 | 2/7/2/1/1/0/2/1/5 |
| 127 | 97801 | Saint-Martin | 978 | oui | oui | 200 | 1 | 9 | 1988 | 1/6/2/1/1/1/2/1/3 |
| 128 | 98828 | Sarraméa | 988 | oui | oui | 200 | 1 | 9 | 1863 | 1/4/2/1/4/0/1/1/3 |
| 129 | 97209 | Fort-de-France | 972 | oui | oui | 200 | 1 | 10 | 4482 | 2/9/2/1/1/5/2/1/5 |
| 130 | 98817 | Le Mont-Dore | 988 | oui | oui | 200 | 1 | 9 | 2046 | 1/5/2/1/2/0/1/1/3 |
