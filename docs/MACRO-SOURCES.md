# Sources macro France / Chine / monde

La couche **Macro Data** répond à une question précise : où trouve-t-on une
statistique publique à un échelon fin, et à quel échelon exact est-elle
publiée ? Elle ne transforme pas un code postal en échelon statistique.

## La règle

| Pays   | Ce qui est publié finement                     | Ce qui n'existe pas                                                       |
| ------ | ---------------------------------------------- | ------------------------------------------------------------------------- |
| France | commune, IRIS, carreau 200 m                   | population ou revenu « officiel » par code postal                         |
| Chine  | comté, préfecture, province ; parfois township | statistique macro au code postal ; le code postal n'est pas administratif |

Un code postal français est un objet d'acheminement. Il peut couvrir plusieurs
communes, et une commune peut avoir plusieurs codes postaux. La Poste publie la
correspondance, pas la population. L'IRIS est le bon échelon infracoutumier ;
il ne coïncide pas avec le code postal.

En Chine, le code postal à six chiffres est également un objet postal. Les
données du NBS sont publiées par province, ville/préfecture, comté ou parfois
township. GeoNames ne fournit que 2 352 codes, au niveau préfecture/comté.

## Ce que la couche charge réellement

`services/starnet/agents/macroData.js` construit un snapshot local dans
`.gev/macro/snapshot.json` (durée de vie : sept jours) :

| Source                      | Échelon | Ce qui est chargé                                                            | Licence             |
| --------------------------- | ------- | ---------------------------------------------------------------------------- | ------------------- |
| API Geo (`geo.api.gouv.fr`) | commune | population municipale, codes postaux, centre communal                        | Licence Ouverte 2.0 |
| GeoNames `CN.zip`           | postal  | code postal, lieu, province/préfecture/comté, coordonnées                    | CC BY 4.0           |
| Census county (Dong et al.) | comté   | population 2020, taille moyenne des ménages, structure par âge, WKT du comté | MIT                 |

Chaque point porte :

- `granularity` : `commune`, `postal` ou `county` ;
- `population` et `populationBasis` : la base de la valeur, ou `null` ;
- `positionBasis` : `commune-centre`, `geonames-postal-centroid` ou
  `county-geometry-centroid` ;
- `positionEstimated` : `false` pour un centre communal officiel, `true` pour
  un centroïde GeoNames ou un point calculé depuis un WKT ;
- `reported: true`, `source`, `licence`.

Les comtés chinois portent aussi la taille moyenne des ménages, le sex-ratio et
la structure par âge du recensement 2020 (`age0to14Pct`, `age15to59Pct`,
`age60plusPct`, `age65plusPct`). Ces champs sont exposés tels quels ; ils ne
servent pas à fabriquer une valeur postale.

Un point postal chinois reçoit la population du comté qui contient ses
coordonnées. Ce n'est pas une population postale : c'est une population
communale/comtale jointe à un point postal, et le champ le dit. Un point sans
comté correspondant garde `population: null` ; il n'est ni zéro ni interpolé.

La France n'est pas répartie entre codes postaux : une commune de 20 000
habitants avec trois codes postaux produit **un** point communal portant les
trois codes, pas trois points de 20 000. Les contours IRIS et les revenus
Filosofi sont catalogués, pas encore importés.

## Catalogue complet

`services/starnet/agents/macroSources.js` contient les sources et leur statut :

- `ready` : un fichier ou une API est réellement lu par la couche ;
- `downloadable` : fichier public identifié, import explicite à faire ;
- `needs-adapter` : portail ou API sans connecteur testé ;
- `needs-account` / `licensed` : compte, abonnement ou conditions ;
- `research` : référentiel à vérifier avant jointure ;
- `reference` : référentiel géographique sans statistique.

Le catalogue comprend notamment :

- France : codes postaux La Poste, API Geo, population IRIS 2022, activité,
  logement, diplômes, Filosofi IRIS 2021, carroyage 200 m, contours IRIS IGN,
  fond postal Géoclip (ressource 2025 introuvable, ODbL, `needs-adapter`) ;
- Chine : portail NBS et statistiques de comté (`needs-adapter`), census county
  2020, GeoNames postal, divisions administratives, China Data Lab, China Data
  Online, WorldPop, GHSL, OSM postal.

Le catalogue est aussi visible dans **Intel → Sources**, famille
« Macro France / Chine ». Un statut `downloadable` ou `ready` ne signifie jamais
« importé ».

