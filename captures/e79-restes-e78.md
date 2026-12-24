# Étape 79 — fermeture des restes de l’étape 78 (relevé du 2026-12-24)

## Saisonnalité — 4 communes sans série mensuelle (source réelle ajoutée)

| Commune | Code | Dept | Avant étape 79 | Fermeture étape 79 |
|---|---:|---|---|---|
| Îles Saint-Paul et Nouvelle-Amsterdam | 98411 | 984 | Aucune série mensuelle ni normale climatique mensuelle | NASA POWER — climatologie mensuelle T2M au point (12 mois + annuelle), source et URL écrites dans le fait |
| Archipel des Crozet | 98413 | 984 | idem | idem NASA POWER au point |
| Saint-Martin | 97801 | 978 | idem | idem NASA POWER au point ; vérifié en prod le 2026-12-24 : `saisonnalite` = partiel, fait « Normales mensuelles 1991-2020 — point 18.07, -63.05 », budget 9/10 |
| Saint-Barthélemy | 97701 | 977 | idem | idem NASA POWER au point |

Mécanisme : dans `scripts/atlas-contexte-decisif.mjs`, quand la maille départementale Open-Meteo est absente et que le lieu a des coordonnées, une requête réelle `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M&...` est lue (1 sous-requête) ; en cas d’échec, la raison est écrite. Vérification test 130 (graine 20261226) : **saisonnalite 272 faits, 130/130 communes avec valeur, 30/30 DROM-COM** ; aucune commune sans saisonnalité.

## Inégalités — 25 communes DROM-COM sans revenu (raison datée)

FiLoSoFi n’est pas diffusé par l’INSEE pour ces territoires (hors Martinique et La Réunion) ; aucune valeur n’est inventée. Chaque manque porte désormais la mention **« constat daté du 2026-12-24 »** et la liste des sources essayées : FiLoSoFi IRIS, base communale, base départementale Q221, recensement INSEE sans revenu, data.gouv.fr sans jeu de revenu couvrant le territoire.

Liste des 25 communes du relevé e78 (graine 20261225) :

- Guadeloupe (971) : Sainte-Anne (97128), Saint-Louis (97126), Trois-Rivières (97132), Terre-de-Haut (97131)
- Guyane (973) : Régina (97301), Maripasoula (97353), Camopi (97356), Awala-Yalimapo (97361)
- Saint-Barthélemy (977) : Saint-Barthélemy (97701)
- TAAF (984) : Îles Saint-Paul et Nouvelle-Amsterdam (98411), Archipel des Crozet (98413)
- Polynésie française (987) : Raivavae (98739), Maupiti (98728), Nuku-Hiva (98731), Manihi (98727), Bora-Bora (98714), Uturoa (98758), Nukutavake (98732), Hikueru (98721)
- Nouvelle-Calédonie (988) : Ouégoa (98819), Ouvéa (98820), L’Île-des-Pins (98809), Sarraméa (98828), Kaala-Gomen (98810), Poum (98826)

Le test 130 de l’étape 79 (graine neuve 20261226) retrouve le même ordre de grandeur : `inegalites` 142 faits, 104/130 communes avec valeur, 26 sans valeur toutes en DROM-COM, chacune avec la raison datée ci-dessus (`captures/e79-100-communes.md`).

## Preuves

- Code : `scripts/atlas-contexte-decisif.mjs` (repli NASA POWER, raison datée IRIS).
- Test : `tests/atlas-etape79-constructibilite.test.mjs` vérifie la présence des deux chemins (`NASA POWER`, `constat daté du`).
- Relevés : `captures/e79-100-communes.json`, `captures/e79-100-communes.md`.
- Appel prod Saint-Martin du 2026-12-24 : `saisonnalite` partiel avec fait NASA POWER, 9/10 sous-requêtes.
