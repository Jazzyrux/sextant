# Étape 77 — test 100 communes (métropole + Outre-mer)

- **Date** : 2026-12-24T09:42:54.960Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261224
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 85 métropole + 15 Outre-mer ; graine 20261224 (mulberry32, mélange Fisher-Yates)
- **Temps** : 182.9 s pour 100 appels (concurrence 2), 179150 ms cumulés de requêtes parallèles.
- **Réussite** : 100/100 invocations ok ; 0 échec(s) de requête.
- **Budget** : max 10/10 sous-requêtes par invocation ; plafond respecté : oui.

## nbval par dimension (nombre de faits/valeurs trouvés)

| Dimension | nbval total | nbval médian / commune | communes avec valeur | communes sans valeur |
|---|---:|---:|---:|---:|
| urbanisme | 160 | 2 | 100 | 0 |
| chantiers | 603 | 5 | 100 | 0 |
| meteo | 194 | 2 | 100 | 0 |
| politique | 100 | 1 | 100 | 0 |
| saisonnalite | 175 | 2 | 94 | 6 |
| inegalites | 23 | 0 | 7 | 93 |
| eau | 212 | 2 | 100 | 0 |
| projections | 488 | 5 | 100 | 0 |

## Échecs par source et code HTTP (comptes du Worker)

| Source | Code | Communes concernées | Exemples |
|---|---|---:|---|
| Vigilance Météo-France (API DonneesPubliquesVigilance) | TOKEN_ABSENT | 100 | Barville (27), Vescours (01), Saint-Genou (36) |
| Bison Futé / DIR — événements routiers DATEX II | HTTP_525 | 4 | Barville (27), Lespignan (34), Espéchède (64) |

## Détail par commune

