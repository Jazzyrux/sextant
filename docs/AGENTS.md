# Les bureaux StarNet

Les agents ne sont plus une pile de modules : ils sont rangés par **bureau**.
Les armées prennent le terrain, la source entre les données, le quart de nuit
améliore l’app, et les bureaux marketing, analyses et commerce sont déclarés
avant d’être staffés. Le registre exécutable est
`services/starnet/core/offices.js` ; l’idéologie et les routes sont décrites
dans [`STARNET.md`](STARNET.md) et `services/README.md`.

Sous cette organisation, Sextant garde la séparation entre le **recensement
global** et le **travail micro de chaque compte** : c’est une barrière de
données, pas seulement une étiquette dans l’UI.

## Niveau 1 — plateforme (propriétaire)

Le niveau 1 est le seul à écrire la base mère :

- `harvest` : file durable secteur × lieu × registre ;
- `enrich` : complète les fiches depuis les sources publiques ;
- `swarm` : plusieurs couloirs d’enrichissement sur la même file ;
- `registerScout` : sonde les registres pays par pays ;
- `sourceScout` : cherche de nouvelles sources CKAN et ne promeut rien
  automatiquement ;
- `macro` : télécharge trois sources macro publiques (communes françaises,
  comtés chinois, codes postaux GeoNames), les joint sans interpolation et
  alimente la couche **Macro Data** ; le catalogue IRIS/FiLoSoFi/NBS reste
  explicite et non importé ;
- `macroWorld` : couvre les 217 pays et économies de la Banque mondiale avec
  huit indicateurs nationaux et découvre, en continu et sans téléchargement,
  des sources infranationales dans les portails CKAN de DataPortals.org. Il
  tourne dans le serveur, persiste ses curseurs et ne promeut jamais un
  candidat sans vérification de licence ;
- `countryArmy` : l’état-major du recensement d’entreprises. Il construit une
  **unité par pays/économie** (218 unités, dont les 217 pays de la Banque
  mondiale) avec quatre rôles tracés séparément : `census` (OSM et registre au
  point officiel de la capitale), `quantitative` (effectifs, revenus),
  `qualitative` (description, produits, services, dirigeant) et `sources`
  (annuaire/registre du pays). Toutes les 5 minutes, il choisit les unités qui
  ont attendu le plus longtemps, sème des tâches bornées, exécute un passage
  harvest et enrichissement **filtré par pays**, sonde le registre du pays,
  puis persiste son état dans `.gev/agents/country-army.json`. Une unité sans
  coordonnée officielle de capitale reste listée mais ne reçoit aucune tâche
  spatiale ; aucun point ni aucune entreprise n’est inventé.
- `integrationArmy` : l’armée d’intégration, séparée du recensement et du
  macro. Elle possède **une équipe par pays** (plus `GLOBAL` pour les sources
  transfrontalières), avec uniquement les rôles `veille-sources`,
  `revue-licence`, `constructeur-connecteur` et `contrôle-qualité`. Elle reçoit
  automatiquement les candidats MCP et les autres sources de l’inventaire,
  les affecte au pays, les déduplique et les fait passer de `queued` à
  `reviewing` puis `needs-connector`. Elle n’installe, n’approuve et n’ajoute
  jamais un serveur par elle-même ; voir [INTEGRATION-ARMY.md](INTEGRATION-ARMY.md).

Contrôle owner uniquement :

| Route                                      | Effet                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `GET /api/businesses/platform`             | état du recensement, de la file, des scouts, de la file visuelle et de la meute           |
| `POST /api/businesses/platform` `{action}` | `start`, `stop`, `harvest`, `enrich`, `scout`, `swarm-start`, `swarm-stop`, `swarm-cycle` |
| `GET /api/businesses/army`                | état de l’armée : unités, pays visités, couverture census/quanti/quali, sources |
| `POST /api/businesses/army` `{action}`    | `start`, `stop`, `cycle` (option `country`, `limit`)                              |
| `GET /api/businesses/sources/visual`       | file des sources visuelles, statuts et raisons                                            |
| `POST /api/businesses/sources/visual/run`  | traite jusqu'à 10 tâches visuelles en attente                                             |
| `GET /api/businesses/sources/inventory`    | inventaire unifié : registres, keyless, bulk, recherche, visuel, connecteurs              |
| `GET /api/businesses/integration`          | résumé des équipes d’intégration par pays                                                  |
| `GET /api/businesses/integration/team`     | détail en lecture seule d’une équipe (`?country=FR`)                                      |
| `GET /api/businesses/sources/census`       | état du recensement continu des sources publiques                                         |
| `POST /api/businesses/sources/census/run`  | sonde un lot borné de sources publiques, sans compte ni téléchargement                    |
| `GET /api/macro/coverage`                  | état de la couche macro France/Chine et des sources chargées                              |
| `GET /api/macro/points`                    | points macro, avec `populationBasis` et `positionBasis`                                   |
| `GET /api/macro/world/status`              | état de l'agent macro mondial et couverture des pays                                      |
| `GET /api/macro/world/points`              | points pays de la Banque mondiale, avec année et base de position                         |
| `POST /api/macro/refresh`                  | force un nouveau snapshot macro (same-site)                                               |
| `POST /api/macro/world/run`                | force un cycle borné de découverte mondiale (same-site)                                   |

