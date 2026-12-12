# CKAN — le silo d’extraction complet

CKAN n’est pas un fichier : c’est un catalogue (`package_search`), des jeux
(`package_show`), des ressources et, quand le producteur l’active, un entrepôt
de lignes (`datastore_search`). Le silo lit les trois et ne s’arrête pas à la
première page.

CKAN n’est pas non plus une couche cartographique. Depuis le 26 novembre 2026,
les quatre couches génériques `ckan`, `ckan-services`, `ckan-geojson` et
`pipeline` ne sont plus enregistrées dans le catalogue de Sextant. Une couche
nomme une mesure et un niveau géographique, pas un format de fichier. CKAN
reste la source d’extraction : ses lignes rapprochées alimentent le carnet
d’entreprises, et ses ressources restent inspectables par l’API et le MCP.

## La couche thématique « Défibrillateurs »

Le catalogue CKAN ne reste pas un inventaire : trois jeux réels et géolocalisés
sont consolidés en une couche nommée, `defibrillators`, libellée
« Défibrillateurs ».

| Source | Pays | Points | Géométrie | Licence |
| --- | --- | ---: | --- | --- |
| Trafford Data Lab (data.gov.uk) | GB | 185 | Point | OGL |
| Calderdale Council (data.gov.uk) | GB | 9 | Point | non publiée (`null`) |
| Basel-Stadt (opendata.swiss) | CH | 235 | Point | non publiée (`null`) |

Total : **429 points**, schéma `layer-point/1`, thème `health`. Chaque point
garde sa source, son jeu, sa commune, son adresse, son code postal et son accès
réellement publié. L’accès est classé `public`, `restricted` ou `unknown` ; il
n’est jamais supposé public par défaut. Une géométrie qui n’est pas un point,
une coordonnée absente ou hors bornes est comptée dans `skipped` et n’est
jamais déplacée vers (0, 0). Une source en échec est consignée dans `errors`
sans effacer les points des autres.

Le snapshot est mis en cache 24 h dans
`.gev/pipeline/defibrillators/defibrillators.json`. La couche est `local-only` :
un lien de partage ne promet pas la même couverture. Le pipeline expose :

```bash
curl -s localhost:4190/api/pipeline/defibrillators/status
curl -s 'localhost:4190/api/pipeline/defibrillators/points?country=CH&limit=100'
curl -s 'localhost:4190/api/pipeline/defibrillators/points?bbox=-3,53,-2,54'
curl -s -X POST localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"pipeline_defibrillators","arguments":{}}}'
```

## Les couches « Bibliothèques » et « Pharmacies »

Deux autres jeux Trafford deviennent des couches nommées, avec la même règle
que les défibrillateurs : seuls les points publiés sont acceptés.

| Couche | Source | Points | Catégories | Licence |
| --- | --- | ---: | --- | --- |
| `libraries` | Trafford Council - Libraries (data.gov.uk) | 13 | 3 types de bibliothèque | OGL |
| `pharmacies` | Pharmacies in Trafford (Trafford Data Lab / NHSBSA) | 57 | 21 quartiers | OGL v3.0 |

Chaque point porte sa source, son jeu, sa catégorie, sa commune, son adresse et
son code postal. Les deux snapshots sont mis en cache 24 h dans
`.gev/pipeline/places/` et restent `local-only`. Les routes sont
`/api/pipeline/libraries/status|points` et
`/api/pipeline/pharmacies/status|points`, avec les filtres `category`, `bbox`,
`limit` et `force`. Le MCP les expose par `pipeline_places` et la ressource
`pipeline://places`.

## Ce qui est garanti

- **Tout** : `package_search` avance par `start` jusqu’au `count` annoncé ;
  chaque ressource `datastore_active` est lue jusqu’au dernier `offset` ; un
  CSV/TSV/JSON/GeoJSON publié est téléchargé en entier. Un plafond n’existe que
  si l’appelant le demande (`maxRecords`) et il est alors rapporté
  (`truncated: true`).
