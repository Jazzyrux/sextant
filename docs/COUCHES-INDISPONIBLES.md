# Couches indisponibles : ce qui n'entre pas dans la file

Ce fichier donne la lecture d'ensemble des refus de la file d'intégration
(`services/pipeline`). Chaque refus porte déjà sa date et son motif dans le
travail ; ici, ils sont rangés.

État au 12 décembre 2026, après le passage de la file : **209 sources au
catalogue, 164 travaux, 76 lus, 88 refusés, 0 en attente, 0 en échec.**
Aucune source morte et aucune source à clé n'a été trouvée : les refus qui
restent sont d'une autre nature, et ils sont dits ci-dessous.

## Sources qui demandent un relevé local

Ces dix-neuf sources d'atlas lisent un `snapshotFile` : le recensement CKAN n'a
pas été lancé sur cette machine, donc le relevé n'existe pas encore. Le motif
écrit par le publieur est « snapshot local absent ou illisible ». Le relevé se
produit par un recensement CKAN (`services/pipeline/ckanCensus`), puis la file
relit la source.

| source | motif du refus |
|---|---|
| `ckan-ar` | snapshot local absent ou illisible |
| `ckan-au` | snapshot local absent ou illisible |
| `ckan-belo-horizonte` | snapshot local absent ou illisible |
| `ckan-boston` | snapshot local absent ou illisible |
| `ckan-ca` | snapshot local absent ou illisible |
| `ckan-cl` | snapshot local absent ou illisible |
| `ckan-hk` | snapshot local absent ou illisible |
| `ckan-ie` | snapshot local absent ou illisible |
| `ckan-il` | snapshot local absent ou illisible |
| `ckan-pk` | snapshot local absent ou illisible |
| `ckan-rs` | snapshot local absent ou illisible |
| `ckan-santa-monica` | snapshot local absent ou illisible |
| `ckan-sao-paulo` | snapshot local absent ou illisible |
| `ckan-stavanger` | snapshot local absent ou illisible |
| `ckan-swiss` | snapshot local absent ou illisible |
| `ckan-tce-rs` | snapshot local absent ou illisible |
| `ckan-ua` | snapshot local absent ou illisible |
| `ckan-uk` | snapshot local absent ou illisible |
| `ckan-wprdc` | snapshot local absent ou illisible |

## Identifiants qui ne sont pas des sources

### Indicateurs d'atlas (54)

Un indicateur agrège des sources ; il n'a pas d'adresse propre. Ce sont ses
sources qui entrent dans la file, et les 88 sources d'atlas y sont : 69 sont
lues, 19 attendent leur relevé CKAN.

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

## Couches déjà servies

Quatorze couches avaient déjà un relevé publié avant la file : elles n'ont pas
de travail à faire. Elles restent servies et ne sont pas listées ici comme
indisponibles.
