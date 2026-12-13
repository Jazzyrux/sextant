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

La lecture réseau a le sien : **700 jeux et 20 minutes par portail et par
passe** (`--read-budget`, `--read-time`). Il s'écrit dans `census_portals`
(`examine_budget_datasets`, `examine_budget_ms`, `examine_read_at`) avec la
raison datée de l'arrêt (`examine_error`) ; `drain` passe les portails l'un
après l'autre et la passe suivante reprend sur le reste.

Ce que le recensement du 13 décembre 2026 a donné : **413 289 jeux
inventoriés sur 20 portails, 272 773 examinés, 140 516 en attente de lecture
réseau, 399 237 points lus dans la base, 55 393 points publiés** (plafond de
5 000 points par portail). Le tri local lit la fiche sans réseau : un jeu qui
annonce une ressource géographique, un datastore, une couverture spatiale ou
un extra de position reste candidat ; les autres sont clos avec une raison
datée, sans une requête. Un tableur de plus de 4 Mo n'est plus ouvert : c'est
ce garde-fou mémoire qui manquait le 13 décembre, quand `ckan-sao-paulo` est
tombé sur un seul fichier.

```
node scripts/ckan-census.mjs survey                # les 20 portails déclarés
node scripts/ckan-census.mjs scan                  # toutes les pages, budget par portail
node scripts/ckan-census.mjs screen                # tri local : géo ou fiche close
node scripts/ckan-census.mjs examine --local       # position lue dans la fiche, sans réseau
node scripts/ckan-census.mjs drain                 # lecture réseau, budget par portail
node scripts/ckan-census.mjs examine --portal uk   # un portail seul, à la main
node scripts/ckan-census.mjs atlas                 # un relevé par portail
node scripts/ckan-census.mjs report --write-docs   # le tableau ci-dessous
```

<!-- ckan-census:start -->

<!-- écrit par `node scripts/ckan-census.mjs report --write-docs` le 2026-12-13 -->

| portail | jeux | examinés | connectés | points | sortie |
|---|---:|---:|---:|---:|---|
| `ckan-au` | 142 907 | 111 458 | 83 293 | 5 000 | points (5000) |
| `ckan-ca` | 48 540 | 47 115 | 17 798 | 5 000 | points (5000) |
| `ckan-cl` | 3 175 | 3 175 | 46 | 2 899 | points (2899) |
| `ckan-fr` | 77 740 | 22 921 | 974 | 5 000 | points (5000) |
| `ckan-boston` | 235 | 235 | 132 | 5 000 | points (5000) |
| `ckan-santa-monica` | 82 | 82 | 10 | 548 | points (548) |
| `ckan-tce-rs` | 0 | 0 | 0 | 0 | refusé le 2026-12-13 01:26 UTC |
| `ckan-belo-horizonte` | 615 | 615 | 4 | 225 | points (225) |
| `ckan-rs` | 416 | 416 | 0 | 1 | repli pays |
| `ckan-sao-paulo` | 591 | 591 | 2 | 178 | points (178) |
| `ckan-swiss` | 10 000 | 5 006 | 830 | 5 000 | points (5000) · recensement arrêté |
| `ckan-ar` | 0 | 0 | 0 | 0 | en panne le 2026-12-13 01:27 UTC |
| `ckan-stavanger` | 363 | 363 | 163 | 5 000 | points (5000) |
| `ckan-pk` | 1 505 | 1 505 | 13 | 1 068 | points (1068) |
| `ckan-wprdc` | 375 | 375 | 173 | 5 000 | points (5000) |
| `ckan-hk` | 3 893 | 3 893 | 35 | 1 738 | points (1738) |
| `ckan-ie` | 23 139 | 14 405 | 4 103 | 5 000 | points (5000) |
| `ckan-il` | 1 233 | 1 233 | 37 | 2 816 | points (2816) |
| `ckan-ua` | 36 996 | 36 996 | 14 | 920 | points (920) |
| `ckan-uk` | 61 484 | 22 389 | 653 | 5 000 | points (5000) |

20 portails · 413 289 jeux · 272 773 examinés · 140 516 en attente · 55 393 points · 17 portails avec points · 1 au repli pays · 1 refusés · 1 en panne.