| # | Code | Commune | Dept | OM | ok | HTTP | essais | sous-req | ms | nbval (urb/ch/met/pol/sai/ineg/eau/proj) |
|---:|---|---|---|---|---|---:|---:|---:|---:|---|
| 1 | 27042 | Barville | 27 | non | oui | 200 | 1 | 10 | 6529 | 2/7/2/1/2/0/3/5 |
| 2 | 01437 | Vescours | 01 | non | oui | 200 | 1 | 10 | 5051 | 1/5/2/1/2/0/2/5 |
| 3 | 36194 | Saint-Genou | 36 | non | oui | 200 | 1 | 9 | 2858 | 2/5/2/1/2/0/2/5 |
| 4 | 71380 | Saillenard | 71 | non | oui | 200 | 1 | 10 | 6950 | 1/5/2/1/2/0/2/5 |
| 5 | 34135 | Lespignan | 34 | non | oui | 200 | 1 | 10 | 6367 | 2/7/2/1/2/0/3/5 |
| 6 | 77382 | Quincy-Voisins | 77 | non | oui | 200 | 1 | 10 | 5058 | 2/11/2/1/1/0/3/5 |
| 7 | 64212 | Espéchède | 64 | non | oui | 200 | 1 | 9 | 2660 | 1/6/2/1/2/0/2/5 |
| 8 | 12216 | Saint-Côme-d'Olt | 12 | non | oui | 200 | 1 | 9 | 3392 | 2/7/2/1/2/0/2/5 |
| 9 | 31193 | Le Fousseret | 31 | non | oui | 200 | 1 | 9 | 2761 | 2/5/2/1/2/0/2/5 |
| 10 | 10346 | Saint-Léger-sous-Margerie | 10 | non | oui | 200 | 1 | 9 | 2182 | 1/4/2/1/2/0/2/5 |
| 11 | 61302 | Neauphe-sur-Dive | 61 | non | oui | 200 | 1 | 10 | 5986 | 2/5/2/1/2/0/3/5 |
| 12 | 54475 | Saint-Germain | 54 | non | oui | 200 | 1 | 9 | 2578 | 1/7/2/1/2/0/2/5 |
| 13 | 59416 | Morbecque | 59 | non | oui | 200 | 1 | 10 | 4062 | 2/8/2/1/2/0/2/5 |
| 14 | 88279 | Madecourt | 88 | non | oui | 200 | 1 | 10 | 3680 | 1/8/2/1/2/0/2/5 |
| 15 | 61277 | La Mesnière | 61 | non | oui | 200 | 1 | 10 | 4024 | 2/6/2/1/2/0/2/5 |
| 16 | 88467 | Thiéfosse | 88 | non | oui | 200 | 1 | 10 | 3721 | 1/4/2/1/2/0/3/5 |
| 17 | 28168 | Gallardon | 28 | non | oui | 200 | 1 | 10 | 4430 | 2/7/2/1/2/0/3/5 |
| 18 | 24336 | Prats-de-Carlux | 24 | non | oui | 200 | 1 | 10 | 5014 | 2/5/2/1/2/0/2/5 |
| 19 | 54273 | Jarny | 54 | non | oui | 200 | 1 | 10 | 4319 | 1/8/2/1/2/4/3/5 |
| 20 | 66003 | Amélie-les-Bains-Palalda | 66 | non | oui | 200 | 1 | 10 | 3335 | 2/5/2/1/2/0/2/5 |
| 21 | 16357 | Saint-Vallier | 16 | non | oui | 200 | 1 | 10 | 3175 | 2/5/2/1/2/0/2/5 |
| 22 | 71510 | Semur-en-Brionnais | 71 | non | oui | 200 | 1 | 10 | 3326 | 2/7/2/1/2/0/2/5 |
| 23 | 77440 | Sammeron | 77 | non | oui | 200 | 1 | 10 | 3461 | 2/9/2/1/1/0/3/5 |
| 24 | 21091 | Bouhey | 21 | non | oui | 200 | 1 | 10 | 2965 | 1/5/2/1/2/0/2/5 |
| 25 | 71253 | Lans | 71 | non | oui | 200 | 1 | 10 | 4473 | 2/7/2/1/2/0/3/5 |
| 26 | 53230 | Saint-Julien-du-Terroux | 53 | non | oui | 200 | 1 | 9 | 2724 | 2/5/2/1/2/0/2/5 |
| 27 | 72293 | Saint-Jean-du-Bois | 72 | non | oui | 200 | 1 | 10 | 2936 | 2/5/2/1/2/0/3/5 |
| 28 | 39408 | Patornay | 39 | non | oui | 200 | 1 | 10 | 3256 | 2/6/2/1/2/0/1/5 |
| 29 | 30262 | Saint-Hippolyte-de-Montaigu | 30 | non | oui | 200 | 1 | 9 | 1950 | 2/6/2/1/2/0/2/5 |
| 30 | 55195 | Fouchères-aux-Bois | 55 | non | oui | 200 | 1 | 10 | 4122 | 2/8/2/1/2/0/3/5 |
| 31 | 60023 | Armancourt | 60 | non | oui | 200 | 1 | 10 | 3470 | 2/8/2/1/2/0/2/5 |
| 32 | 32360 | Saint-Arailles | 32 | non | oui | 200 | 1 | 10 | 2991 | 1/4/2/1/2/0/2/5 |
| 33 | 21561 | Saint-Martin-du-Mont | 21 | non | oui | 200 | 1 | 10 | 4057 | 1/4/2/1/2/0/2/5 |
| 34 | 14437 | Mondeville | 14 | non | oui | 200 | 1 | 10 | 3946 | 2/7/2/1/2/4/3/5 |
| 35 | 25476 | Rahon | 25 | non | oui | 200 | 1 | 9 | 2323 | 1/5/2/1/2/0/2/5 |
| 36 | 14745 | Vierville-sur-Mer | 14 | non | oui | 200 | 1 | 9 | 2965 | 2/7/2/1/2/0/2/5 |
| 37 | 66184 | Saint-Martin-de-Fenouillet | 66 | non | oui | 200 | 1 | 10 | 3343 | 1/5/2/1/2/0/3/5 |
| 38 | 42059 | Chazelles-sur-Lyon | 42 | non | oui | 200 | 1 | 10 | 3544 | 2/6/2/1/2/0/3/5 |
| 39 | 89307 | Pontigny | 89 | non | oui | 200 | 1 | 9 | 2218 | 1/7/2/1/2/0/2/5 |
| 40 | 70439 | Raze | 70 | non | oui | 200 | 1 | 9 | 2060 | 2/5/2/1/2/0/2/5 |
| 41 | 56021 | Brandérion | 56 | non | oui | 200 | 1 | 9 | 2157 | 2/11/2/1/2/0/2/5 |
| 42 | 68304 | Sentheim | 68 | non | oui | 200 | 1 | 9 | 2011 | 2/11/2/1/2/0/2/5 |
| 43 | 04032 | Braux | 04 | non | oui | 200 | 1 | 9 | 2308 | 1/5/2/1/2/0/2/5 |
| 44 | 34182 | Nézignan-l'Évêque | 34 | non | oui | 200 | 1 | 10 | 3847 | 2/11/2/1/2/0/2/5 |
| 45 | 38527 | Vaujany | 38 | non | oui | 200 | 1 | 9 | 2917 | 2/6/2/1/2/0/2/5 |
| 46 | 18227 | Sainte-Montaine | 18 | non | oui | 200 | 1 | 10 | 3933 | 2/4/2/1/2/0/3/5 |
| 47 | 67246 | Kogenheim | 67 | non | oui | 200 | 1 | 10 | 3413 | 2/9/2/1/2/0/3/5 |
| 48 | 33342 | Puisseguin | 33 | non | oui | 200 | 1 | 9 | 3409 | 2/5/2/1/2/0/2/5 |
| 49 | 81062 | Fontrieu | 81 | non | oui | 200 | 1 | 10 | 3856 | 2/4/2/1/2/0/3/5 |
| 50 | 82010 | Bardigues | 82 | non | oui | 200 | 1 | 10 | 5011 | 2/6/2/1/2/0/2/5 |
| 51 | 26309 | Saint-Julien-en-Vercors | 26 | non | oui | 200 | 1 | 9 | 2808 | 1/7/2/1/2/0/2/5 |
| 52 | 60486 | Paillart | 60 | non | oui | 200 | 1 | 10 | 3118 | 1/7/2/1/2/0/2/5 |
| 53 | 42240 | Saint-Jean-Soleymieux | 42 | non | oui | 200 | 1 | 10 | 4943 | 2/5/2/1/2/0/3/5 |
| 54 | 64499 | Salies-de-Béarn | 64 | non | oui | 200 | 1 | 10 | 3777 | 2/5/2/1/2/0/2/5 |
| 55 | 52548 | Vraincourt | 52 | non | oui | 200 | 1 | 10 | 2928 | 1/5/2/1/2/0/3/5 |
| 56 | 24432 | Saint-Julien-de-Lampon | 24 | non | oui | 200 | 1 | 10 | 3428 | 2/5/2/1/2/0/2/5 |
| 57 | 70459 | Saint-Barthélemy | 70 | non | oui | 200 | 1 | 10 | 8127 | 1/5/2/1/2/0/3/5 |
| 58 | 52113 | Chassigny | 52 | non | oui | 200 | 1 | 9 | 2242 | 1/6/2/1/2/0/1/5 |
| 59 | 21633 | Thorey-sous-Charny | 21 | non | oui | 200 | 1 | 10 | 4340 | 1/4/2/1/2/0/3/5 |
| 60 | 95061 | Béthemont-la-Forêt | 95 | non | oui | 200 | 1 | 9 | 2328 | 2/9/2/1/1/0/2/5 |
| 61 | 83030 | Camps-la-Source | 83 | non | oui | 200 | 1 | 9 | 2390 | 2/7/2/1/2/0/2/5 |
| 62 | 01069 | Certines | 01 | non | oui | 200 | 1 | 10 | 3381 | 2/6/2/1/2/0/2/5 |
| 63 | 32198 | Lartigue | 32 | non | oui | 200 | 1 | 9 | 1970 | 1/5/2/1/2/0/2/5 |
| 64 | 55498 | Souilly | 55 | non | oui | 200 | 1 | 10 | 3984 | 1/5/2/1/2/0/2/5 |
| 65 | 14755 | Villerville | 14 | non | oui | 200 | 1 | 10 | 3769 | 2/9/2/1/2/0/2/5 |
| 66 | 42002 | Ailleux | 42 | non | oui | 200 | 1 | 10 | 2996 | 1/4/2/1/2/0/3/5 |
| 67 | 43102 | Grazac | 43 | non | oui | 200 | 1 | 9 | 2871 | 1/5/2/1/2/0/2/5 |
| 68 | 13017 | Boulbon | 13 | non | oui | 200 | 1 | 10 | 4940 | 1/6/2/1/2/0/2/5 |
| 69 | 46265 | Saint-Denis-lès-Martel | 46 | non | oui | 200 | 1 | 9 | 2341 | 2/8/2/1/2/0/2/5 |
| 70 | 28314 | Les Ressuintes | 28 | non | oui | 200 | 1 | 10 | 3274 | 2/5/2/1/2/0/3/5 |
| 71 | 02076 | Bertricourt | 02 | non | oui | 200 | 1 | 9 | 2741 | 2/8/2/1/2/0/2/5 |
| 72 | 89011 | Annéot | 89 | non | oui | 200 | 3 | 10 | 22830 | 2/5/2/1/2/0/3/5 |
| 73 | 84066 | Lioux | 84 | non | oui | 200 | 1 | 9 | 2466 | 1/4/2/1/2/0/2/5 |
| 74 | 70442 | Renaucourt | 70 | non | oui | 200 | 1 | 10 | 3265 | 1/4/2/1/2/0/2/5 |
| 75 | 85076 | Cugand-la-Bernardière | 85 | non | oui | 200 | 1 | 10 | 4568 | 2/10/2/1/2/0/3/5 |
| 76 | 50088 | Brouains | 50 | non | oui | 200 | 1 | 10 | 3253 | 1/6/2/1/2/0/2/5 |
| 77 | 74252 | Saint-Sigismond | 74 | non | oui | 200 | 1 | 10 | 3652 | 2/7/2/1/2/0/2/5 |
| 78 | 39140 | Chêne-Sec | 39 | non | oui | 200 | 1 | 10 | 4345 | 1/4/2/1/2/0/2/5 |
| 79 | 02307 | La Ferté-Milon | 02 | non | oui | 200 | 1 | 10 | 4201 | 2/5/2/1/2/0/2/5 |
| 80 | 78049 | Bazemont | 78 | non | oui | 200 | 1 | 10 | 3739 | 1/11/2/1/1/0/3/5 |
| 81 | 02043 | Bagneux | 02 | non | oui | 200 | 1 | 9 | 2241 | 1/8/2/1/2/0/2/5 |
| 82 | 80656 | Quevauvillers | 80 | non | oui | 200 | 1 | 10 | 4309 | 2/5/2/1/2/0/2/5 |
| 83 | 53005 | Andouillé | 53 | non | oui | 200 | 1 | 10 | 3765 | 2/8/2/1/2/0/3/5 |
| 84 | 60103 | Bresles | 60 | non | oui | 200 | 1 | 10 | 3046 | 2/7/2/1/2/0/3/5 |
| 85 | 46121 | Ginouillac | 46 | non | oui | 200 | 1 | 10 | 3728 | 2/5/2/1/2/0/3/5 |
| 86 | 97307 | Matoury | 973 | oui | oui | 200 | 1 | 9 | 2454 | 2/5/2/1/1/1/1/5 |
| 87 | 97357 | Grand-Santi | 973 | oui | oui | 200 | 1 | 8 | 2022 | 1/4/2/1/1/0/1/5 |
| 88 | 97128 | Sainte-Anne | 971 | oui | oui | 200 | 1 | 9 | 2498 | 2/4/2/1/1/0/1/5 |
| 89 | 97403 | Entre-Deux | 974 | oui | oui | 200 | 1 | 9 | 2593 | 2/6/2/1/1/4/1/5 |
| 90 | 97131 | Terre-de-Haut | 971 | oui | oui | 200 | 1 | 10 | 3165 | 1/4/2/1/1/0/1/5 |
| 91 | 98758 | Uturoa | 987 | oui | oui | 200 | 1 | 8 | 1557 | 1/4/1/1/0/0/1/3 |
| 92 | 97614 | Ouangani | 976 | oui | oui | 200 | 1 | 9 | 2730 | 2/6/2/1/1/1/1/5 |
| 93 | 98806 | Farino | 988 | oui | oui | 200 | 1 | 8 | 1493 | 1/4/1/1/0/0/1/3 |
| 94 | 98714 | Bora-Bora | 987 | oui | oui | 200 | 1 | 8 | 1446 | 1/4/1/1/0/0/1/3 |
| 95 | 98804 | Canala | 988 | oui | oui | 200 | 1 | 8 | 1660 | 1/4/1/1/0/0/1/3 |
| 96 | 98751 | Tatakoto | 987 | oui | oui | 200 | 1 | 8 | 1439 | 1/4/1/1/0/0/1/3 |
| 97 | 97205 | Case-Pilote | 972 | oui | oui | 200 | 1 | 9 | 2096 | 2/6/2/1/1/0/1/5 |
| 98 | 97419 | Sainte-Rose | 974 | oui | oui | 200 | 1 | 9 | 2453 | 2/4/2/1/1/4/1/5 |
| 99 | 98748 | Taiarapu-Ouest | 987 | oui | oui | 200 | 1 | 8 | 1570 | 1/4/1/1/0/0/1/3 |
| 100 | 97222 | Le Robert | 972 | oui | oui | 200 | 1 | 10 | 3450 | 2/7/2/1/1/5/1/5 |
