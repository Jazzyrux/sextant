# Étape 78 — test 130 communes (métropole + Outre-mer + 30 DROM-COM)

- **Date** : 2026-12-24T10:18:10.573Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261225
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 85 métropole + 15 Outre-mer (graine 20261225, mulberry32, Fisher-Yates) + 30 communes DROM-COM supplémentaires
- **Temps** : 295.6 s pour 130 appels (concurrence 2), 293299 ms cumulés de requêtes parallèles.
- **Réussite** : 130/130 invocations ok ; 0 échec(s) de requête.
- **Budget** : max 10/10 sous-requêtes par invocation ; plafond respecté : oui.

## nbval par dimension (nombre de faits/valeurs trouvés)

| Dimension | nbval total | nbval médian / commune | communes avec valeur | communes sans valeur |
|---|---:|---:|---:|---:|
| urbanisme | 201 | 2 | 130 | 0 |
| chantiers | 1013 | 8 | 130 | 0 |
| meteo | 240 | 2 | 130 | 0 |
| politique | 130 | 1 | 130 | 0 |
| saisonnalite | 241 | 2 | 126 | 4 |
| inegalites | 144 | 1 | 105 | 25 |
| eau | 232 | 2 | 130 | 0 |
| projections | 601 | 5 | 130 | 0 |

## Les 30 communes DROM-COM supplémentaires

| Dimension | nbval total | communes avec valeur | sur |
|---|---:|---:|---:|
| urbanisme | 44 | 30 | 30 |
| chantiers | 179 | 30 | 30 |
| meteo | 50 | 30 | 30 |
| politique | 30 | 30 | 30 |
| saisonnalite | 41 | 27 | 30 |
| inegalites | 41 | 16 | 30 |
| eau | 30 | 30 | 30 |
| projections | 130 | 30 | 30 |

## Repli de revenu (échelle publiée écrite à l’écran)

- **85 communes** sur 130 utilisent une échelle de repli FiLoSoFi : commune 78, departement 7.
- Campagne-lès-Wardrecques (62) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Saules (25) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Saint-Genou (36) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Mesnois (39) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Neuvillette (80) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Mollans (70) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Saint-Martin-d'Auxy (71) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié
- Aubigny (14) : revenu commune 2021, INSEE FiLoSoFi, IRIS non publié

## Comparaison avec l’étape précédente (captures/e77-100-communes.json, graine 20261224, 2026-12-24T09:42:54.960Z)

| Dimension | nbval avant | nbval après (100 communes) | écart | communes avec valeur avant | après | écart |
|---|---:|---:|---:|---:|---:|---:|
| urbanisme | 160 | 157 | -3 | 100 | 100 | +0 |
| chantiers | 603 | 834 | +231 | 100 | 100 | +0 |
| meteo | 194 | 190 | -4 | 100 | 100 | +0 |
| politique | 100 | 100 | +0 | 100 | 100 | +0 |
| saisonnalite | 175 | 200 | +25 | 94 | 99 | +5 |
| inegalites | 23 | 103 | +80 | 7 | 89 | +82 |
| eau | 212 | 202 | -10 | 100 | 100 | +0 |
| projections | 488 | 471 | -17 | 100 | 100 | +0 |

## Ce qui reste « non trouvé » (source essayée et raison)

