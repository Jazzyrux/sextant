# DVF — toute la France, tous les millésimes publiés

État au 13 décembre 2026, mesuré sur `main`. Chaque chiffre vient d'une lecture
faite ce jour-là par `scripts/france/dvf-lire.mjs`, assemblée par
`scripts/france/dvf-assembler.mjs`.

## Ce qui a été lu

| Millésime | Départements lus | Lignes lues | Ventes posées | Sans coordonnée | Mutations | Octets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2021 (S2) | 97 | 4 674 542 | 4 532 233 | 142 309 | — | 122 352 135 |
| 2022 | 97 | 4 676 187 | 4 558 151 | 118 036 | — | 122 813 469 |
| 2023 | 97 | 3 817 426 | 3 742 958 | 74 468 | — | 101 537 823 |
| 2024 | 97 | 3 499 931 | 3 456 462 | 43 469 | — | 92 691 445 |
| 2025 | 97 | 3 714 829 | 3 665 137 | 49 692 | — | 98 370 844 |
| 2026 (S1) | 1 fichier national | 1 697 942 | 1 633 498 | 64 444 | — | 51 711 646 |
| **Total** | **486 lectures** | **22 080 857** | **21 588 439** | **492 418** | **7 938 375** | **589 477 362** |

Aucune ligne n'est coupée, aucune page n'est laissée de côté : chaque fichier
départemental est lu jusqu'à sa dernière ligne. Une ligne sans coordonnée est
comptée (`sansCoordonnee`) et n'est jamais posée à (0, 0). Aucun département n'a
échoué sur cette passe : `failed` est vide dans `france/dvf/index.json`.

Les départements 57, 67 et 68 (livre foncier) et 976 ne sont pas publiés par la
DVF. C'est un manque de la source, daté, pas une coupe de la couche.

### Étape 30 — source officielle testée pour Moselle, Bas-Rhin, Strasbourg et Mayotte

La DVF est publiée par la DGFiP sur
`https://www.data.gouv.fr/fr/datasets/demandes-de-valeurs-foncieres/` (page
officielle, HTTP 200) dans
`https://files.data.gouv.fr/geo-dvf/latest/csv/<millésime>/departements/<département>.csv.gz`
et `<millésime>/communes/<département>/<commune>.csv` ; les millésimes sont
découverts dynamiquement (listing 2021 à 2025).

Mesures live du 17 décembre 2026 (HEAD sur les fichiers départementaux) :

| Département | 2021 | 2022 | 2023 | 2024 | 2025 | Source alternative officielle |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Moselle (57) | 404 | 404 | 404 | 404 | 404 | aucune trouvée |
| Bas-Rhin (67) | 404 | 404 | 404 | 404 | 404 | aucune trouvée |
| Haut-Rhin (68) | 404 | 404 | 404 | 404 | 404 | aucune trouvée |
| Mayotte (976) | 404 | 404 | 404 | 404 | 404 | aucune trouvée |
| Paris (75) — témoin | 200 | 200 | 200 | 200 | 200 | — |

La réponse HTTP est exactement `404` après redirection S3 (`geo-dvf.s3.sbg.io.cloud.ovh.net`)
avec le corps `<Error><Code>NoSuchKey</Code></Error>`. La page officielle et sa
FAQ expliquent l’exclusion structurelle : la DGFiP ne dispose pas des mutations
du Livre foncier d’Alsace-Moselle (57, 67, 68) ni du régime propre de Mayotte
(976). Les recherches sur l’API data.gouv.fr (Mayotte, Moselle, Strasbourg
immobilier), les portails `data.strasbourg.eu`, `opendata.moselle.fr`,
`opendata.mayotte.fr`, `moselle.fr/open-data` et CKAN Strasbourg n’ont retourné
aucun jeu officiel alternatif exploitable (0 résultat pertinent, portails
injoignables ou API sans objet).