- **Dédoublonné** : chaque ligne brute reçoit une empreinte SHA-256 stable et
  entre une seule fois dans `.gev/pipeline/ckan/silo.sqlite`. Un second passage
  sur la même ressource n’ajoute aucune ligne.
- **Traçable** : chaque fiche rapprochée porte le portail, le jeu, la
  ressource, la ligne et la licence déclarée par le jeu.
- **Rapproché** : une ligne qui décrit une entreprise est confrontée au livre
  `.gev/business.sqlite` par identifiant officiel (SIRET, SIREN, TVA,
  immatriculation), puis par la règle conservatrice du projet (nom normalisé +
  lieu ou contact). Une correspondance écrit dans la fiche existante au lieu de
  créer un doublon.
- **Mesuré** : `rowsRead`, `rowsNew`, `rowsDuplicate`, `companies`, `inserted`,
  `matched`, `unmapped`, `resourcesSkipped` et `total` sont des compteurs réels.
  Un total non annoncé reste `null` ; une ressource illisible est nommée avec sa
  raison.

## Ce qui n’est pas fait

- Les formats non tabulaires (PDF, XLSX, ZIP d’archives, WMS) sont écartés avec
  une raison, pas convertis à l’aveugle.
- Aucun pays, identifiant, coordonnée ou total n’est inventé.
- Les URL privées ou locales sont refusées (garde SSRF syntaxique) ; une
  résolution DNS malveillante n’est pas couverte par cette garde.
- Une extraction sans `q`, `package` ni `resource` exige `all=true`
  explicitement.

## API

Le pipeline (La Source, port 4190) expose :

```bash
# État du silo
curl -s localhost:4190/api/pipeline/ckan/status

# Catalogue d’un portail (package_search paginé, sans télécharger)
curl -s 'localhost:4190/api/pipeline/ckan/catalog?portal=https://data.gov.uk&q=companies&limit=10'

# Extraction complète d’un jeu
curl -s -X POST localhost:4190/api/pipeline/ckan/extract \
  -H 'Content-Type: application/json' \
  -d '{"portal":"https://data.gov.uk","package":"companies-house","country":"GB"}'

# Extraction d’une ressource précise, plafonnée pour un essai
curl -s -X POST localhost:4190/api/pipeline/ckan/extract \
  -H 'Content-Type: application/json' \
  -d '{"portal":"https://demo.ckan.org","resource":"<uuid>","maxRecords":100}'

# Lignes dédoublonnées déjà dans le silo
curl -s 'localhost:4190/api/pipeline/ckan/records?offset=0&limit=100'

# Services WMS / WFS / ArcGIS découverts dans le catalogue
curl -s 'localhost:4190/api/pipeline/ckan/services?maxPages=1&maxPackages=25'

# Ressources GeoJSON fusionnées en une seule FeatureCollection
curl -s 'localhost:4190/api/pipeline/ckan/geojson?maxPages=1&maxPackages=25&maxResources=3'
```

`maxPages` et `maxPackages` sont des plafonds durs : le pipeline s'arrête
exactement au nombre demandé et marque `truncated: true` avec la raison. Sans
plafond explicite, les routes de lecture sont bornées (3 pages) ; `0` signifie
« pas de plafond de pages ». Le catalogue s'arrête aussi dès qu'il a les
`limit` lignes demandées, au lieu de parcourir un portail entier pour en garder
cinquante.

Les mêmes routes existent sur StarNet (4180) sous `/api/macro/ckan/*`. Les
écritures passent par la garde same-site habituelle.

## MCP

CKAN n’est plus un serveur MCP séparé : c’est la source `ckan` du MCP maison
du pipeline (`services/pipeline/mcp.mjs`). Le pipeline possède le protocole et
le registre ; CKAN, la macro et le carnet d’entreprises y sont branchés.

