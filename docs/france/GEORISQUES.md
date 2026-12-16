# Géorisques — tous les zonages localisés, polygones entiers

Mesure du 13 décembre 2026. Chaque chiffre vient de la lecture faite ce jour-là
par `scripts/france/georisques-lire.mjs`, publiée par
`scripts/france/georisques-publier.mjs`.

## Ce qui a été lu

| Couche | Type WFS | Objets lus | Anneaux | Sommets | Octets source |
| --- | --- | ---: | ---: | ---: | ---: |
| Zonage sismique | `ms:risq_zonage_sismique` | 36 719 | 37 220 | 8 341 981 | 200 012 352 |
| Territoires à risque important d'inondation | `ms:LIMITETRI_FXX` | 111 | 833 | 778 956 | 17 987 726 |
| Zones d'effet létal — gaz | `ms:C_GAZ` | 66 721 | 71 342 | 1 874 940 | 65 784 864 |
| Zones d'effet létal — hydrocarbures | `ms:C_HYDROCARBURES` | 10 610 | 11 788 | 421 521 | 13 064 251 |
| Zones d'effet létal — produits chimiques | `ms:C_PRODUITS_CHIM` | 2 045 | 2 493 | 99 357 | 2 958 666 |
| Cavités souterraines | `ms:CAVITE_LOCALISEE` | 172 934 | — | — | 70 378 784 |
| Mouvements de terrain | `ms:MVT_LOCALISE` | 67 539 | — | — | 63 595 215 |
| Établissements pollueurs | `ms:ETABLISSEMENTS_POLLUEURS` | 23 269 | — | — | 6 425 943 |
| Installations nucléaires | `ms:INSTALLATIONS_NUCLEAIRES` | 85 | — | — | 86 863 |
| **Total** | **9 couches** | **380 033** | | | |

Aucun plafond : chaque couche est paginée par `STARTINDEX` jusqu'à une page
incomplète. Une page pleine suivie d'une page vide, un objet rendu deux fois, ou
un `numberMatched` différent des objets lus lèvent une erreur — jamais un total
partiel publié.

Deux faits du serveur, mesurés : `RESULTTYPE=hits` plafonne à 500 (il ne donne
pas le total réel), et le serveur rend parfois `HTTP 400` sous charge ; le même
appel repasse en 200 une seconde plus tard, donc chaque page est retentée quatre
fois avant d'être déclarée en échec.

## Ce qui est posé sur la carte

- **Polygones** : `public/data/layers/france-georisques.parts.json` décrit
  13 morceaux sous 20,97 Mio (`france-georisques.part-01..13.json`,
  255 228 297 o). Chaque morceau porte son compte, ses octets et son `sha256`.
  116 206 zones gardent leur contour complet — 11 516 755 sommets — avec leur
  aléa, leur niveau, leur département et leur source. Un morceau manquant est une
  erreur nommée dans le lecteur de relevé découpé, jamais un dessin partiel.
- **Zones ponctuelles** : `public/data/layers/fr-georisques-risks.json` porte
  263 827 zones réelles, regroupées en 54 439 mailles de 0,02° qui comptent des
  zones réelles. `count` = 54 439 (le nombre de mailles) ; `zones` = 380 033
  (le nombre de zones lues) et `posed` = 263 827 (les zones ponctuelles
  réellement portées par ces mailles).
- La couche `lignes-france-risques` dessine le relevé découpé des polygones.

## Ce que la fabrique a changé, et qu'elle dit

Les propriétés de la source sont réduites à l'aléa, au niveau, au libellé, au
département et à la source. Les sommets sont arrondis à 5 décimales, environ
1 m. Aucune zone n'est retirée, aucun anneau supprimé, aucun sommet décimé.

Les fichiers départementaux bruts (427 Mo) sont déplacés dans
`.gev/france/georisques/`, hors du dépôt : la géométrie publiée est celle des
morceaux.

## Fichiers

- `scripts/france/georisques-lire.mjs` — lecture des neuf couches.
- `scripts/france/georisques-publier.mjs` — compaction, découpage, index et `sha256`.
- `public/data/layers/france-georisques.parts.json` + `france-georisques.part-*.json`.
- `public/data/layers/fr-georisques-risks.json`.
