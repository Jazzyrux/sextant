# Couches indisponibles : ce qui n'entre pas dans la file

Ce fichier donne la lecture d'ensemble des refus de la file d'intégration
(`services/pipeline`). Chaque refus porte déjà sa date et son motif dans le
travail ; ici, ils sont rangés.

État au 12 décembre 2026, après le passage de la file : **209 sources au
catalogue, 164 travaux, 95 lus, 69 refusés, 0 en attente, 0 en échec.**

Aucune source morte et aucune source à clé n'a été trouvée. Les refus qui
restent sont d'une autre nature, et ils sont dits ci-dessous.

## Les sources CKAN ont été lues ici

Le recensement tourne dans `pipeline`, avec sa base
(`.gev/pipeline/ckan/census.sqlite`, non versionnée) et un relevé par portail
(`.gev/pipeline/ckan/atlas-ckan-*.json`). Les vingt portails que l'atlas
déclare sont balayés page par page, jusqu'à épuisement, avec un budget écrit
et par portail : **400 pages, 250 000 jeux et 20 minutes** pour le balayage,
puis un plafond de jeux lus pour la lecture réseau. Une passe coupée reprend
au curseur enregistré et ne relit aucune page. Le budget, le refus et la
panne laissent chacun un statut et une raison datée dans la base ; un portail
arrêté ne fait pas tomber les autres.

Ce que le recensement du 13 décembre 2026 a donné : **413 289 jeux
inventoriés sur 20 portails, 270 925 examinés, 142 364 en attente de lecture
réseau, 365 612 points lus dans la base, 55 393 points publiés** (plafond de
5 000 points par portail). Le tri local lit la fiche sans réseau : un jeu qui
annonce une ressource géographique, un datastore, une couverture spatiale ou
un extra de position reste candidat ; les autres sont clos avec une raison
datée, sans une requête.

```
node scripts/ckan-census.mjs survey                # les 20 portails déclarés
node scripts/ckan-census.mjs scan                  # toutes les pages, budget par portail
node scripts/ckan-census.mjs screen                # tri local : géo ou fiche close
node scripts/ckan-census.mjs examine --local       # position lue dans la fiche, sans réseau
node scripts/ckan-census.mjs examine --portal uk   # lecture réseau, portail par portail
node scripts/ckan-census.mjs atlas                 # un relevé par portail
node scripts/ckan-census.mjs report --write-docs   # le tableau ci-dessous
```

<!-- ckan-census:start -->

<!-- écrit par `node scripts/ckan-census.mjs report --write-docs` le 2026-12-13 -->

| portail | jeux | examinés | connectés | points | sortie |
|---|---:|---:|---:|---:|---|
| `ckan-au` | 142 907 | 111 158 | 83 177 | 5 000 | points (5000) |
| `ckan-ca` | 48 540 | 46 815 | 17 757 | 5 000 | points (5000) |
| `ckan-cl` | 3 175 | 3 175 | 46 | 2 899 | points (2899) |
| `ckan-fr` | 77 740 | 22 621 | 943 | 5 000 | points (5000) |
| `ckan-boston` | 235 | 235 | 132 | 5 000 | points (5000) |
| `ckan-santa-monica` | 82 | 82 | 10 | 548 | points (548) |
| `ckan-tce-rs` | 0 | 0 | 0 | 0 | refusé le 2026-12-13 01:26 UTC |
| `ckan-belo-horizonte` | 615 | 615 | 4 | 225 | points (225) |
| `ckan-rs` | 416 | 416 | 0 | 1 | repli pays |
| `ckan-sao-paulo` | 591 | 543 | 2 | 178 | points (178) |
| `ckan-swiss` | 10 000 | 4 706 | 819 | 5 000 | points (5000) · recensement arrêté |
| `ckan-ar` | 0 | 0 | 0 | 0 | en panne le 2026-12-13 01:27 UTC |
| `ckan-stavanger` | 363 | 363 | 163 | 5 000 | points (5000) |
| `ckan-pk` | 1 505 | 1 505 | 13 | 1 068 | points (1068) |
| `ckan-wprdc` | 375 | 375 | 173 | 5 000 | points (5000) |
| `ckan-hk` | 3 893 | 3 893 | 35 | 1 738 | points (1738) |
| `ckan-ie` | 23 139 | 14 105 | 3 960 | 5 000 | points (5000) |
| `ckan-il` | 1 233 | 1 233 | 37 | 2 816 | points (2816) |
| `ckan-ua` | 36 996 | 36 996 | 14 | 920 | points (920) |
| `ckan-uk` | 61 484 | 22 089 | 466 | 5 000 | points (5000) |

20 portails · 413 289 jeux · 270 925 examinés · 142 364 en attente · 55 393 points · 17 portails avec points · 1 au repli pays · 1 refusés · 1 en panne.

