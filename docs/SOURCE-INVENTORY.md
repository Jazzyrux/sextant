# Où sont toutes les sources

Cette page répond à la question « où est passée la source X ? ». L’inventaire
unifié vit dans `services/starnet/agents/sourceInventory.js` et rassemble les catalogues
existants sans les recopier : chaque entrée garde le fichier qui la possède, sa
licence, son mode d’accès, son endpoint et son statut.

## Chiffres actuels

| Famille                 |                        Nombre | Fichier source                          | Documentation                                        |
| ----------------------- | ----------------------------: | --------------------------------------- | ---------------------------------------------------- |
| Registres nationaux     |                            67 | `services/starnet/agents/worldRegisters.js`       | [WORLD-REGISTERS.md](WORLD-REGISTERS.md)             |
| Sources sans compte     |                            28 | `services/starnet/agents/keylessSources.js`       | [KEYLESS-SOURCES.md](KEYLESS-SOURCES.md)             |
| Sources à compte ou clé |                             9 | `services/starnet/agents/keylessSources.js`       | [KEYLESS-SOURCES.md](KEYLESS-SOURCES.md)             |
| Fichiers complets       | 35 (24 produits + 11 bloqués) | `services/starnet/agents/bulkDirectories.js`      | [BULK-DIRECTORIES.md](BULK-DIRECTORIES.md)           |
| Candidats de recherche  |                            42 | `services/starnet/agents/researchCandidates.js`   | [SOURCE-CANDIDATES.md](SOURCE-CANDIDATES.md)         |
| Découvertes CKAN        |                            11 | `.gev/discovery/scout-state.json`       | [SOURCE-DISCOVERY.md](SOURCE-DISCOVERY.md)           |
| Serveurs MCP            |                 catalogue persistant | `.gev/discovery/mcp-state.json`         | [MCP-DISCOVERY.md](MCP-DISCOVERY.md)                 |
| Extraction visuelle     |                  file durable | `.gev/discovery/visual-queue.json`      | [SOURCE-DISCOVERY.md](SOURCE-DISCOVERY.md)           |
| Systèmes d’entreprise   |                            71 | `services/starnet/agents/enterpriseConnectors.js` | [ENTERPRISE-CONNECTORS.md](ENTERPRISE-CONNECTORS.md) |
| Macro France / Chine    |                            20 | `services/starnet/agents/macroSources.js`         | [MACRO-SOURCES.md](MACRO-SOURCES.md)                 |
| BIM Revit (pont MCP)    |                             9 | `services/starnet/agents/revitSources.js`         | [REVIT-SOURCES.md](REVIT-SOURCES.md)                 |

Total : **284 entrées cataloguées** au dernier passage, plus les serveurs MCP
découverts, dont **71 connecteurs d’entreprise**, **54 connecteurs avec une
sonde de connexion réelle**, et **20 sources macro** (dont 3 réellement chargées
par la couche Macro Data). Ces nombres sont mesurés par l’API, pas écrits à la
main dans une plaquette. Les serveurs MCP sont des métadonnées candidates : ils
ne sont ni installés ni approuvés.

## Lire l’inventaire

```bash
# Tout, avec le fichier propriétaire et le statut de chaque entrée
curl -s localhost:3001/api/businesses/sources/inventory

# Seulement les systèmes d’entreprise
curl -s 'localhost:3001/api/businesses/sources/inventory?family=enterprise'

# L’état du recensement continu
curl -s localhost:3001/api/businesses/sources/census

# Un passage borné : six entrées publiques, sans compte
curl -s -X POST localhost:3001/api/businesses/sources/census/run \
  -H 'Content-Type: application/json' -d '{"limit":6}'
```

L’interface **Intel → Sources** affiche les familles, les statuts et le fichier
propriétaire. Le bouton « relancer la veille » exécute un passage de recensement.

Tout l’inventaire est aussi lisible et relançable **par MCP**, sans passer par
l’interface : `pipeline_inventory` (familles, statuts, fichier propriétaire,
`family`/`status`/`limit`) et `pipeline_reconnect` (`{"all": true}` pour sonder
tout l’inventaire, serveurs MCP et pont Revit compris). Le recensement complet
enregistre, pour chaque source interrogée, le nombre de lignes réellement reçues
(`health[id].records`) : une source qui n’a rien rendu n’est pas comptée comme
connectée.

## Ce que signifient les statuts