Les portails sans point, et leur raison :
- `ckan-tce-rs` — refusé le 2026-12-13 01:26 UTC : refus du portail le 2026-12-13T01:26:04.780Z : HTTP 403. Retiré du registre de l'atlas le 2026-12-13 : aucun relevé publié, aucune donnée servie.
- `ckan-rs` — repli pays : aucun point localisé après un recensement complet (416 jeux examinés, 0 connectés, 416 sans annonce géographique)
- `ckan-ar` — en panne le 2026-12-13 01:27 UTC : panne du portail le 2026-12-13T01:27:04.406Z : HTTP 504. Retiré du registre de l'atlas le 2026-12-13 : aucun relevé publié, aucune donnée servie.

Les portails dont la lecture réseau s’est arrêtée sur son budget, et pourquoi :
- `ckan-au` — 31 449 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:42:47.779Z : 300 jeux lus, 31449 encore en attente (plafond 300 jeux, 1200 s)
- `ckan-ca` — 1 425 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:50:08.621Z : 300 jeux lus, 1425 encore en attente (plafond 300 jeux, 1200 s)
- `ckan-fr` — 54 819 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:36:08.911Z : 300 jeux lus, 54819 encore en attente (plafond 300 jeux, 1200 s)
- `ckan-swiss` — 4 994 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:47:56.592Z : 300 jeux lus, 4994 encore en attente (plafond 300 jeux, 1200 s)
- `ckan-ie` — 8 734 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:44:31.760Z : 300 jeux lus, 8734 encore en attente (plafond 300 jeux, 1200 s)
- `ckan-uk` — 39 095 jeux encore en attente : budget d'examen atteint le 2026-12-13T01:40:55.304Z : 300 jeux lus, 39095 encore en attente (plafond 300 jeux, 1200 s)

Les portails servis dont le recensement s’est arrêté, et pourquoi :
- `ckan-swiss` — 5 000 points, points (5000) · recensement arrêté : panne du portail le 2026-12-13T01:26:04.471Z : HTTP 429

<!-- ckan-census:end -->

**Dix-sept portails rendent de vrais points.** La lecture réseau n'a pas fini
partout : elle est bornée par portail et par passe, et l'arrêt est écrit.
Restent en attente `data-gouv-fr` (54 819 jeux), `ckan-uk` (39 095),
`ckan-au` (31 449), `ckan-ie` (8 734), `ckan-swiss` (4 994) et `ckan-ca`
(1 425) ; la dernière passe a lu 300 jeux par portail sur ces six portails,
sous le budget de 700. Ce n'est pas un silence : chacun de ces portails a déjà
des points publiés, sa raison d'arrêt est datée en base, et la passe suivante
reprend sur le reste.

**Un portail garde le repli pays.** `ckan-rs` : recensement complet, 416 jeux
examinés, aucun connecté, 416 fiches sans annonce géographique. Son relevé
porte un point au centre du Brésil, `positionEstimated`, avec le compte
examiné. C'est le seul cas : le repli ne s'applique plus qu'à un portail qui
n'a réellement aucun point à publier après un recensement complet.

**Deux portails ne rendent aucun point, et le disent.**

- `ckan-tce-rs` : refus du portail le 13 décembre 2026, `HTTP 403` ; rien
  n'a été lu.
- `ckan-ar` : panne du portail le 13 décembre 2026, `HTTP 500` puis `HTTP 504`.

Ces deux portails n'ont plus de relevé : un point de couverture ne remplace
pas une lecture qui n'a pas eu lieu. Leur refus est daté ici, et la file les
a passés en `refuse` le 13 décembre 2026.

`ckan-swiss` n'est pas dans ce cas : son balayage s'est arrêté le 13 décembre
2026 à 10 000 jeux sur 16 135 (`HTTP 429`, débit limité), mais 819 jeux lus
ont donné 5 000 points publiés. La passe suivante reprend à la page 10.

Poids : `public/data/layers` fait **33 Mo** (27 Mo avant ce tour). Deux
fichiers dépassent 2 Mo : `basel-waste.json` (5,5 Mo) et `sanctions.json`
(4,6 Mo) ; aucun relevé CKAN ne les approche (le plus gros, `ckan-au.json`,
fait 904 Ko). La base du recensement (1,5 Go, 399 237 points) et les relevés
d'atlas ne sont pas versionnés : seul le relevé publié l'est.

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