### saisonnalite — 4 commune(s) sans valeur
- Îles Saint-Paul et Nouvelle-Amsterdam (984) :  Aucune série mensuelle ni normale climatique mensuelle trouvée pour ce lieu (Sitadel2 : Sitadel2 — logements autorisés et commencés (SDES / DiDo) : Sitadel2 : reprise programmée au 2026-12-30T07:45:00.000Z (HTTP 400 avant cette date) — appel écrit, aucun appe — sources : Open-Meteo Climate 1991-2020, SNCF Open Data — régularité mensuelle TER, Sitadel2 (séries mensuelles communales — reprise 2026-12-30), INSEE / DVF mensuel, ISPF (Polynésie française) — 10102, 10001, 10105, ISEE (Nouvelle-Calédonie) — RP 2025, emploi RP 2019, STSEE / INSEE (Wallis-et-Futuna) — RP 2023
- Archipel des Crozet (984, DROM-COM) :  Aucune série mensuelle ni normale climatique mensuelle trouvée pour ce lieu (Sitadel2 : Sitadel2 — logements autorisés et commencés (SDES / DiDo) : Sitadel2 : reprise programmée au 2026-12-30T07:45:00.000Z (HTTP 400 avant cette date) — appel écrit, aucun appe — sources : Open-Meteo Climate 1991-2020, SNCF Open Data — régularité mensuelle TER, Sitadel2 (séries mensuelles communales — reprise 2026-12-30), INSEE / DVF mensuel, ISPF (Polynésie française) — 10102, 10001, 10105, ISEE (Nouvelle-Calédonie) — RP 2025, emploi RP 2019, STSEE / INSEE (Wallis-et-Futuna) — RP 2023
- Saint-Martin (978, DROM-COM) :  Aucune série mensuelle ni normale climatique mensuelle trouvée pour ce lieu (Sitadel2 : Sitadel2 — logements autorisés et commencés (SDES / DiDo) : Sitadel2 : reprise programmée au 2026-12-30T07:45:00.000Z (HTTP 400 avant cette date) — appel écrit, aucun appe — sources : Open-Meteo Climate 1991-2020, SNCF Open Data — régularité mensuelle TER, Sitadel2 (séries mensuelles communales — reprise 2026-12-30), INSEE / DVF mensuel, ISPF (Polynésie française) — 10102, 10001, 10105, ISEE (Nouvelle-Calédonie) — RP 2025, emploi RP 2019, STSEE / INSEE (Wallis-et-Futuna) — RP 2023
- Saint-Barthélemy (977, DROM-COM) :  Aucune série mensuelle ni normale climatique mensuelle trouvée pour ce lieu (Sitadel2 : Sitadel2 — logements autorisés et commencés (SDES / DiDo) : Sitadel2 : reprise programmée au 2026-12-30T07:45:00.000Z (HTTP 400 avant cette date) — appel écrit, aucun appe — sources : Open-Meteo Climate 1991-2020, SNCF Open Data — régularité mensuelle TER, Sitadel2 (séries mensuelles communales — reprise 2026-12-30), INSEE / DVF mensuel, ISPF (Polynésie française) — 10102, 10001, 10105, ISEE (Nouvelle-Calédonie) — RP 2025, emploi RP 2019, STSEE / INSEE (Wallis-et-Futuna) — RP 2023

### inegalites — 25 commune(s) sans valeur
- Sainte-Anne (971) : IRIS : aucun revenu médian publié pour cette commune (6 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Îles Saint-Paul et Nouvelle-Amsterdam (984) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Saint-Louis (971) : IRIS : aucun revenu médian publié pour cette commune (1 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Raivavae (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Maupiti (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Nuku-Hiva (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Ouégoa (988) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Ouvéa (988) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Manihi (987) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- L'Île-des-Pins (988) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Sarraméa (988) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- Archipel des Crozet (984, DROM-COM) : IRIS : aucun revenu médian publié pour cette commune (0 IRIS lus ; sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221) — FiLoSoFi n’est pas diffusé par l’INSEE pour ce territoire (Guadeloupe/Guyane/Mayotte/COM hors Martinique et La Réun — sources : INSEE FiLoSoFi IRIS, INSEE FiLoSoFi base communale, INSEE FiLoSoFi base départementale (Q221), INSEE RP IRIS, QPV 2024 (data.gouv)
- … et 13 autre(s) dans le JSON.

## Échecs par source et code HTTP (comptes du Worker)

| Source | Code | Communes concernées | Exemples |
|---|---|---:|---|
| Vigilance Météo-France (API DonneesPubliquesVigilance) | TOKEN_ABSENT | 130 | Campagne-lès-Wardrecques (62), Saules (25), Saint-Genou (36) |
| Bison Futé / DIR — événements routiers DATEX II | HTTP_525 | 10 | Campagne-lès-Wardrecques (62), Saules (25), Laveline-devant-Bruyères (88) |
| Bison Futé / DIR — RRN (reprise bornée) | HTTP_525 | 5 | Saules (25), Laveline-devant-Bruyères (88), Font-Romeu-Odeillo-Via (66) |
| HydroPortail — seuils de crue (page station) | HTTP_500 | 3 | Saint-Martin-d'Auxy (71), Font-Romeu-Odeillo-Via (66), Beuxes (86) |

## Détail par commune

| # | Code | Commune | Dept | OM | ok | HTTP | essais | sous-req | ms | nbval (urb/ch/met/pol/sai/ineg/eau/proj) |
|---:|---|---|---|---|---|---:|---:|---:|---:|---|
| 1 | 62205 | Campagne-lès-Wardrecques | 62 | non | oui | 200 | 1 | 10 | 9666 | 2/9/2/1/2/1/2/4 |
| 2 | 25535 | Saules | 25 | non | oui | 200 | 1 | 10 | 6867 | 1/6/2/1/2/1/3/4 |
| 3 | 36194 | Saint-Genou | 36 | non | oui | 200 | 1 | 9 | 3060 | 2/7/2/1/2/1/2/5 |
| 4 | 39326 | Mesnois | 39 | non | oui | 200 | 1 | 10 | 4422 | 2/8/2/1/2/1/1/5 |
| 5 | 80596 | Neuvillette | 80 | non | oui | 200 | 1 | 10 | 3936 | 1/7/2/1/2/1/1/5 |
| 6 | 70351 | Mollans | 70 | non | oui | 200 | 1 | 9 | 3618 | 2/6/2/1/2/1/2/5 |
| 7 | 71449 | Saint-Martin-d'Auxy | 71 | non | oui | 200 | 1 | 10 | 7521 | 2/10/2/1/2/1/2/5 |
| 8 | 14025 | Aubigny | 14 | non | oui | 200 | 1 | 9 | 2651 | 2/7/2/1/2/1/2/5 |
| 9 | 74209 | Peillonnex | 74 | non | oui | 200 | 1 | 10 | 3579 | 2/10/2/1/2/1/2/5 |
| 10 | 21071 | Bèze | 21 | non | oui | 200 | 1 | 10 | 6712 | 1/6/2/1/2/1/2/5 |
| 11 | 63095 | Charnat | 63 | non | oui | 200 | 1 | 10 | 4487 | 1/11/2/1/2/1/3/5 |
| 12 | 76110 | Bois-Himont | 76 | non | oui | 200 | 1 | 9 | 2182 | 2/11/2/1/2/1/2/5 |
| 13 | 70171 | Corbenay | 70 | non | oui | 200 | 1 | 10 | 5175 | 1/6/2/1/2/1/2/5 |
| 14 | 02040 | Autreppes | 02 | non | oui | 200 | 1 | 9 | 2897 | 1/7/2/1/2/1/2/5 |
| 15 | 76268 | Fongueusemare | 76 | non | oui | 200 | 1 | 10 | 3913 | 2/9/2/1/2/1/3/5 |
| 16 | 21568 | Saint-Rémy | 21 | non | oui | 200 | 1 | 10 | 3299 | 1/6/2/1/2/1/3/5 |
| 17 | 16359 | Salles-d'Angles | 16 | non | oui | 200 | 1 | 10 | 5222 | 2/13/2/1/2/1/2/5 |
| 18 | 73292 | Thénésol | 73 | non | oui | 200 | 1 | 10 | 3397 | 1/15/2/1/2/1/3/5 |
| 19 | 69202 | Sainte-Foy-lès-Lyon | 69 | non | oui | 200 | 1 | 10 | 3978 | 2/9/2/1/2/4/2/5 |
| 20 | 05102 | La Piarre | 05 | non | oui | 200 | 1 | 9 | 2213 | 1/10/2/1/2/1/1/5 |
| 21 | 24022 | Badefols-sur-Dordogne | 24 | non | oui | 200 | 1 | 9 | 3348 | 2/8/2/1/2/1/2/5 |
| 22 | 45288 | Saint-Loup-des-Vignes | 45 | non | oui | 200 | 1 | 10 | 4395 | 2/6/2/1/2/1/3/5 |
| 23 | 37230 | Saint-Ouen-les-Vignes | 37 | non | oui | 200 | 1 | 9 | 2706 | 2/7/2/1/2/1/2/5 |
| 24 | 14045 | Basseneville | 14 | non | oui | 200 | 1 | 9 | 2298 | 2/9/2/1/2/1/2/5 |
| 25 | 88262 | Laveline-devant-Bruyères | 88 | non | oui | 200 | 1 | 10 | 5106 | 1/7/2/1/2/1/3/4 |
| 26 | 14506 | Planquery | 14 | non | oui | 200 | 1 | 10 | 4119 | 2/11/2/1/2/1/2/5 |
| 27 | 59044 | Baisieux | 59 | non | oui | 200 | 1 | 10 | 3570 | 2/11/2/1/2/1/2/5 |
| 28 | 71096 | La Chapelle-sous-Uchon | 71 | non | oui | 200 | 1 | 10 | 4224 | 1/11/2/1/2/1/3/5 |
| 29 | 62704 | Renty | 62 | non | oui | 200 | 1 | 10 | 3924 | 2/9/2/1/2/1/3/5 |
| 30 | 66124 | Font-Romeu-Odeillo-Via | 66 | non | oui | 200 | 1 | 10 | 11530 | 2/7/2/1/2/1/1/4 |
| 31 | 22331 | Sainte-Tréphine | 22 | non | oui | 200 | 1 | 9 | 2453 | 1/11/2/1/2/1/2/5 |
| 32 | 80477 | Ligescourt | 80 | non | oui | 200 | 1 | 10 | 4215 | 1/8/2/1/2/1/2/5 |
| 33 | 63200 | Lussat | 63 | non | oui | 200 | 1 | 9 | 2865 | 2/12/2/1/2/1/2/5 |
| 34 | 86026 | Beuxes | 86 | non | oui | 200 | 1 | 10 | 7877 | 1/6/2/1/2/1/2/5 |
| 35 | 62766 | Saint-Omer-Capelle | 62 | non | oui | 200 | 1 | 9 | 2289 | 2/10/2/1/2/1/2/5 |
| 36 | 03073 | Chemilly | 03 | non | oui | 200 | 1 | 9 | 2439 | 1/11/2/1/2/1/2/5 |
| 37 | 31552 | Terrebasse | 31 | non | oui | 200 | 1 | 9 | 2953 | 2/6/2/1/2/1/2/5 |
| 38 | 40024 | Banos | 40 | non | oui | 200 | 1 | 9 | 2832 | 2/8/2/1/2/1/2/5 |
| 39 | 60223 | Estrées-Saint-Denis | 60 | non | oui | 200 | 1 | 9 | 2025 | 2/8/2/1/2/1/2/5 |
| 40 | 74303 | Villaz | 74 | non | oui | 200 | 1 | 10 | 3935 | 2/13/2/1/2/1/2/5 |
| 41 | 07173 | Péreyres | 07 | non | oui | 200 | 1 | 9 | 4127 | 2/11/2/1/2/1/2/5 |
| 42 | 43018 | Bains | 43 | non | oui | 200 | 1 | 10 | 5202 | 2/12/2/1/2/1/3/5 |
| 43 | 70143 | Chauvirey-le-Châtel | 70 | non | oui | 200 | 1 | 10 | 4627 | 1/4/2/1/2/1/2/4 |
| 44 | 85229 | Saint-Hilaire-de-Voust | 85 | non | oui | 200 | 1 | 10 | 4436 | 2/6/2/1/2/1/3/4 |
| 45 | 52443 | Sailly | 52 | non | oui | 200 | 1 | 10 | 4652 | 2/8/2/1/2/1/2/5 |
| 46 | 53237 | Saint-Mars-sur-Colmont | 53 | non | oui | 200 | 1 | 10 | 4248 | 2/8/2/1/2/1/3/5 |
| 47 | 80740 | Sourdon | 80 | non | oui | 200 | 1 | 10 | 4590 | 2/10/2/1/2/1/2/5 |
| 48 | 71020 | Barnay | 71 | non | oui | 200 | 1 | 9 | 2219 | 1/7/2/1/2/1/2/5 |
| 49 | 32079 | Castelnau d'Auzan Labarrère | 32 | non | oui | 200 | 2 | 10 | 21169 | 2/5/2/1/2/1/3/5 |
| 50 | 2B078 | Castellare-di-Mercurio | 2B | non | oui | 200 | 1 | 9 | 2437 | 1/9/2/1/1/1/2/5 |
| 51 | 27674 | Vaux-sur-Eure | 27 | non | oui | 200 | 1 | 9 | 3532 | 1/8/2/1/2/1/2/5 |
| 52 | 41174 | Périgny | 41 | non | oui | 200 | 2 | 10 | 21107 | 1/8/2/1/2/1/3/5 |
| 53 | 39028 | Aumont | 39 | non | oui | 200 | 1 | 10 | 7716 | 1/6/2/1/2/1/2/5 |
| 54 | 40063 | Candresse | 40 | non | oui | 200 | 1 | 10 | 6166 | 2/10/2/1/2/1/2/5 |
| 55 | 31339 | Mérenvielle | 31 | non | oui | 200 | 1 | 10 | 6169 | 2/12/2/1/2/1/3/4 |
| 56 | 80462 | Lamotte-Buleux | 80 | non | oui | 200 | 1 | 10 | 7788 | 1/8/2/1/2/1/2/5 |
| 57 | 32212 | Ligardes | 32 | non | oui | 200 | 1 | 9 | 4567 | 2/5/2/1/2/1/2/5 |
| 58 | 52380 | Peigney | 52 | non | oui | 200 | 1 | 9 | 5135 | 2/10/2/1/2/1/2/5 |
| 59 | 37023 | Beaumont-Village | 37 | non | oui | 200 | 1 | 9 | 4413 | 1/6/2/1/2/1/2/5 |
| 60 | 07140 | Lemps | 07 | non | oui | 200 | 1 | 10 | 7453 | 1/12/2/1/2/1/3/5 |
| 61 | 73047 | Bonneval-sur-Arc | 73 | non | oui | 200 | 1 | 9 | 5475 | 2/12/2/1/2/1/1/5 |
| 62 | 54115 | Champigneulles | 54 | non | oui | 200 | 2 | 9 | 16276 | 2/15/2/1/2/5/2/5 |
| 63 | 15101 | Laveissière | 15 | non | oui | 200 | 2 | 10 | 17377 | 2/10/2/1/2/1/2/5 |
| 64 | 23096 | Guéret | 23 | non | oui | 200 | 1 | 10 | 14535 | 2/9/2/1/2/5/3/5 |
| 65 | 77259 | Longperrier | 77 | non | oui | 200 | 1 | 10 | 13432 | 1/13/2/1/1/1/2/4 |
| 66 | 50417 | Quettehou | 50 | non | oui | 200 | 1 | 10 | 10228 | 2/8/2/1/2/1/2/5 |
| 67 | 58115 | Fleury-sur-Loire | 58 | non | oui | 200 | 1 | 10 | 8876 | 1/6/2/1/2/1/3/4 |
| 68 | 64245 | Goès | 64 | non | oui | 200 | 1 | 10 | 7237 | 2/10/2/1/2/1/3/5 |
| 69 | 59627 | Villers-Sire-Nicole | 59 | non | oui | 200 | 1 | 10 | 6591 | 2/10/2/1/2/1/2/5 |
| 70 | 80662 | Ramburelles | 80 | non | oui | 200 | 1 | 9 | 2852 | 1/8/2/1/2/1/2/5 |
| 71 | 66198 | Sournia | 66 | non | oui | 200 | 1 | 9 | 2764 | 2/6/2/1/2/1/2/5 |
| 72 | 76393 | Longmesnil | 76 | non | oui | 200 | 1 | 9 | 2857 | 1/9/2/1/2/1/2/5 |
| 73 | 60392 | Mélicocq | 60 | non | oui | 200 | 1 | 10 | 4814 | 2/11/2/1/2/1/2/5 |
| 74 | 71458 | Saint-Martin-la-Patrouille | 71 | non | oui | 200 | 1 | 10 | 5237 | 1/9/2/1/2/1/2/5 |
| 75 | 59049 | Bantouzelle | 59 | non | oui | 200 | 1 | 9 | 3219 | 1/9/2/1/2/1/1/5 |
| 76 | 53013 | Averton | 53 | non | oui | 200 | 1 | 10 | 4431 | 2/7/2/1/2/1/3/5 |
| 77 | 04203 | Selonnet | 04 | non | oui | 200 | 1 | 9 | 2491 | 2/9/2/1/2/1/2/5 |
| 78 | 25616 | Villars-Saint-Georges | 25 | non | oui | 200 | 1 | 10 | 5224 | 1/8/2/1/2/1/3/5 |
| 79 | 64511 | Sauvagnon | 64 | non | oui | 200 | 1 | 10 | 5022 | 2/10/2/1/2/1/3/5 |
| 80 | 25402 | Montjoie-le-Château | 25 | non | oui | 200 | 1 | 9 | 2646 | 1/10/2/1/2/1/2/5 |
| 81 | 70259 | Froideterre | 70 | non | oui | 200 | 1 | 10 | 4821 | 2/12/2/1/2/1/3/5 |
| 82 | 38481 | Sérézin-de-la-Tour | 38 | non | oui | 200 | 1 | 9 | 3207 | 2/12/2/1/2/1/2/5 |
| 83 | 57457 | Menskirch | 57 | non | oui | 200 | 1 | 9 | 3019 | 2/11/2/1/2/1/2/5 |
| 84 | 33258 | Lugasson | 33 | non | oui | 200 | 1 | 10 | 5182 | 1/8/2/1/2/1/2/5 |
| 85 | 40114 | Gourbera | 40 | non | oui | 200 | 1 | 10 | 3647 | 2/8/2/1/2/1/2/5 |
| 86 | 97128 | Sainte-Anne | 971 | oui | oui | 200 | 1 | 9 | 2354 | 2/7/2/1/1/0/1/5 |
| 87 | 98411 | Îles Saint-Paul et Nouvelle-Amsterdam | 984 | oui | oui | 200 | 1 | 8 | 1789 | 1/4/1/1/0/0/1/3 |
| 88 | 97617 | Tsingoni | 976 | oui | oui | 200 | 1 | 10 | 5016 | 2/7/2/1/1/1/1/5 |
| 89 | 97126 | Saint-Louis | 971 | oui | oui | 200 | 1 | 9 | 2806 | 2/8/2/1/1/0/1/5 |
| 90 | 97233 | Le Morne-Vert | 972 | oui | oui | 200 | 1 | 10 | 4249 | 2/7/2/1/1/1/1/5 |
| 91 | 98739 | Raivavae | 987 | oui | oui | 200 | 1 | 8 | 1745 | 1/4/1/1/3/0/1/3 |
| 92 | 98728 | Maupiti | 987 | oui | oui | 200 | 1 | 8 | 1899 | 1/4/1/1/3/0/1/3 |
| 93 | 98731 | Nuku-Hiva | 987 | oui | oui | 200 | 1 | 8 | 1487 | 1/4/1/1/3/0/1/3 |
| 94 | 98738 | Punaauia | 987 | oui | oui | 200 | 1 | 8 | 1588 | 1/6/1/1/3/1/1/3 |
| 95 | 98819 | Ouégoa | 988 | oui | oui | 200 | 1 | 8 | 2579 | 1/4/1/1/3/0/1/3 |
| 96 | 98820 | Ouvéa | 988 | oui | oui | 200 | 1 | 8 | 1496 | 1/4/1/1/3/0/1/3 |
| 97 | 98727 | Manihi | 987 | oui | oui | 200 | 1 | 8 | 1493 | 1/4/1/1/3/0/1/3 |
| 98 | 97402 | Bras-Panon | 974 | oui | oui | 200 | 1 | 9 | 2661 | 2/6/2/1/1/4/1/5 |
| 99 | 98809 | L'Île-des-Pins | 988 | oui | oui | 200 | 1 | 8 | 1588 | 1/4/1/1/3/0/1/3 |
| 100 | 98828 | Sarraméa | 988 | oui | oui | 200 | 1 | 8 | 1507 | 1/4/1/1/3/0/1/3 |
| 101 | 98413 | Archipel des Crozet | 984 | oui | oui | 200 | 1 | 8 | 1549 | 1/4/1/1/0/0/1/3 |
| 102 | 97417 | Saint-Philippe | 974 | oui | oui | 200 | 1 | 10 | 3914 | 1/6/2/1/1/4/1/5 |
| 103 | 97301 | Régina | 973 | oui | oui | 200 | 1 | 9 | 2351 | 1/4/2/1/1/0/1/5 |
| 104 | 98729 | Moorea-Maiao | 987 | oui | oui | 200 | 1 | 8 | 1548 | 1/5/1/1/3/1/1/3 |
| 105 | 97353 | Maripasoula | 973 | oui | oui | 200 | 1 | 8 | 2806 | 2/4/2/1/1/0/1/5 |
| 106 | 98714 | Bora-Bora | 987 | oui | oui | 200 | 1 | 8 | 1672 | 1/4/1/1/3/0/1/3 |
| 107 | 97801 | Saint-Martin | 978 | oui | oui | 200 | 1 | 8 | 1500 | 1/6/1/1/0/1/1/3 |
| 108 | 97228 | Sainte-Marie | 972 | oui | oui | 200 | 1 | 10 | 4009 | 2/11/2/1/1/5/1/5 |
| 109 | 98758 | Uturoa | 987 | oui | oui | 200 | 1 | 8 | 1597 | 1/4/1/1/3/0/1/3 |
| 110 | 97132 | Trois-Rivières | 971 | oui | oui | 200 | 1 | 10 | 4565 | 2/8/2/1/1/0/1/5 |
| 111 | 97615 | Pamandzi | 976 | oui | oui | 200 | 1 | 9 | 2823 | 2/6/2/1/1/1/1/5 |
| 112 | 97406 | La Plaine-des-Palmistes | 974 | oui | oui | 200 | 1 | 9 | 2630 | 2/6/2/1/1/1/1/5 |
| 113 | 97701 | Saint-Barthélemy | 977 | oui | oui | 200 | 1 | 8 | 1561 | 1/4/1/1/0/0/1/3 |
| 114 | 97309 | Remire-Montjoly | 973 | oui | oui | 200 | 1 | 8 | 2181 | 2/7/2/1/1/1/1/5 |
| 115 | 97403 | Entre-Deux | 974 | oui | oui | 200 | 1 | 9 | 2117 | 2/8/2/1/1/4/1/5 |
| 116 | 97416 | Saint-Pierre | 974 | oui | oui | 200 | 1 | 9 | 2842 | 2/8/2/1/1/5/1/5 |
| 117 | 97307 | Matoury | 973 | oui | oui | 200 | 1 | 9 | 2220 | 2/6/2/1/1/1/1/5 |
| 118 | 98810 | Kaala-Gomen | 988 | oui | oui | 200 | 1 | 8 | 1625 | 1/4/1/1/3/0/1/3 |
| 119 | 97356 | Camopi | 973 | oui | oui | 200 | 1 | 8 | 1879 | 1/4/2/1/1/0/1/5 |
| 120 | 97361 | Awala-Yalimapo | 973 | oui | oui | 200 | 1 | 8 | 1989 | 1/4/2/1/1/0/1/5 |
| 121 | 98826 | Poum | 988 | oui | oui | 200 | 1 | 8 | 1786 | 1/4/1/1/3/0/1/3 |
| 122 | 97131 | Terre-de-Haut | 971 | oui | oui | 200 | 1 | 10 | 3379 | 1/7/2/1/1/0/1/5 |
| 123 | 98732 | Nukutavake | 987 | oui | oui | 200 | 1 | 8 | 1691 | 1/4/1/1/3/0/1/3 |
| 124 | 97413 | Saint-Leu | 974 | oui | oui | 200 | 1 | 9 | 2424 | 1/6/2/1/1/5/1/5 |
| 125 | 98721 | Hikueru | 987 | oui | oui | 200 | 1 | 8 | 1504 | 1/4/1/1/3/0/1/3 |
| 126 | 97105 | Basse-Terre | 971 | oui | oui | 200 | 1 | 9 | 2336 | 2/9/2/1/1/1/1/5 |
| 127 | 97229 | Schœlcher | 972 | oui | oui | 200 | 1 | 10 | 4192 | 2/9/2/1/1/4/1/5 |
| 128 | 97602 | Bandraboua | 976 | oui | oui | 200 | 1 | 10 | 6120 | 2/6/2/1/1/1/1/5 |
| 129 | 97213 | Le Lamentin | 972 | oui | oui | 200 | 1 | 10 | 5522 | 2/9/2/1/1/5/1/5 |
| 130 | 97203 | Basse-Pointe | 972 | oui | oui | 200 | 1 | 10 | 8265 | 2/8/2/1/1/1/1/5 |
