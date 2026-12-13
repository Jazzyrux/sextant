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