| Statut                          | Sens                                                                              |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `verified`                      | la source sans compte a répondu 200 à la date d’audit                             |
| `api-ready`                     | un registre open-api est catalogué ; la sonde peut encore échouer selon le réseau |
| `bulk-ready`                    | un fichier complet open-bulk est déclaré                                          |
| `downloadable`                  | un produit bulk a une route de téléchargement ; **il n’est pas encore importé**   |
| `probe-ok`                      | le candidat CKAN a répondu à la sonde                                             |
| `candidate`                     | découverte CKAN non validée                                                       |
| `visual-queued` / `visual-done` | tâche d’extraction visuelle en attente / terminée                                 |
| `visual-review`                 | page publique sans tableau HTML exploitable ; revue humaine requise               |
| `visual-blocked`                | robots, accès ou erreur réseau ; aucune donnée inventée                           |
| `needs-account`                 | compte, clé ou accord requis                                                      |
| `needs-config`                  | connecteur d’entreprise sans variables d’environnement                            |
| `needs-adapter`                 | descripteur présent mais driver/OAuth/SigV4 non installé                          |
| `licensed`                      | licence commerciale ou accord nécessaire                                          |
| `blocked`                       | produit bulk fermé ou payant                                                      |
| `search-only`                   | registre consultable à la main, pas de collecte en volume                         |
| `fragmented`                    | un registre par État/province/émirat                                              |
| `probe-failed`                  | la dernière sonde du recensement a échoué ; la fiche reste cataloguée             |
| `integrated`                    | déjà branché dans une couche de l’application                                     |
| `ready`                         | la source est effectivement lue par une couche (macro)                            |
| `reference`                     | référentiel géographique sans statistique (codes postaux La Poste)                |

## Le recensement continu

`services/starnet/agents/sourceCensus.js` tourne dans l’application toutes les 30 minutes,
avec un premier passage 15 secondes après le démarrage. Chaque passage :

1. prend six entrées publiques dans l’inventaire, en tournant ;
2. ignore les sources payantes, bloquées, à compte ou à clé ;
3. applique le garde-fou SSRF `assertPublicUrl` ;
4. fait une requête HEAD/GET bornée à 8 secondes ;
5. stocke le statut et la latence dans `.gev/sources/census.json`.

Il **ne télécharge pas** les fichiers complets, **ne crée pas de compte** et
**ne contourne pas** un paywall. Le téléchargement bulk reste
`node scripts/directories.mjs download …`, avec plafond et manifeste.

## Les sources « mentionnées hier »

Les 42 candidats de la recherche du 12 novembre sont maintenant dans
`researchCandidates.js`, pas seulement dans un tableau Markdown : sanctions,
marchés publics, propriété intellectuelle, mobilité, observation, imagerie.
Ils sont classés `integrated`, `ready`, `licensed` ou `research`. Un `ready`
n’est pas une promesse d’import : cela veut dire que la licence et l’accès
permettent de préparer le connecteur.

Les 11 candidats CKAN découverts par le scout restent dans
`.gev/discovery/scout-state.json` ; les sources visuelles dans la file visuelle.
Le prochain passage du scout les met à jour, et un candidat n’est jamais promu
automatiquement dans la base mère.

## Ce qui manque encore, sans le cacher

- **Volumes nationaux** : la base mère contient 31 167 912 fiches issues de
  27 sources (AU 9 425 723, JP 5 850 621, GB 5 711 779, SG 2 133 906, CO
  1 329 387, NO 1 296 236, FR 2 007 030, …). Le détail mesuré, recensé contre
  promu, champs renseignés et fraîcheur, vit dans `docs/DATASET-COVERAGE.md`.
  SIRENE y figure comme plafonnée à 2 000 000 de lignes, pas comme complète.
- **Sources sans ligne** : cinq produits du catalogue n’ont encore aucune fiche
  (section « Sources sans aucune ligne » du même rapport).
- **Licences** : un accès technique n’est pas une licence de revente. Les
  sources `licensed`, `blocked` et `research` restent hors du produit payant.
- **Identifiants d’entreprise** : le coffre admin chiffré peut fournir les
  accès ; sans jeton ou compte, un connecteur reste `needs-config` et n’est
  jamais marqué « connecté ».
- **Drivers SQL** : PostgreSQL (`pg`) et MySQL / MariaDB (`mysql2`) ont une
  sonde de connexion, mais aucune synchronisation de tables ; SQL Server, Oracle,
  MongoDB, Redshift et DuckDB restent des descripteurs. Une connexion réussie ne
  prouve pas qu’un schéma est lisible.
- **Coordonnées et chiffre d’affaires** : jamais inventés. Les heatmaps restent
  vides pour les lignes norvégiennes sans coordonnées publiées.

## Ajouter une source

1. L’ajouter au catalogue propriétaire (registre, keyless, bulk, recherche ou
   connecteur d’entreprise) avec licence, accès, endpoint et note.
2. Vérifier qu’elle apparaît dans `/api/businesses/sources/inventory`.
3. Lancer le test du catalogue concerné.
4. Si elle est téléchargeable, passer par `scripts/directories.mjs` et son
   manifeste ; ne pas copier un fichier de plusieurs centaines de Mo dans Git.