`GET /api/businesses/platform` répond **403** sans `GEV_OWNER_ACCESS=1`.
Le démarrage explicite du niveau 1 ignore `GEV_BUSINESS_AGENTS=0` : le propriétaire
qui clique « démarrer » demande vraiment le démarrage.

## Niveau 2 — agents micro du compte

Un agent micro est une **veille**, pas un second collecteur. Il :

1. lit la base mère avec `globalStore.search` (aucune méthode d’écriture) ;
2. applique un brief : secteur, pays, ville, mot-clé, effectif, contact, site ;
3. classe les correspondances avec un score déterministe ;
4. écrit ses pistes, ses statuts et son historique dans `.gev/micro-agents.sqlite`.

Chaque ligne est filtrée par `account`. Un identifiant d’agent deviné ne permet
ni de le lire, ni de le lancer, ni de le modifier, ni de le supprimer depuis un
autre compte. Un agent ne peut pas écrire dans `companies`.

### Cycle de vie

- statut `active` ou `paused` ;
- intervalle de 15 à 1440 minutes ;
- premier passage immédiat, puis le planificateur de l’application passe toutes
  les 60 secondes et exécute les agents dus ;
- une piste garde son statut de suivi : `new`, `contacted`, `qualified`, `won`,
  `dismissed`.

### Limites par plan

| Plan                      | Agents micro |
| ------------------------- | -----------: |
| Démo                      |            1 |
| Solo                      |            3 |
| Business                  |           10 |
| Scale                     |           30 |
| Propriétaire / Entreprise |     fair use |

La limite est vérifiée à la création. Les pistes sont plafonnées à 100 par
passage et 100 par agent.

### API du compte

| Route                                      | Effet                                           |
| ------------------------------------------ | ----------------------------------------------- |
| `GET /api/businesses/agents`               | agents, pistes, runs, plan et limites du compte |
| `POST /api/businesses/agents`              | crée un agent `{name, brief, intervalMinutes}`  |
| `POST /api/businesses/agents/:id/run`      | exécute un passage maintenant                   |
| `POST /api/businesses/agents/:id/pause`    | met en pause                                    |
| `POST /api/businesses/agents/:id/resume`   | réactive                                        |
| `DELETE /api/businesses/agents/:id`        | supprime l’agent et son espace de pistes        |
| `POST /api/businesses/agents/findings/:id` | change le statut d’une piste                    |

Un brief sans critère est refusé : « toutes les entreprises » ne doit pas
devenir un export complet accidentel.

## Identité et multi-tenant

Le runtime est déjà multi-compte : toutes les tables et toutes les requêtes
prennent `account`. Dans cette version, le compte courant vient de
`GEV_ACCOUNT_ID` / du compte de facturation du processus. Il n’y a pas encore
d’inscription ni de session utilisateur : un déploiement hébergé doit ajouter
l’authentification avant d’exposer plusieurs comptes sur la même instance.
Sans cette couche, ne pas prétendre que le produit est multi-utilisateur public.

## UI

L’onglet **Agents** du panneau BI montre :

- le niveau 1 uniquement au propriétaire : total recensé, cycles harvest/enrich,
  candidats de veille, boutons de contrôle ;
- l’armée par pays : unités, pays visités, couverture recensement, quantitatif,
  qualitatif et sources, boutons de démarrage/cycle/arrêt ;
- le niveau 2 : jauge du plan, formulaire de brief, liste des agents, bouton
  `Lancer`, pause/reprise, suppression ;
- les pistes classées avec leur raison et leur statut de suivi.

## Vérification

```bash
node --test services/starnet/agents/micro.test.mjs services/starnet/agents/countryArmy.test.mjs services/starnet/agents/store.test.mjs
npm run i18n
npm run build
```

Les tests couvrent l’isolation entre comptes, le classement déterministe,
l’idempotence d’un run, les limites de plan et le statut des pistes.
