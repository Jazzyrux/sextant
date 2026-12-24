# Étape 80 — test prod 129 communes (100 tirées + 29 DROM-COM)

- **Date** : 2026-12-24T16:56:17.083Z — **base** : https://sextant-application-wgbp6l.freebuff.site — **graine** : 20261227
- **Tirage** : geo.api.gouv.fr (34969 communes) ; 97 métropole + 3 Outre-mer sur 100 tirées (graine 20261227, mulberry32, Fisher-Yates) + 29 DROM-COM supplémentaires
- **Échecs de requête** : 35
- **Budget** : moyenne 1.64 / 10, max 5 / 10, dépassements 0
- **nbval par dimension** : commune 94/129 · parcellaire 82/129 · zonage 94/129 · ppr 94/129 · monuments 83/129 · sites 66/129 · verdicts 82/129 · budget 94/129
- **nbval moyen** : 5.34 / 8 — distribution : 0→35 4→11 5→1 7→16 8→66
- **PPR WFS lu** : 94/129 · **communes avec contrainte parcellaire** : 54/129 · **DROM-COM** : 32

| # | code | commune | dept | DROM-COM | nbval | PPR | sites | monuments | verdicts | contraintes | budget | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 97362 | Papaichton | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5327 |
| 2 | 68127 | Heidwiller | 68 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (239) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 4 | 1/10 | 5305 |
| 3 | 72319 | Sainte-Sabine-sur-Longève | 72 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (125) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5469 |
| 4 | 59617 | Vieux-Mesnil | 59 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (333) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5791 |
| 5 | 51610 | Verrières | 51 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5021 |
| 6 | 26130 | Eyroles | 26 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (154) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5721 |
| 7 | 89283 | Ouanne | 89 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5267 |
| 8 | 26313 | Saint-Marcel-lès-Valence | 26 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (154) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5261 |
| 9 | 24472 | Saint-Nexans | 24 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (199) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5831 |
| 10 | 51344 | Mardeuil | 51 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (399) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 2/10 | 6084 |
| 11 | 21324 | Jeux-lès-Bard | 21 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (121) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 5153 |
| 12 | 29054 | La Feuillée | 29 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4736 |
| 13 | 25157 | La Cluse-et-Mijoux | 25 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (207) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 6 | 2/10 | 6459 |
| 14 | 55010 | Ancerville | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 2/10 | 5822 |
| 15 | 98827 | Poya | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6305 |
| 16 | 55419 | Récicourt | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 4937 |
| 17 | 46205 | Montgesty | 46 | non | 0/8 | non | non | non | — | 0 | ?/10 | 6115 |
| 18 | 80786 | Velennes | 80 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (226) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5542 |
| 19 | 01219 | Lompnas | 01 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4774 |
| 20 | 10220 | Maizières-la-Grande-Paroisse | 10 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4436 |
| 21 | 70182 | Courmont | 70 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5571 |
| 22 | 24408 | Saint-Front-d'Alemps | 24 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (199) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 5370 |
| 23 | 68068 | Dannemarie | 68 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4172 |
| 24 | 56066 | Gourin | 56 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5207 |
| 25 | 19130 | Maussac | 19 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (61) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5187 |
| 26 | 52337 | Montreuil-sur-Thonnance | 52 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (34) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5291 |
| 27 | 25098 | Buffard | 25 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (207) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 2/10 | 5786 |
| 28 | 70132 | Chargey-lès-Gray | 70 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4666 |
| 29 | 51544 | Sommepy-Tahure | 51 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (399) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 1/10 | 5763 |
| 30 | 65040 | Aspin-en-Lavedan | 65 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (423) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 5366 |
| 31 | 11092 | Citou | 11 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (725) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 7 | 1/10 | 6043 |
| 32 | 05154 | Saint-Pierre-d'Argençon | 05 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4812 |
| 33 | 91463 | Oncy-sur-École | 91 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (132) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5359 |
| 34 | 29124 | Lesneven | 29 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (103) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 6477 |
| 35 | 87149 | Saint-Hilaire-la-Treille | 87 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5110 |
| 36 | 14698 | Touffréville | 14 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5065 |
| 37 | 77117 | Citry | 77 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (206) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 1/10 | 5194 |
| 38 | 11307 | Raissac-d'Aude | 11 | non | 0/8 | non | non | non | — | 0 | ?/10 | 3940 |
| 39 | 76258 | Terres-de-Caux | 76 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4402 |
| 40 | 77048 | Bourron-Marlotte | 77 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (206) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 11 | 2/10 | 6514 |
| 41 | 51083 | Braux-Saint-Remy | 51 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4860 |
| 42 | 31091 | Bruguières | 31 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (712) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 5557 |
| 43 | 24426 | Saint-Jean-d'Estissac | 24 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (199) | ok | ok | bloquee,constructible,constructible,constructible,bloquee,constructible,constructible,constructible | 1 | 1/10 | 5957 |
| 44 | 42083 | Dargoire | 42 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (182) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 4847 |
| 45 | 12116 | Huparlac | 12 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (173) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5345 |
| 46 | 14466 | Norolles | 14 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4923 |
| 47 | 61498 | Vaunoise | 61 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4821 |
| 48 | 76300 | Gerville | 76 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (466) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5241 |
| 49 | 62317 | Étaing | 62 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (358) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5139 |
| 50 | 33244 | Lignan-de-Bazas | 33 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5608 |
| 51 | 62162 | Bourecq | 62 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (358) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 5 | 1/10 | 4951 |
| 52 | 21148 | Charrey-sur-Saône | 21 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (121) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 1/10 | 4983 |
| 53 | 76523 | Rétonval | 76 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (466) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 5469 |
| 54 | 01043 | Beynost | 01 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (191) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 2 | 2/10 | 6607 |
| 55 | 66132 | Palau-de-Cerdagne | 66 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (606) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5341 |
| 56 | 61317 | Orgères | 61 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (106) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5213 |
| 57 | 17038 | Bedenac | 17 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (266) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 2/10 | 6330 |
| 58 | 61330 | Planches | 61 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4893 |
| 59 | 70120 | Champagney | 70 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4306 |
| 60 | 16007 | Alloue | 16 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (115) | ok | ok | bloquee,bloquee,constructible,constructible,constructible,constructible,constructible,bloquee | 2 | 3/10 | 6781 |
| 61 | 82034 | Castéra-Bouzet | 82 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (429) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 5682 |
| 62 | 63339 | Saint-Étienne-des-Champs | 63 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4854 |
| 63 | 81046 | Cadalen | 81 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4145 |
| 64 | 92009 | Bois-Colombes | 92 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (61) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 5761 |
| 65 | 36036 | Chalais | 36 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (155) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 4 | 1/10 | 5573 |
| 66 | 02561 | Nouvion-le-Vineux | 02 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (560) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 5730 |
| 67 | 14410 | Méry-Bissières-en-Auge | 14 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5061 |
| 68 | 02418 | Lerzy | 02 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (560) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 4 | 1/10 | 6117 |
| 69 | 52390 | Pisseloup | 52 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5142 |
| 70 | 62079 | Bancourt | 62 | non | 0/8 | non | non | non | — | 0 | ?/10 | 3884 |
| 71 | 37064 | Chaumussay | 37 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (125) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5473 |
| 72 | 63365 | Saint-Jean-des-Ollières | 63 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (129) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,bloquee,constructible | 2 | 2/10 | 6334 |
| 73 | 44131 | Pornic | 44 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (122) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 10 | 5/10 | 10778 |
| 74 | 33112 | Caumont | 33 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (334) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5635 |
| 75 | 70414 | Plancher-les-Mines | 70 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 5717 |
| 76 | 46084 | Creysse | 46 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV (131) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 1/10 | 5646 |
| 77 | 21450 | Nantoux | 21 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (121) | ok | ok | constructible,bloquee,constructible,constructible,constructible,constructible,bloquee,bloquee | 3 | 1/10 | 5335 |
| 78 | 70302 | Lieucourt | 70 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:OUV_ZONSSINOND_FXX (180) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5802 |
| 79 | 76316 | Grainville-sur-Ry | 76 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (466) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 4744 |
| 80 | 2B179 | Novale | 2B | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (92) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 2/10 | 4877 |
| 81 | 11163 | Gincla | 11 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (725) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5752 |
| 82 | 56247 | Sulniac | 56 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4802 |
| 83 | 36233 | La Vernelle | 36 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (155) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 2/10 | 6433 |
| 84 | 97617 | Tsingoni | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 2 | 2/10 | 7226 |
| 85 | 55541 | Vavincourt | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5172 |
| 86 | 10107 | Coursan-en-Othe | 10 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (137) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 2/10 | 5144 |
| 87 | 28122 | Dammarie | 28 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:OUV_ZONSSINOND_FXX (83) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 1 | 1/10 | 5082 |
| 88 | 35127 | Guignen | 35 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4914 |
| 89 | 32424 | Ségos | 32 | non | 0/8 | non | non | non | — | 0 | ?/10 | 3955 |
| 90 | 62596 | Mouriez | 62 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (358) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 1 | 2/10 | 6115 |
| 91 | 62215 | Carvin | 62 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (358) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 5 | 3/10 | 7605 |
| 92 | 51069 | Bligny | 51 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4851 |
| 93 | 24106 | La Chapelle-Aubareil | 24 | non | 0/8 | non | non | non | — | 0 | ?/10 | 5148 |
| 94 | 21339 | Lantenay | 21 | non | 0/8 | non | non | non | — | 0 | ?/10 | 4011 |
| 95 | 33358 | Romagne | 33 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (334) | ok | ok | constructible,constructible,constructible,bloquee,constructible,constructible,bloquee,constructible | 3 | 1/10 | 5330 |
| 96 | 09211 | Montségur | 09 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_FEU_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (258) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,bloquee,bloquee | 7 | 2/10 | 7131 |
| 97 | 38081 | Charantonnay | 38 | non | 8/8 | ms:PPRN_COMMUNE_AVALANCHE_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV, ms:OUV_ZONSSINOND_FXX (673) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5611 |
| 98 | 60373 | Machemont | 60 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (191) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 2 | 1/10 | 5521 |
| 99 | 55106 | Chattancourt | 55 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV, ms:PPRM_COMMUNE_RISQMIN_APPROUV (267) | ok | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 3 | 2/10 | 5478 |
| 100 | 60163 | Cormeilles | 60 | non | 8/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (191) | ok | ok | constructible,constructible,constructible,constructible,constructible,constructible,constructible,constructible | 0 | 1/10 | 5412 |
| 101 | 97314 | Ouanary | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5503 |
| 102 | 98733 | Paea | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 5596 |
| 103 | 97357 | Grand-Santi | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5239 |
| 104 | 97501 | Miquelon-Langlade | 975 | oui | 5/8 | lu (0) | non | ok | — | 0 | 3/10 | 5682 |
| 105 | 97227 | Sainte-Luce | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 4881 |
| 106 | 97420 | Sainte-Suzanne | 974 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (94) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 21 | 3/10 | 7797 |
| 107 | 97129 | Sainte-Rose | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 11 | 3/10 | 7986 |
| 108 | 98829 | Thio | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6303 |
| 109 | 98809 | L'Île-des-Pins | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6350 |
| 110 | 97126 | Saint-Louis | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 4 | 1/10 | 6058 |
| 111 | 97605 | Chiconi | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5294 |
| 112 | 97119 | Petit-Canal | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 13 | 2/10 | 7569 |
| 113 | 97230 | La Trinité | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 4859 |
| 114 | 98742 | Reao | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6232 |
| 115 | 97105 | Basse-Terre | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 19 | 1/10 | 5540 |
| 116 | 98719 | Gambier | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 5786 |
| 117 | 97204 | Le Carbet | 972 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 4417 |
| 118 | 97353 | Maripasoula | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5395 |
| 119 | 98713 | Arutua | 987 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6273 |
| 120 | 98820 | Ouvéa | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 5701 |
| 121 | 97410 | Saint-Benoît | 974 | oui | 0/8 | non | non | non | — | 0 | ?/10 | 5258 |
| 122 | 98822 | Poindimié | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6185 |
| 123 | 97122 | Port-Louis | 971 | oui | 7/8 | ms:PPRN_COMMUNE_ATMOS_APPROUV, ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV, ms:PPRN_COMMUNE_VOLCAN_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (151) | non | ok | bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee,bloquee | 10 | 2/10 | 6899 |
| 124 | 98611 | Alo | 986 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6022 |
| 125 | 97312 | Sinnamary | 973 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_SUBMAR_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRT_COMMUNE_RISQIND_APPROUV (40) | non | ok | bloquee,bloquee,bloquee,bloquee,contraintes_non_publiees,bloquee,bloquee,bloquee | 2 | 1/10 | 5667 |
| 126 | 98817 | Le Mont-Dore | 988 | oui | 4/8 | lu (0) | non | non | — | 0 | 3/10 | 6026 |
| 127 | 97604 | Bouéni | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 5790 |
| 128 | 97614 | Ouangani | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 0 | 1/10 | 4852 |
| 129 | 97611 | Mamoudzou | 976 | oui | 7/8 | ms:PPRN_COMMUNE_RISQINOND_APPROUV, ms:PPRN_COMMUNE_MVT_APPROUV, ms:PPRN_COMMUNE_SEISME_APPROUV (21) | non | ok | contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees,contraintes_non_publiees | 3 | 3/10 | 7172 |