| Outil pipeline       | Geste CKAN                                         |
| -------------------- | -------------------------------------------------- |
| `pipeline_status`    | état du pipeline, du silo et du registre           |
| `pipeline_catalog`   | `package_search` paginé jusqu’au `count` annoncé   |
| `pipeline_inspect`   | `package_show` avec chaque ressource classée       |
| `pipeline_analyze`   | tous les types de ressources réellement rencontrés |
| `pipeline_datastore` | une page bornée de `datastore_search`              |
| `pipeline_extract`   | lecture complète, silo et rapprochement            |
| `pipeline_records`   | lignes dédoublonnées du silo                       |
| `pipeline_points`    | lignes géolocalisées, au format `layer-point/1`    |
| `pipeline_services`  | ressources WMS, WFS et ArcGIS du portail           |
| `pipeline_survey`    | inventaire de tous les portails CKAN du registre   |
| `pipeline_gdp`       | PIB consolidé, avec provenance et niveau           |
| `pipeline_layers`    | catalogue `pipeline-layer-catalog/1` des lectures  |

Le transport stdio est `services/pipeline/mcp-stdio.mjs` ; le transport HTTP
est `GET/POST /api/pipeline/mcp`. Le registre complet et les ressources
(`pipeline://sources`, `pipeline://layers`) sont décrits dans
[MCP_SETUP.md](MCP_SETUP.md#pipeline-mcp).

```bash
# Tous les outils et les sources
curl -s localhost:4190/api/pipeline/mcp

# Appeler un outil générique
curl -s -X POST localhost:4190/api/pipeline/mcp \
  -H 'Content-Type: application/json' \
  -d '{"tool":"pipeline_inspect","arguments":{"portal":"https://data.gov.uk","packageId":"companies-in-calderdale"}}'
```

## Les lectures CKAN restent des routes, pas des couches

Le pipeline expose toujours les lectures brutes qui ont servi au diagnostic :

| Lecture         | Ce qu’elle rend                                      | Route                         |
| --------------- | ---------------------------------------------------- | ----------------------------- |
| points CKAN     | lignes du silo avec latitude/longitude explicites    | `/api/pipeline/ckan/points`   |
| services CKAN   | services WMS et ArcGIS déclarés                      | `/api/pipeline/ckan/services` |
| GeoJSON CKAN    | ressources GeoJSON fusionnées                        | `/api/pipeline/ckan/geojson`  |
| inventaire CKAN | portails, jeux, formats, organisations et licences   | `/api/pipeline/ckan/survey`   |

Ces routes servent à inspecter une source ou à préparer une couche thématique ;
Sextant ne les enregistre plus comme couches génériques. Une ligne CKAN sans les
deux coordonnées est comptée, jamais dessinée à (0, 0) ; `x`/`y` ne sont pas lus,
car ce sont des mètres projetés, pas des degrés.

L’inventaire du 26 novembre 2026 couvre **39 portails**, dont **15 joignables**
qui annoncent **303 238 jeux**. Les formats dominants sont HTML (147 749), CSV
(69 251), PDF (62 125), ZIP (34 174), XLSX (27 591), WMS (20 962) et GeoJSON
(11 072). **24 échecs** sont consignés avec leur raison, dont `data.gov.ua`
(HTTP 403) ; les portails concernés ne sont pas comptés comme joignables.

## La couche thématique PIB

La première couche construite à partir du pipeline est `gdp`, libellée **PIB**.
Elle ne dessine pas un catalogue : elle dessine une mesure consolidée, avec son
niveau, son année, son unité et sa source.

| Mesure                | Source                                      | Niveau              | Unité        |
| --------------------- | ------------------------------------------- | ------------------- | ------------ |
| `gdp_market`          | Banque mondiale, WDI                        | pays                | USD courants |
| `gdp_basic_prices`    | Statistique Canada, table 36-10-0468        | province, ville     | millions CAD |
| `grp_expenditure`     | data.gov.au, GRP Greater Geelong            | ville               | millions AUD |

Le snapshot réel contient **259 points** : **209 pays**, **13 provinces** et
**37 villes**. Les sources se répartissent en 209 points Banque mondiale, 49
points StatCan et 1 point Geelong. Douze observations sont omises : sept pays
sans coordonnée ou sans PIB, et cinq villes canadiennes sans position. Ces
absences restent des absences ; aucun PIB n’est inventé.

La conversion en USD n’utilise que le taux officiel `PA.NUS.FCRF` de la Banque
mondiale. Une valeur locale qui n’a pas de taux officiel garde sa devise et
n’est pas convertie. Un PIB par code postal n’existe pas dans ces publications
et n’est pas fabriqué.

```bash
# État et couverture du snapshot
curl -s localhost:4190/api/pipeline/gdp/status

# Points, filtrables par niveau, pays ou bbox
curl -s 'localhost:4190/api/pipeline/gdp/points?level=city&country=CA&limit=100'

# Forcer une reconstruction (le cache dure 24 h)
curl -s 'localhost:4190/api/pipeline/gdp/points?force=1&limit=1'
```

La couche est `local-only` : le snapshot est construit dans le cache de cette
machine et n’entre ni dans un lien de partage ni dans l’état stocké. Elle est
aussi exposée par l’outil MCP `pipeline_gdp` et par la ressource
`pipeline://gdp`.

## Fichiers

| Fichier                               | Rôle                                                  |
| ------------------------------------- | ----------------------------------------------------- |
| `.gev/pipeline/ckan/silo.sqlite`      | lignes brutes dédoublonnées + journal des passages    |
| `.gev/business.sqlite`                | livre des entreprises, alimenté par le rapprochement  |
| `services/pipeline/ckan.mjs`          | source CKAN directe : catalogue, analyse, silo        |
| `services/pipeline/mcp.mjs`           | MCP maison et registre de sources                     |
| `services/pipeline/providers.mjs`     | liste blanche et gateway des fournisseurs Sextant     |
| `services/pipeline/mcp-stdio.mjs`     | transport stdio du MCP maison                         |
| `services/pipeline/server.mjs`        | routes La Source `/api/pipeline/*`                    |
| `src/sources/pipelineFetch.js`        | routage des lectures `/api` du globe vers le pipeline |
| `services/starnet/agents/ckanSilo.js` | moteur d’extraction et de rapprochement de StarNet    |
| `services/starnet/providers/macro.js` | routes StarNet `/api/macro/ckan/*` (compatibilité)    |
| `services/pipeline/indicators.mjs`    | consolidation du PIB et cache local                   |
| `services/pipeline/ckanSurvey.mjs`    | inventaire des portails CKAN                          |
| `src/layers/gdp/`                     | couche Cesium PIB (thématique, enregistrée)           |
| `src/app/layers/gdp.js`               | adaptateur de la couche PIB au catalogue              |
| `src/layers/pipeline/` | module historique, plus enregistré |

Les trois familles de couches génériques `src/layers/ckan/`, `ckanServices/` et
`ckanGeo/` ont été supprimées le 2026-12-12, avec leurs adaptateurs
`src/app/layers/ckan*.js`. Il reste une seule famille CKAN : le lecteur
générique du pipeline (`services/pipeline/ckan.mjs`), ses routes d'analyse et
son recensement. Aucune couche du catalogue ne porte plus le nom du format.

## Vérifier

```bash
# PIB : parseurs, consolidation, cache, filtres et couche
node --test services/pipeline/indicators.test.mjs
node --test src/layers/gdp/policy.test.mjs

# MCP : outils, ressources, catalogue de lectures
node --test services/pipeline/mcp.test.mjs

# Silo CKAN et rapprochement
node --test services/pipeline/ckan.test.mjs
node --test services/starnet/agents/ckanSilo.test.mjs
node --test services/starnet/agents/store.test.mjs

# Preuve réseau : un portail qui publie réellement WMS et GeoJSON.
# Ce test vérifie les lectures du pipeline, pas une couche enregistrée.
GEV_CKAN_LIVE_PORTAL=https://data.gov.ie node --test services/pipeline/ckan.test.mjs
```