## Agent macro mondial — 24/7

`services/starnet/agents/macroWorld.js` prend le relais de la recherche manuelle. Il
tourne dans le processus serveur tant que Sextant est ouvert, avec un état
persistant dans `.gev/macro/world-state.json` :

- **couverture nationale** : la liste des pays et économies de la Banque
  mondiale (217 entrées, agrégats régionaux exclus) et huit indicateurs WDI
  (population, PIB, PIB/habitant, espérance de vie, urbanisation, 0–14 ans,
  65 ans et plus, internautes) ; chaque valeur garde son année et une valeur
  absente reste absente ;
- **découverte infranationale** : les portails du registre public
  [DataPortals.org](https://dataportals.org/) sont lus avec leur code pays ISO,
  puis les portails qui déclarent une API CKAN explicite sont interrogés (au
  plus quarante par passe, tous pays confondus) ; un jeu de données n'est retenu
  que si son titre ou sa description parle réellement de population, ménages,
  revenus, PIB, emploi ou démographie ;
- **aucun téléchargement de fichier** : l'agent enregistre un candidat avec sa
  licence, son URL et l'échelon qu'il annonce (`postal`, `iris`, `tract`,
  `county`, `municipal`, `province`, `grid` ou `unknown`), sans promouvoir le
  candidat en source importée ;
- **rythme** : premier passage après le démarrage, puis toutes les six heures
  (`GEV_MACRO_WORLD_INTERVAL_MS`). Un cycle est borné, tourne les termes de
  recherche et reprend après une coupure grâce aux curseurs persistés.

Le point de la couche pour un pays est placé à **la capitale** fournie par la
Banque mondiale (`positionBasis: capital`), pas à un centroïde inventé. Cela
n'indique pas une population localisée à la capitale : le point porte une valeur
nationale, et `granularity: country` le rappelle. Aucun pays ne reçoit une
population postale ou infranationale qui n'a pas été publiée.

Ce que l'agent ne fait pas : contourner un portail qui exige un compte, un
paywall ou une clé ; scraper un moteur de recherche ; télécharger en masse un
fichier dont la licence n'est pas vérifiée. Un candidat `reported` ou
`estimated` reste un candidat à examiner.

```text
GET  /api/macro/world/status   état de l'agent, couverture, sources candidates
GET  /api/macro/world/points   points pays (World Bank), filtres country/region/limit
POST /api/macro/world/run      un cycle borné (same-site)
```

## API

```text
GET  /api/macro/sources      catalogue + résumé
GET  /api/macro/status       état du cache, sans téléchargement
GET  /api/macro/coverage     construit le snapshot si nécessaire
GET  /api/macro/points       points ; filtres country, bbox=w,s,e,n, limit
GET  /api/macro/world/status état de l'agent mondial
GET  /api/macro/world/points points pays de la Banque mondiale
POST /api/macro/refresh      force un nouveau snapshot (same-site)
POST /api/macro/world/run    force un cycle de découverte (same-site)
```

Exemple :

```bash
curl -s 'http://127.0.0.1:3001/api/macro/coverage'
curl -s 'http://127.0.0.1:3001/api/macro/points?country=CN&limit=10'
```

## Ce qui reste à faire

1. Ajouter des adaptateurs DataPortals pour Socrata, ArcGIS et OpenDataSoft :
   aujourd'hui l'agent n'interroge que les API CKAN explicites. Les autres
   portails restent catalogués, pas importés.
2. Importer la population IRIS 2022 et les contours IRIS (49 386 entités WFS)
   pour remplacer le point communal par un point IRIS en France.
3. Importer Filosofi IRIS 2021 avec ses règles de secret statistique et de
   non-sommabilité.
4. Écrire un connecteur NBS testé (nouvelle API à UUID) avant de marquer le
   NBS `ready`.
5. Ajouter les indicateurs de production, consommation et emploi au niveau
   comté, sans les inventer au code postal.
6. Vérifier la licence et le fichier du fond postal Géoclip avant tout usage
   commercial ; ODbL impose le partage à l'identique.

## Tests

```bash
node --test services/starnet/agents/macroSources.test.mjs services/starnet/agents/macroData.test.mjs
node --test services/starnet/agents/macroWorld.test.mjs
node --test services/starnet/agents/sourceInventory.test.mjs
```
