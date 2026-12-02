# StarNet runtime — revue et moteur

Date : 2026-11-29. Cette note remplace l’idée que StarNet aurait besoin d’une
cité, de bureaux ou d’un étage pour fonctionner. Ce sont des **vues**. Le
runtime est une file de travail durable, un bail, et des plages horaires.

## 1. Constat

Le StarNet d’avant cette passe portait plusieurs boucles indépendantes qui se
réveillaient chacune avec son propre timer :

| Boucle | Fichier | Ce qu’elle possède |
| --- | --- | --- |
| collecte / enrichissement / exploration | `services/starnet/agents/runner.js` | trois timers, un état en mémoire, une file SQLite |
| factions | `services/starnet/agents/factions.js` | le timer des rôles pays |
| unités pays | `services/starnet/agents/countryArmy.js` | un second timer pays |
| équipes d’intégration | `services/starnet/agents/integrationArmy.js` | un timer d’équipes |
| quart de nuit | `services/starnet/agents/steward.js` | un timer de réparation |

À côté, `services/pipeline/worker.mjs` avait son propre `sleep()` et son propre
curseur. Huit fichiers SQLite coexistent (billing, business, connections,
downloads, intel, micro-agents, platform, atlas). Et 84 000 lignes de
`services/starnet` construisent une cité, des bureaux, des étages et un
« chantier » qui ne sont pas nécessaires pour décider **quoi lancer, quand, et
par qui**.

Depuis la consolidation, plus aucune de ces entrées de fond ne décide de son
propre démarrage : toutes sont derrière l’unique drapeau
`STARNET_LEGACY_LOOPS=1`, désactivé par défaut. La seule boucle qui reste est
celle du runtime.

Le démarrage du serveur importait en plus tout le graphe des providers
(`macro`, `businesses`, `intel`, `platform`, `admin`) avant la première requête.
`/health` payait donc des imports dont il n’avait pas besoin.

## 2. Ce que font les moteurs existants

Aucun moteur externe n’est gratuit en complexité. Le tableau ci-dessous donne
la vraie facture d’exploitation, pas la page marketing.

| Moteur | Modèle | Ce qu’il faut héberger | Pour StarNet |
| --- | --- | --- | --- |
| **Temporal** | workflows durables, activités, workers, namespaces | serveur (Frontend, History, Matching, Worker) + PostgreSQL/MySQL/Cassandra ; SQLite seulement pour le développement | Excellent si un jour plusieurs machines doivent survivre à des pannes. Beaucoup trop lourd pour un poste Windows et quelques runs concurrents. |
| **Restate** | fonctions durables, RPC, état, files | un binaire + stockage ; le serveur est sous BSL, les SDK MIT | Très bon candidat si le runtime devient un service multi-machines. Aujourd’hui, c’est une dépendance de plus à expliquer et à sauvegarder. |
| **Hatchet** | tâches et DAG durables, workers, UI | PostgreSQL (+ RabbitMQ optionnel) | Le compromis le plus crédible si le projet passe à Postgres. Pour un fichier SQLite local, il impose déjà un serveur de données. |
| **Windmill** | scripts/flows, schedules, workers, approval steps | PostgreSQL + workers, AGPLv3 | Bon pour des automatisations d’entreprise ; il faut réécrire les agents en scripts Windmill et accepter une plateforme de plus. |
| **DBOS** | bibliothèque de workflows durables | PostgreSQL | Très léger côté services, mais impose Postgres et un modèle de code différent. |
| **BullMQ / Graphile Worker** | file + retries + concurrence | Redis / PostgreSQL | Proche du besoin réel, mais ajoute un service et ne règle pas les plages horaires ni les baux sans code maison. |
| **Planificateur SQLite (choisi)** | table de jobs + bail + `BEGIN IMMEDIATE` | rien de plus que le fichier runtime | Tient dans le dépôt, démarre en quelques millisecondes, se sauvegarde avec le reste, et peut être remplacé plus tard derrière le même contrat. |

**Décision :** on garde SQLite pour le plan de contrôle. Le jour où le runtime
doit tourner sur plusieurs machines, le contrat `claim/finish` peut être
implémenté par Hatchet ou Restate sans changer les harnesses ni les équipes.

## 3. Le modèle

- **Harness** : un exécutant. Trois adaptateurs suffisent :
  - `command` : un binaire + des arguments (Freebuff, Codex, Claude Code, le CLI
    StarNet, un script Node) ; aucun shell, donc aucun problème de quoting.
  - `http` : un endpoint local (le harness StarNet 8787, un provider).
  - `builtin` : un module du dépôt (l’étape pipeline).
- **Équipe** : un nom, un harness, une concurrence maximale, une ou plusieurs
  **plages horaires**. Une équipe sans plage est 24/7.
- **Job** : une unité de travail avec une priorité, une date, un payload, un
  nombre de tentatives et un statut (`queued`, `running`, `done`, `failed`).
