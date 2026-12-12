# Couches indisponibles : ce qui n'entre pas dans la file

Ce fichier donne la lecture d'ensemble des refus de la file d'intégration
(`services/pipeline`). Chaque refus porte déjà sa date et son motif dans le
travail ; ici, ils sont rangés.

État au 12 décembre 2026, après le passage de la file : **209 sources au
catalogue, 164 travaux, 95 lus, 69 refusés, 0 en attente, 0 en échec.**

Aucune source morte et aucune source à clé n'a été trouvée. Les refus qui
restent sont d'une autre nature, et ils sont dits ci-dessous.

## Les sources CKAN ont été lues ici

Les dix-neuf sources `ckan-*` qui attendaient un relevé local sont servies. Le
recensement a tourné dans `pipeline`, a rangé sa base
(`.gev/pipeline/ckan/census.sqlite`) et ses vingt relevés par portail
(`.gev/pipeline/ckan/atlas-ckan-*.json`), puis la file les a relues par le même
lecteur générique.

Le recensement de ce tour : **14 000 jeux inventoriés, 1 800 examinés, 1 258
connectés, 74 136 points** dans la base. Il est reprenable :

```
node scripts/ckan-census.mjs survey     # les 19 portails que l'atlas déclare
node scripts/ckan-census.mjs scan       # les pages annoncées, --max-pages pour borner
node scripts/ckan-census.mjs examine    # les jeux en attente, --limit pour borner
node scripts/ckan-census.mjs atlas      # un relevé par portail
```

Ce que les dix-neuf sources servent :

| source | relevé | d'où vient le point |
|---|---|---|
| `ckan-au` | 1 356 points | jeux localisés de data.gov.au |
| `ckan-ca` | 5 000 points (plafond ; 40 580 lieux lus) | jeux localisés d'open.canada.ca |
| `ckan-hk`, `ckan-il`, `ckan-ua`, `ckan-uk` | 1 point | couverture nationale, centre de la forme du pays |
| les 13 autres | 1 point | centre du pays (`country-centre`) |

Un point unique n'est pas une donnée inventée : c'est la couverture que le
portail déclare, posée au centre de la forme de son pays. Le relevé le dit
(`positionEstimated`, `position-basis`), et le recensement reprendra là où il
s'est arrêté : les jeux non examinés de ces portails restent `pending`.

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