## Échecs
- 51610 Verrières (51) : HTTP 502 — HTTP 502 — Site unavailable
- 89283 Ouanne (89) : HTTP 502 — HTTP 502 — Site unavailable
- 29054 La Feuillée (29) : HTTP 502 — HTTP 502 — Site unavailable
- 46205 Montgesty (46) : HTTP 502 — HTTP 502 — Site unavailable
- 01219 Lompnas (01) : HTTP 502 — HTTP 502 — Site unavailable
- 10220 Maizières-la-Grande-Paroisse (10) : HTTP 502 — HTTP 502 — Site unavailable
- 68068 Dannemarie (68) : HTTP 502 — HTTP 502 — Site unavailable
- 56066 Gourin (56) : HTTP 502 — HTTP 502 — Site unavailable
- 70132 Chargey-lès-Gray (70) : HTTP 502 — HTTP 502 — Site unavailable
- 05154 Saint-Pierre-d'Argençon (05) : HTTP 502 — HTTP 502 — Site unavailable
- 87149 Saint-Hilaire-la-Treille (87) : HTTP 502 — HTTP 502 — Site unavailable
- 14698 Touffréville (14) : HTTP 502 — HTTP 502 — Site unavailable
- 11307 Raissac-d'Aude (11) : HTTP 502 — HTTP 502 — Site unavailable
- 76258 Terres-de-Caux (76) : HTTP 502 — HTTP 502 — Site unavailable
- 51083 Braux-Saint-Remy (51) : HTTP 502 — HTTP 502 — Site unavailable
- 14466 Norolles (14) : HTTP 502 — HTTP 502 — Site unavailable
- 61498 Vaunoise (61) : HTTP 502 — HTTP 502 — Site unavailable
- 33244 Lignan-de-Bazas (33) : HTTP 502 — HTTP 502 — Site unavailable
- 61330 Planches (61) : HTTP 502 — HTTP 502 — Site unavailable
- 70120 Champagney (70) : HTTP 502 — HTTP 502 — Site unavailable
- 63339 Saint-Étienne-des-Champs (63) : HTTP 502 — HTTP 502 — Site unavailable
- 81046 Cadalen (81) : HTTP 502 — HTTP 502 — Site unavailable
- 14410 Méry-Bissières-en-Auge (14) : HTTP 502 — HTTP 502 — Site unavailable
- 52390 Pisseloup (52) : HTTP 502 — HTTP 502 — Site unavailable
- 62079 Bancourt (62) : HTTP 502 — HTTP 502 — Site unavailable
- 56247 Sulniac (56) : HTTP 502 — HTTP 502 — Site unavailable
- 35127 Guignen (35) : HTTP 502 — HTTP 502 — Site unavailable
- 32424 Ségos (32) : HTTP 502 — HTTP 502 — Site unavailable
- 51069 Bligny (51) : HTTP 502 — HTTP 502 — Site unavailable
- 24106 La Chapelle-Aubareil (24) : HTTP 502 — HTTP 502 — Site unavailable
- 21339 Lantenay (21) : HTTP 502 — HTTP 502 — Site unavailable
- 97227 Sainte-Luce (972) : HTTP 502 — HTTP 502 — Site unavailable
- 97230 La Trinité (972) : HTTP 502 — HTTP 502 — Site unavailable
- 97204 Le Carbet (972) : HTTP 502 — HTTP 502 — Site unavailable
- 97410 Saint-Benoît (974) : HTTP 502 — HTTP 502 — Site unavailable