- **Run** : la tentative réelle, avec son bail, son code de sortie, sa sortie
  et son erreur. Un bail expiré remet le job en file et laisse la trace du run
  orphelin.
- **Pause** : `paused=1` sur l’équipe, ou simplement une plage fermée. Dans les
  deux cas, le store ne rend aucun job de cette équipe ; aucun timer ne tourne
  pour « attendre ».

Une plage qui traverse minuit (`20:00 → 08:00`) appartient au jour de début :
le mardi 07:00 fait encore partie du lundi. Les jours sont ISO (1 = lundi).

## 4. La base

`runtime.sqlite` est le **plan de contrôle** :

```
harnesses / teams / shifts / jobs / runs / events
```

Il ne contient pas les entreprises ni les couches atlas. Ce sont des **plans de
données** avec un autre cycle de vie :

| Fichier | Rôle | Pourquoi il reste séparé |
| --- | --- | --- |
| `.gev/runtime/runtime.sqlite` | équipes, jobs, baux, reçus | petit, sauvegardable, ouvrable en lecture seule par l’API |
| `.gev/business.sqlite` | livre d’entreprises | 13 M+ lignes, import CNPJ en cours, ne doit pas être verrouillé par un tick |
| `.gev/pipeline/atlas.sqlite` | couches spatiales | 176 Mo, lectures analytiques, index propres |

Fusionner physiquement ces trois fichiers maintenant ferait gagner un `ATTACH`
et ferait perdre la possibilité de sauvegarder le plan de contrôle sans copier
le livre. La règle est donc : **un seul plan de contrôle, des plans de données
séparés**. Le registre de sources (URL, licence, état de la dernière lecture)
est la prochaine unification ; il appartient au plan de contrôle, pas au livre.
La migration vers un fichier unique reste possible plus tard, avec une copie
et non un `VACUUM` à l’aveugle.

## 5. Ce qui a changé

Nouveaux fichiers :

- `services/starnet/runtime/db.mjs` — schéma, claim atomique, baux, reprise, statut.
- `services/starnet/runtime/shift.mjs` — fenêtres horaires, fuseaux, minuit.
- `services/starnet/runtime/harness.mjs` — adaptateurs `command`, `http`, `builtin`.
- `services/starnet/runtime/scheduler.mjs` — boucle unique, concurrence globale/équipe/harness.
- `services/starnet/runtime/cli.mjs` — `init`, `seed`, `status`, `enqueue`, `start`, `pause`, `resume`.
- `services/starnet/runtime/status.mjs` — lecture seule pour l’API, sans création de fichier.
- `services/starnet/runtime/harnesses/pipeline.mjs` — une étape pipeline comme job.
- `config/runtime.json` — trois harnesses, quatre équipes, quatre plages.
- `services/starnet/runtime/runtime.test.mjs` — 10 tests : bail, concurrence, famine
  des équipes hors plage, pause, re-seed, retry, bail expiré, minuit,
  adaptateur commande, tick réel.

Modifications :

- `services/starnet/server.mjs` : les read models (`city`, `crew`, `chantier`,
  `production`, `atlasCockpit`, `world`) et les providers sont chargés à la
  première requête qui en a besoin, plus au démarrage. `/health` ne paie plus
  le graphe des agents ; `STARNET_BOOT_PROVIDERS=0` garde le processus
  strictement API.
- `GET /api/starnet/runtime` : statut en lecture seule du plan de contrôle.
- Tous les `start*` de fond de StarNet (`runner`, `factions`, `countryArmy`,
  `integrationArmy`, `steward`, `countryAcquisitionArmy`, `macroWorld`,
  `datasetCatalog`, `mcpDiscovery`, `mcpTokenAgent`, `sourceCensus`,
  `censusCorps`, `xpSync`, scout/swarm/micro) retournent un statut inactif
  sans poser de timer quand `STARNET_LEGACY_LOOPS` n’est pas `1`.
- `services/pipeline/server.mjs` et `worker.mjs` : le worker pipeline ne
  démarre plus par défaut ; son `sleep()` reste accessible derrière le même
  drapeau legacy, et le job `pipeline.step` du runtime le remplace.
- Les appels internes du pipeline à StarNet ne s’annoncent plus comme un
  navigateur (`Origin`/`Sec-Fetch-Site`) : le gate same-site les refusait, ce
  qui faisait échouer le worker historique. Un outil local n’a pas d’Origin.
- `package.json` : commandes `runtime`, `runtime:seed`, `runtime:start`,
  `runtime:status`, `test:runtime`.

Aucune table publiée n’a été modifiée. Aucun job n’est seedé : `seed` crée des
définitions, pas du travail. Un job n’existe que lorsqu’un appelant réel
l’enqueue.

## 6. État des anciennes boucles

Toutes les entrées de fond sont **inactives par défaut**. Aucune n’est
supprimée du code : leur logique reste appelable, mais leur timer n’est posé
que si `STARNET_LEGACY_LOOPS=1`. C’est le seul drapeau legacy ; les anciens
`GEV_*` restent des sous-contrôles, pas des interrupteurs de démarrage.