Les portails sans point, et leur raison :
- `ckan-tce-rs` — refusé le 2026-12-13 01:26 UTC : refus du portail le 2026-12-13T01:26:04.780Z : HTTP 403
- `ckan-rs` — repli pays : aucun point localisé après un recensement complet (416 jeux examinés, 0 connectés, 416 sans annonce géographique)
- `ckan-ar` — en panne le 2026-12-13 01:27 UTC : panne du portail le 2026-12-13T01:27:04.406Z : HTTP 504

Les portails servis dont le recensement s’est arrêté, et pourquoi :
- `ckan-swiss` — 5 000 points, points (5000) · recensement arrêté : panne du portail le 2026-12-13T01:26:04.471Z : HTTP 429

<!-- ckan-census:end -->

**Dix-sept portails rendent de vrais points.** La lecture réseau n'a pas fini
partout : elle est bornée par portail et par passe. Restent en attente
`data-gouv-fr` (55 119 jeux), `ckan-uk` (39 395), `ckan-au` (31 749),
`ckan-ie` (9 034), `ckan-swiss` (5 548), `ckan-ca` (1 725) et
`ckan-sao-paulo` (48). Ce n'est pas un silence : chacun de ces portails a déjà
des points publiés, et la passe suivante reprend sur son curseur.

**Un portail garde le repli pays.** `ckan-rs` : recensement complet, 416 jeux
examinés, aucun connecté, 416 fiches sans annonce géographique. Son relevé
porte un point au centre du Brésil, `positionEstimated`, avec le compte
examiné. C'est le seul cas : le repli ne s'applique plus qu'à un portail qui
n'a réellement aucun point à publier après un recensement complet.

**Trois portails ne rendent aucun point, et le disent.**

- `ckan-tce-rs` : refus du portail le 13 décembre 2026, `HTTP 403` ; rien
  n'a été lu.
- `ckan-ar` : panne du portail le 13 décembre 2026, `HTTP 500` puis `HTTP 504`.
- `ckan-swiss` : balayage arrêté le 13 décembre 2026 à 10 000 jeux sur 16 135
  (`HTTP 429`, débit limité) ; 819 jeux lus et 5 000 points publiés. La passe
  suivante reprend à la page 10.

Les deux premiers n'ont plus de relevé : un point de couverture ne remplace
pas une lecture qui n'a pas eu lieu. Leur refus est daté ici, et la file les
garde `refuse`.

Poids : `public/data/layers` fait **33 Mo** (27 Mo avant ce tour). Deux
fichiers dépassent 2 Mo : `basel-waste.json` (5,5 Mo) et `sanctions.json`
(4,6 Mo) ; aucun relevé CKAN ne les approche (le plus gros, `ckan-au.json`,
fait 904 Ko). La base du recensement (93 Mo) et les relevés d'atlas ne sont
pas versionnés : seul le relevé publié l'est.

## Identifiants qui ne sont pas des sources

### Indicateurs d'atlas (54)

Un indicateur agrège des sources ; il n'a pas d'adresse propre. Ce sont ses
sources qui entrent dans la file, et les 88 sources d'atlas y sont.

`accessible-parks` `addresses` `administrative-areas` `advertising`
`air-quality-observations` `asthma-prevalence` `bathing-temperature`
`bike-parking` `bike-repair` `bike-share` `bus-stops` `cadastral-parcels`
`carbon-storage-licences` `care-homes` `community-actors` `cultural-venues`
`dentists` `ev-charging` `fire-stations` `food-banks` `geosites` `gp-practices`
`graffiti` `green-space-access` `hospitals` `mental-health-services`
`microclimate-stations` `natural-hazards` `park-entrances` `parking-rules`
`petrol-stations` `petroleum-licences` `places-of-worship`
`planning-applications` `population` `property-sales` `public-parking`
`public-properties` `resident-parking` `roadworks` `schools` `speed-limits`
`sports-clubs` `statistical-observations` `street-performers`
`transit-equipment` `transit-vehicles` `tree-canopy` `unfinished-housing`
`urban-projects` `waste-collection-points` `waste-dumps` `water-quality`
`zoning-plan`

### Couche calculée (1)

`wind-field` : un champ de vent calculé à partir d'autres sources, sans flux
propre. Rien à lire, rien à publier sous ce nom.

## Couches déjà servies (14)

Quatorze couches avaient déjà un relevé publié avant la file : elles n'ont pas
de travail à faire. Elles restent servies et ne sont pas listées ici comme
indisponibles.

## Ce qui reste sans lecteur

- Les 54 indicateurs : ce ne sont pas des sources, un lecteur n'aurait rien à
  lire sous ce nom.
- `wind-field` : une couche calculée, publiée par son calcul, pas par une
  source.
- Les 14 couches déjà servies : rien à intégrer.

Aucune source qualifiée n'est laissée sans lecteur.