Le code (`src/layers/franceIgn/zoneFlux.js`) laisse la raison inchangée
(`DVF non publié pour ce département` / `DVF non publié pour cette zone`) et
enrichit le blocage chiffré avec la source, l’URL testée exacte, le statut
`404`, la note officielle d’exclusion et le lien du jeu data.gouv.fr :
`sourceUrl`, `explication`, `request` (dernier fichier testé) et `response`
(`HTTP 404 (...)` + `Livre foncier ou régime local` + URL data.gouv.fr).

## Ce qui est posé sur la carte

`public/data/layers/fr-dvf-sales.json` (4 610 449 o) :

- `count` = 21 588 439 : le nombre de ventes géolocalisées lues, jamais le nombre
  de mailles ;
- `points` = 25 839 mailles de 0,05° (5,5 km), chacune avec son compte réel et son
  prix au m² ;
- `echelle` = le prix au m² brut, son minimum, son maximum, et les percentiles 5
  et 95 (657 €/m² et 6 251 €/m²) qui rendent la palette lisible — une vente de
  1 m² à 2 M€/m² existe, elle n'écrase pas l'échelle.

Le prix au m² d'une maille est la somme des valeurs foncières divisée par la
somme des surfaces bâties renseignées, sur les ventes réelles de cette maille.
Une maille sans surface ne publie pas de prix : 25 175 mailles en publient un,
664 n'en publient pas.

## Ce qui reste, et pourquoi

Les points exacts (21 588 439 ventes) vivent dans le magasin `.gev/france/dvf/`,
non versionné : 250 728 126 o gzippés. Le site statique sert des morceaux sous
25 Mio ; 21,6 millions de points exacts ne tiennent pas dans ce découpage. Une
fiche par vente dans le site statique demande donc un arbitrage de Jules :
soit un morceau par département et par millésime (97 × 6 fichiers, plusieurs
gigaoctets décompressés), soit un service qui lit le magasin.

## Fichiers

- `scripts/france/dvf-lire.mjs` — lecture par département ou par fichier national.
- `scripts/france/dvf-assembler.mjs` — assemblage de tous les millésimes.
- `public/data/layers/fr-dvf-sales.json` — la couche posée.
- `public/data/layers/france/dvf/index.json` — par millésime : comptes, octets, cellules, date de lecture.
- `public/data/layers/france/dvf/par-departement.json` — par département : ventes par millésime.

## Étape 18 — les 492 418 ventes sans coordonnée sont dérivées, jamais écartées

Mesure du 17 décembre 2026, `node scripts/france/dvf-deriver.mjs` :

| Mesure | Avant | Après |
| --- | ---: | ---: |
| Ventes sans coordonnée publiée | 492 418 | 492 418 dérivées, 0 écartée |
| Communes sans centre retrouvées | — | 0 (`missingCommunes.count = 0`) |
| Morceaux `sans-coordonnee.part-*.json` | 5 | 9 (182 993 616 o) |
| Départements DVF absents | 57, 67, 68, 976 | confirmés : 0 ligne sur 20 060 182 lignes lues dans les 6 fichiers enrichis, archives 404 |

Chaque ligne dérivée porte `lat`/`lon`, `derived: true`,
`derivedMethod: "commune-center"` et `positionBasis` (« centre de commune :
… »). Le centre vient de `geo.api.gouv.fr` (nom, code INSEE, `anciensCodes`,
arrondissements et outre-mer), sans coordonnée écrite en dur. Les morceaux
historiques restent lisibles ; `sans-coordonnee.parts.json` et
`france-dvf/index.json` exposent `derived`, `derivedMethod`, `missingCommunes`
(0) et `missingDepartments` (57 Moselle, 67 Bas-Rhin, 68 Haut-Rhin, 976
Mayotte : 0 ligne lue, archive 404). `fr-dvf-sales.json` (mailles) est enrichi
de la même méthode.
- `scripts/france/dvf-deriver.mjs` — dérivation reproductible et contrôle des
  comptes (492 418 lues = 492 418 dérivées).
