# StarNet runtime — revue et moteur

Date : 2026-11-29. Cette note remplace l’idée que StarNet aurait besoin d’une
cité, de bureaux ou d’un étage pour fonctionner. Ce sont des **vues**. Le
runtime est une file de travail durable, un bail, et des plages horaires.

## 1. Constat

Le StarNet actuel porte cinq boucles indépendantes qui se réveillent chacune
avec son propre `setInterval` :

| Boucle | Fichier | Ce qu’elle possède |
| --- | --- | --- |
| collecte / enrichissement / exploration | `services/starnet/agents/runner.js` | trois timers, un état en mémoire, une file SQLite |
| factions | `services/starnet/agents/factions.js` | le timer des rôles pays |
| unités pays | `services/starnet/agents/countryArmy.js` | un second timer pays |
| équipes d’intégration | `services/starnet/agents/integrationArmy.js` | un timer d’équipes |
| quart de nuit | `services/starnet/agents/steward.js` | un timer de réparation |

À côté, `services/pipeline/worker.mjs` a son propre `sleep()` et son propre
curseur. Huit fichiers SQLite coexistent (billing, business, connections,
downloads, intel, micro-agents, platform, atlas). Et 84 000 lignes de
`services/starnet` construisent une cité, des bureaux, des étages et un
« chantier » qui ne sont pas nécessaires pour décider **quoi lancer, quand, et
par qui**.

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

- `services/runtime/db.mjs` — schéma, claim atomique, baux, reprise, statut.
- `services/runtime/shift.mjs` — fenêtres horaires, fuseaux, minuit.
- `services/runtime/harness.mjs` — adaptateurs `command`, `http`, `builtin`.
- `services/runtime/scheduler.mjs` — boucle unique, concurrence globale/équipe/harness.
- `services/runtime/cli.mjs` — `init`, `seed`, `status`, `enqueue`, `start`, `pause`, `resume`.
- `services/runtime/status.mjs` — lecture seule pour l’API, sans création de fichier.
- `services/runtime/harnesses/pipeline.mjs` — une étape pipeline comme job.
- `config/runtime.json` — trois harnesses, quatre équipes, quatre plages.
- `services/runtime/runtime.test.mjs` — 10 tests : bail, concurrence, famine
  des équipes hors plage, pause, re-seed, retry, bail expiré, minuit,
  adaptateur commande, tick réel.

Modifications :

- `services/starnet/server.mjs` : les read models (`city`, `crew`, `chantier`,
  `production`, `atlasCockpit`, `world`) et les providers sont chargés à la
  première requête qui en a besoin, plus au démarrage. `/health` ne paie plus
  le graphe des agents.
- `GET /api/starnet/runtime` : statut en lecture seule du plan de contrôle.
- `package.json` : commandes `runtime`, `runtime:seed`, `runtime:start`,
  `runtime:status`, `test:runtime`.

Aucune table publiée n’a été modifiée. Aucun job n’est seedé : `seed` crée des
définitions, pas du travail. Un job n’existe que lorsqu’un appelant réel
l’enqueue.

## 6. Migrer les anciennes boucles

L’ordre est important : on ne supprime un timer qu’après avoir prouvé que le
job équivalent tourne et écrit le même reçu.

1. **Collecte** : `runner.js` garde `runHarvestCycle`, `runEnrichCycle` et
   `runExploreCycle` comme fonctions ; leurs `setInterval` deviennent des jobs
   `starnet.harvest`, `starnet.enrich`, `starnet.explore` sur l’équipe
   `acquisition`. Le harness `builtin` appelle la fonction et renvoie son
   résultat.
2. **Factions / unités / intégration** : même découpage. Une faction n’est plus
   un bâtiment : c’est une équipe ou un rôle, avec une plage. Le timer disparaît.
3. **Quart de nuit** : `steward.js` devient un job `starnet.steward` sur
   l’équipe `integration`, avec une plage de nuit. Le ledger existant reste la
   preuve.
4. **Pipeline** : `worker.mjs` peut continuer à tourner pour compatibilité, mais
   l’équipe `source` lance déjà `pipeline-step` avec le même couple
   scan/read. Quand le reçu runtime est stable, le `sleep()` du worker est
   supprimé.
5. **Cité / bureaux / chantier** : ces modules restent des **vues en lecture**
   tant que l’UI les affiche. Ils ne sont plus importés au démarrage et ne
   décident plus de rien. La suppression physique peut suivre, module par
   module, quand plus aucun écran ne les lit.

Critère d’acceptation d’une migration : un job réel produit un `run` avec code
de sortie et sortie, l’ancien timer est supprimé, et le redémarrage du runtime
reprend le job sans double exécution.

## 7. Utiliser le runtime

```bash
node services/runtime/cli.mjs init
node services/runtime/cli.mjs seed
node services/runtime/cli.mjs status --json

# Un vrai job de cellule, exécuté seulement dans la plage de l'équipe
node services/runtime/cli.mjs enqueue \
  --team acquisition \
  --payload '{"agentId":"faction-fr-role-collecte"}'

# Une étape pipeline, sur l'équipe source
node services/runtime/cli.mjs enqueue --team source --kind pipeline.step

node services/runtime/cli.mjs start --concurrency 2
```

`start` est un processus normal : le watchdog existant peut le relancer. Un
redémarrage ne perd pas un job ; un bail expiré le remet en file.

## 8. Ce qui reste volontairement ouvert

- Le runtime n’a pas encore d’UI. Le CLI et `GET /api/starnet/runtime` suffisent
  pour l’exploiter et le prouver.
- Les anciens timers ne sont pas supprimés dans cette passe. Les supprimer sans
  migrer leurs reçus casserait la production ; la section 6 donne l’ordre.
- Le livre et l’atlas ne sont pas fusionnés. La séparation est un choix de
  sauvegarde et de verrouillage, pas un oubli.
- Aucun moteur externe n’est installé. Le contrat `claim/finish` est le point
  de remplacement si le besoin multi-machines arrive.
