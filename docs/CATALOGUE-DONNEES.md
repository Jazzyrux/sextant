# Catalogue de données de l'application

Le recensement CKAN ne s'arrête plus à un inventaire : il écrit un catalogue
que l'application peut lire. Une entrée par jeu réellement lisible (CSV, JSON,
GeoJSON, XML, API), avec ce qu'un écran a besoin de savoir pour l'afficher.

## Ce que porte une entrée

| Champ | Contenu |
| --- | --- |
| `id` | `ckan:<portail>:<jeu>`, stable d'un recensement à l'autre |
| `title` | le titre publié par le portail |
| `publisher` | l'organisation productrice, sinon le libellé du portail |
| `format` | CSV, JSON, GEOJSON, XML, API, WFS, ARCGIS… |
| `licence` | la licence du jeu, ou « Licence non publiée par le portail » |
| `url` | l'adresse de la ressource lisible |
| `objects` | le nombre d'objets que le recensement a réellement posés |
| `country` | le pays du portail |
| `geography` | `point-lu` avec lat/lon, ou `pays-derive` avec le pays |
| `render` | `heatmap` au-delà de 5 000 objets, `points` sinon |

Aucun jeu n'est écarté faute de coordonnées : un jeu qui ne nomme que son pays
reçoit la forme du pays, et `geography.basis` dit que la position est dérivée.
La forme du pays (bbox) est écrite une fois par couche, dans le manifeste.

## Rendu

Un jeu ou une couche de plus de 5 000 objets se rend par défaut en **heatmap de
densité** (dégradé continu, échelle et légende), jamais en semis de points. Le
mode est écrit dans l'entrée et dans le manifeste : l'écran ne le devine pas.

## Écriture

```sh
node scripts/ckan-catalogue.mjs                 # public/data/catalogue
node scripts/ckan-catalogue.mjs --json          # le manifeste, en JSON
```

Un fichier par couche de portail (`ckan-fr.json`, `ckan-au.json`…) et un
manifeste `ckan.json` qui porte le compte, le mode de rendu, la bbox et les
octets de chaque fichier. L'écran lit le manifeste, puis le fichier de la seule
couche qu'il affiche.

## Mesure du 13 décembre 2026

- **189 434 entrées**, 18 couches, **102,5 Mo** de fichiers.
- **9 couches en heatmap** par défaut : `ckan-fr` (443 367 objets), `ckan-uk`
  (212 884), `ckan-au` (97 040), `ckan-swiss` (74 897), `ckan-ie` (57 080),
  `ckan-ca` (22 280), `ckan-wprdc` (14 910), `ckan-boston` (10 826),
  `ckan-stavanger` (7 046).
- Les fichiers sont un **cache régénérable**, non versionné (`.gitignore`) :
  ils se réécrivent en une commande depuis la base du recensement, qui n'est
  pas versionnée non plus.