| Module | Entrée | État par défaut |
| --- | --- | --- |
| `agents/runner.js` | `start()` (collecte, enrichissement, exploration) | inactif |
| `agents/factions.js` | `startFactionUltron()` | inactif |
| `agents/countryArmy.js` | `startCountryArmy()` | inactif |
| `agents/integrationArmy.js` | `startIntegrationArmy()` | inactif |
| `agents/steward.js` | `startSteward()` | inactif |
| `agents/countryAcquisitionArmy.js` | `startCountryAcquisitionArmy()` | inactif |
| `agents/macroWorld.js` | `startMacroWorldAgent()` | inactif |
| `agents/datasetCatalog.js` | `startDatasetCatalogAgent()` | inactif (double contrôle `GEV_DATASET_CATALOG=1`) |
| `agents/mcpDiscovery.js` | `startMcpDiscovery()` | inactif |
| `agents/mcpTokenAgent.js` | `startMcpTokenAgent()` | inactif |
| `agents/sourceCensus.js` | `startSourceCensus()` | inactif |
| `agents/censusCorps.js` | `startCensusCorps()` | inactif |
| `agents/xpSync.js` | `startProductionXpSync()` | inactif |
| `providers/businesses.js` | scout, swarm, source watch, micro | inactifs |
| `services/pipeline/server.mjs` | `WORKER` / `startWorker()` | inactif |
| `services/pipeline/worker.mjs` | boucle `sleep()` | inactif |

Le heartbeat de `stateLock.js` n’est pas un ordonnanceur : il ne décide pas
quand un travail démarre, il garde un bail déjà pris. Les `setTimeout` de
`ckan`, `censusImporters`, `admin-connections` et des clients HTTP sont des
timeouts ou des retries dans une requête, pas des boucles de fond. Le refresh
de `services/pipeline/static/app.js` est un poll d’interface, pas un agent.

**Critère de suppression du drapeau** : chaque entrée du tableau doit avoir un
job runtime qui a produit au moins un `run` `succeeded` sur une vraie plage,
avec le même reçu que l’ancien timer ; puis une fenêtre de sept jours sans
`STARNET_LEGACY_LOOPS` doit montrer aucun trou de production et aucun job
runtime bloqué. Tant que ce n’est pas vrai, le drapeau reste — mais il est
fermé par défaut.

## 7. Utiliser le runtime

```bash
node services/starnet/runtime/cli.mjs init
node services/starnet/runtime/cli.mjs seed
node services/starnet/runtime/cli.mjs status --json

# Un vrai job de cellule, exécuté seulement dans la plage de l'équipe
node services/starnet/runtime/cli.mjs enqueue \
  --team acquisition \
  --payload '{"agentId":"faction-fr-role-collecte"}'

# Une étape pipeline, sur l'équipe source
node services/starnet/runtime/cli.mjs enqueue --team source --kind pipeline.step

node services/starnet/runtime/cli.mjs start --concurrency 2

# Preuve bornée : attend la fin du harness avant de rendre la main
node services/starnet/runtime/cli.mjs start --once --concurrency 1
```

`start --once` attend désormais le harness (jusqu’à son timeout) au lieu de
rendre la main après 30 s. Un job pipeline réel s’exécute avec :

```bash
JOB=$(node services/starnet/runtime/cli.mjs enqueue --team source --kind pipeline.step \
  --payload '{"starnetUrl":"http://127.0.0.1:4180","pages":1,"datasets":1}')
node services/starnet/runtime/cli.mjs start --once --concurrency 1
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('.gev/runtime/runtime.sqlite');console.log(db.prepare('select status,exit_code,output,error from runs where job_id=?').get(process.argv[1]))" "$JOB"
```

Le reçu est dans `runs` : `status`, `exit_code`, `output` (sortie JSON du
harness), `error` et les dates. Le job correspondant passe à `done`. Un
redémarrage ne perd pas un job ; un bail expiré le remet en file.

## 8. Ce qui reste volontairement ouvert

- Le runtime n’a pas d’UI. Le CLI et `GET /api/starnet/runtime` suffisent pour
  l’exploiter et le prouver.
- Le runtime ne crée pas de travail tout seul : `start` claim et exécute, mais
  un appelant doit enqueuer. Il n’y a donc pas de récurrence cachée ; c’est
  volontaire tant que l’opérationnel est en pause. Un watchdog peut relancer
  `start`, pas inventer des jobs.
- Les anciens timers existent encore derrière `STARNET_LEGACY_LOOPS=1`. Ils ne
  sont pas supprimés tant que le job runtime équivalent n’a pas produit le même
  reçu sur une plage réelle ; le critère est en section 6.
- Le livre et l’atlas ne sont pas fusionnés. La séparation est un choix de
  sauvegarde et de verrouillage, pas un oubli.
- Aucun moteur externe n’est installé. Le contrat `claim/finish` est le point
  de remplacement si le besoin multi-machines arrive.
