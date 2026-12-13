# Sources linéaires — Natural Earth (rivières et lacs)

Relevé du **2026-12-13**. Une seule lecture par source, mise en cache dans le
dépôt. Aucune simplification, aucun échantillonnage, aucun plafond d'objets ni
de sommets.

## Ce qui est lu

| Couche   | Adresse lue                                                                                                                              | Licence                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `rivers` | `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson`                   | Domaine public (Natural Earth) |
| `lakes`  | `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_lakes.geojson`                                      | Domaine public (Natural Earth) |

Ces fichiers GeoJSON sont la version vectorielle du dépôt officiel
`nvkelso/natural-earth-vector`, qui publie les mêmes objets que les archives
Shapefile de `naturalearthdata.com` (Natural Earth 1:10m). Les deux réponses ont
rendu **HTTP 200**.

## Mesures

| Couche   | Octets à la source | Objets à la source | Objets gardés | Sommets   | Longueur cumulée | Fichier en cache            |
| -------- | ------------------ | ------------------ | ------------- | --------- | ---------------- | --------------------------- |
| `rivers` | 7 307 743          | 1 455              | 1 454         | 256 386   | 629 389,9 km     | 6 378 453 o — `public/data/layers/rivers.json` |
| `lakes`  | 5 043 554          | 1 355              | 1 355         | 162 852   | 271 297,5 km     | 4 253 753 o — `public/data/layers/lakes.json`  |

- `rivers` : 1 455 objets, tous `MultiLineString`. 1 454 sont gardés, tous les
  tronçons et tous les sommets.
- `lakes` : 1 346 `Polygon` et 9 `MultiPolygon`. 1 355 gardés, tous les anneaux,
  chaque anneau fermé (premier point répété à la fin).
- Emprise des rivières : `[-164.903472, -52.157729, 177.520357, 75.793484]`,
  soit 127,95° de latitude et 342,42° de longitude.
- Emprise des lacs : `[-165.965582, -50.669667, 177.154379, 81.955208]`,
  soit 132,62° de latitude et 343,12° de longitude.
- 870 rivières sur 1 454 couvrent au moins 1° de latitude : la couche n'est pas
  un semis de points.

## Objet écarté, nommé

Un seul objet n'a pas de géométrie dans le fichier source :

- **Loire** — `MultiLineString` aux coordonnées vides (`[]`). Défaut de la
  source, pas une coupe du lecteur. Il est écrit dans la fiche de la couche
  (`meta.Objets sans géométrie`) et n'est pas dessiné.

Aucun autre objet n'est écarté.

## Ce que Natural Earth ne donne pas

- Le **canal de Suez** figure dans `rivers` comme un fragment de 11 sommets et
  35,7 km (emprise 32,36–32,56 E, 30,18–30,42 N) : ce n'est pas le canal entier.
  Natural Earth ne sert donc pas de preuve pour les canaux ; la couche `canals`
  lit les objets OpenStreetMap entiers.
- Les **routes et voies ferrées** mondiales ne sont pas dans ce jeu 1:10m (seule
  l'Amérique du Nord est publiée). Elles ne sont pas lues ici.

## Rejouer la lecture

```sh
node scripts/fetch-natural-earth-lines.mjs
```

Le script réécrit les deux fichiers, affiche les comptes, les sommets, les
octets et les objets écartés. Il échoue si une source ne rend pas 200 ou si elle
ne publie aucun objet ; il n'écrit jamais un relevé partiel à la place d'un
relevé complet.
