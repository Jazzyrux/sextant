# ATLAS / StarNet — mémoire opérationnelle

**Snapshot : 26 novembre 2026, 09:37 UTC.** Les chiffres ci-dessous sont ceux que les API et la station live ont réellement renvoyés à cette heure-là. Ils vieillissent : avant toute action, relire l’API ou le fichier nommé, et dater ce qui est affirmé.

## 1. Ce qu’est le projet

- **ATLAS** est le nom du projet ; **Sextant** est le carnet et l’application ; **StarNet** est l’interface de station et l’armée d’agents qui exploite le carnet.
- Le dossier de conception s’intitule *ATLAS — Infrastructure de coordination du monde réel*, préparé pour Jules Riva le 25 novembre 2026. C’est une **proposition de conception**, pas un constat de déploiement. Les phases, budgets et interfaces décrits doivent être raccordés à l’environnement réel avant d’être déclarés livrés.
- Le produit visé relie des lieux, des entreprises, des ressources, des besoins et des droits d’action ; il calcule des conditions de faisabilité, organise des engagements et conserve la mémoire des résultats et des écarts.
- La règle de vérité du projet : une donnée absente reste absente (`null` / « — ») ; un chiffre, une source ou un résultat ne s’invente jamais. Un fichier présent ne prouve pas qu’une fonctionnalité est livrée.

## 2. Environnement et points d’entrée

| Élément | Valeur |
|---|---|
| Dossier projet | `C:\sextant` |
| StarNet (harness / station) | `http://127.0.0.1:8787/` |
| Dashboard production | `http://127.0.0.1:8787/production.html` |
| API StarNet | `http://127.0.0.1:4180` |
| Sextant | `http://127.0.0.1:4173/` |
| Projet ATLAS dans le rail PROJETS | `C:\sextant`, libellé **ATLAS**, approuvé (`blessed: true`) |
| Dossier source | `docs/ATLAS-STARNET-DOSSIER.txt` — six volumes, 114 pages réelles |
| PDF reconstruit | `docs/ATLAS-STARNET-DOSSIER.pdf` — rendu fidèle du texte source ; l’original nommé `ATLAS_STARNET_Dossier_complet 1.pdf` n’est **pas** présent dans le dépôt |
| Mémoire complète | ce fichier |

Le fichier `data/starnet/roadmap.json` porte la feuille de route ; son champ `source.pdf` nomme un PDF absent du dépôt. Le champ `source.text` pointe vers le dossier réel. Ne pas prétendre avoir lu un PDF qui n’existe pas.

## 3. Architecture des agents et des factions

- Une **faction** n’est pas un agent unique : c’est une cellule pays composée d’un chef de cellule, de neuf rôles métier persistés, d’une unité pays quand elle existe, d’une équipe d’intégration et de ses rôles.
- Les neuf rôles métier sont : `veille`, `recensement`, `collecte`, `enrichissement`, `juridictions`, `sources`, `macro`, `controle`, `connecteurs`.
- Les rôles d’intégration incluent : `veille-sources`, `revue-licence`, `constructeur-connecteur`, `controle-qualite`, `agent-smith`, `skill-smith`, `soul-smith`, `revue-creation`.
- Le quart de nuit comporte dix rôles : archiviste, forgeron, mécanicien, programmeur, bâtisseur, vérificateur, cartographe, dresseur, sentinelle, greffier.
- Les chefs de faction sont les orchestrateurs d’étage. L’armée pays est leur infanterie ; elle ne doit pas être confondue avec un collecteur global.
- Les agents physiques vivent dans une station à étages. Les immeubles sont : **ACCUEIL**, **PAYS**, **SUPPORT** (EU, FORGE, GLOBAL, NUIT), **SERVICES**, **FORUMS A–D**, **CŒURS** (JARVIS, ULTRON).
- Un agent sans bureau physique ne peut pas prendre le travail de l’étage. Le poste est un meuble `prop` lié par `agentId` ; le siège doit être dans la salle de son rôle.

## 4. État mesuré au snapshot

### 4.1 Production (API `/api/starnet/production`)

| Mesure | Valeur |
|---|---|
| Pays | 220 |
| Étages | 230 |
| Salles | 3 660 |
| Agents (rollup production) | 3 534 |
| Orchestrateurs | 224 / 224 |
| Orchestrateurs en travail | 3 |
| Portes scellées / situation | 18 |
| Étages actifs | 216 |
| Fiches au carnet | 451 792 |
| Fiches enrichies | 62 503 |
| Fiches en attente | 289 267 |
| Runs | 124 (119 terminés, 0 échoué) |
| Tâches terminées | 17 |
| Livrables tracés | 18 |
| Travail mesuré | 134 |
| Dernier run | 2026-11-26T09:37:05.082Z |

### 4.2 Factions (API `/api/starnet/factions`)

- 220 factions, 220 correspondances, 220 affichées, source `.gev/agents/factions.json`, arrêté à `2026-11-26T09:37:01.422Z`.
- Afghanistan (AF) : cycle 13, 2 reprises, dernier passage `2026-11-26T09:15:39.298Z`, 9 rôles, **6 en travail**, **0 bloqué**.
  - `collecte` : ok, 2 tentatives, dernier résultat « armée pays : 13 fiche(s) au carnet · récolte en file ».
  - `controle` : ok, 13 fiches, 13 localisées, 12 enrichies.
  - `enrichissement` : **open**, dernier résultat « file d’enrichissement en pause ».
  - `recensement` : **open**, « dû au prochain cycle recensement — en attente ».
  - `sources` : **open**, « aucun candidat d’intégration ».
  - `veille`, `juridictions`, `macro`, `connecteurs` : ok avec résultats datés.
- Ne pas transformer « open » ou « en attente » en succès. Un rôle ouvert est un travail à faire ou un blocage à nommer.

### 4.3 Armée pays (API `/api/businesses/army`)

- `running: true`, démarrée à `2026-11-26T09:14:59.028Z`, intervalle 300 000 ms, 207 passages, dernier à `2026-11-26T09:35:25.599Z`, prochain à `09:40:25.599Z`.
- 218 unités, 218 visitées, 182 dues, 217 avec carnet, 22 avec lecture quantitative, 215 avec lecture qualitative, 211 avec rôle recensement, 67 avec rôle sources.
- L’unité pays est l’armée des factions. Le collecteur global peut être occupé ; une récolte `skipped` n’est pas une récolte faite.

### 4.4 Station live StarNet (page 8787)

- `App.crewCount()` : **2 226 agents** au moment du snapshot. Après l’ajout du conseil ATLAS, la station live et le roster sont passés à **2 247 agents** (détail en section 12).
- 23 641 meubles, 8 231 salles, niveau actif initial 0 (ACCUEIL).
- **Écart à ne pas masquer** : le rollup production compte 3 534 agents, la station live en expose 2 226. Les deux lectures ne mesurent pas le même périmètre (roster/rollup contre station chargée). Ne pas utiliser l’un pour prouver l’autre ; nommer la source et l’heure.

## 5. Sources de vérité et lectures utiles

| Besoin | Source |
|---|---|
| Vue production, étages, runs | `GET /api/starnet/production` |
| Factions, rôles, statuts | `GET /api/starnet/factions` |
| Armée pays, unités | `GET /api/businesses/army` |
| Feuille de route | `GET /api/starnet/roadmap`, `data/starnet/roadmap.json` |
| État des factions | `.gev/agents/factions.json` |
| Unités pays | `.gev/agents/country-army.json` |
| Équipes d’intégration | `.gev/agents/integration-army.json` |
| Quart de nuit | `.gev/steward/state.json` |
| Dossier projet | `docs/ATLAS-STARNET-DOSSIER.txt` |
| PDF reconstruit | `docs/ATLAS-STARNET-DOSSIER.pdf` |
| Dashboard agents en cours | `starnet-harness/frontend/production.html` |
| Rail projets / alias ATLAS | `starnet-harness/frontend/app/projects.js` |

Le dossier est long (303 Ko, 114 pages) : le lire par pages ou par recherche, pas en entier à chaque passage. Le PDF est un rendu du même texte ; le texte reste la source lisible par les outils.

## 6. Ce qui a été fait récemment (contexte historique)

- Le panneau CREW de la station ne peint plus les 2 226 agents sur chaque étage : il est filtré par l’étage actif (`starnet-harness/frontend/app/stationui.js`).
- Vérification en direct : niveau 1 = 10 lignes AF uniquement ; niveau 2 = 10 lignes AL uniquement ; 2 226 agents, 2 226 docks, 0 agent multi-étages, 225 étages peuplés.
- L’armée des factions est démarrée avec `startCountryArmy` dans `services/starnet/providers/businesses.js`, en plus de l’armée d’acquisition.
- La collecte/l’enrichissement des factions lisent l’état de l’unité pays (`readCountryArmyState`) au lieu du collecteur global (`services/starnet/agents/factions.js`).
- Un `cycle`/`wake` manuel avec un pays attend le cycle actif puis exécute le pays, au lieu d’être jeté avec `cycle-running`.
- La tâche hors-armée `osm:retail:Kabul` a été supprimée de `.gev/business.sqlite`.
- Unité AF : 13 fiches, 12 enrichies, `lastHarvest: skipped` (collecteur occupé), `lastEnrich: ran`.
- Tests factions : 9/9 ; `node --check` OK sur `factions.js` et `businesses.js`.
- Le dashboard `production.html` a une section **Agents en cours** : orchestrateurs mesurés `working` ou porte scellée `situation`, avec pays, runs et dernier passage. Au dernier contrôle : 3 en travail, 17 en situation, 20 cartes.
- Le projet `C:\sextant` a été approuvé dans le rail PROJETS (`POST /api/projects/bless`), et `projects.js` affiche **ATLAS** pour ce dossier. Le rail a été vérifié : `ATLAS · C:\sextant`.
- Sextant répond sur `4173` (HTTP 200).
- Aucun PDF original n’a été trouvé dans le dépôt ; le dossier texte est la source réelle. Le PDF reconstruit est généré depuis ce texte.

## 7. Problèmes connus et dettes

1. **Écart 3 534 / 2 226** entre le rollup production et la station live. À expliquer par le périmètre, jamais à masquer.
2. **AF** : les rôles `enrichissement`, `recensement` et `sources` sont ouverts ; la file d’enrichissement est en pause. La ligne de collecte est à jour, mais elle ne doit pas être lue comme « tout est fait ».
3. **Collecteur global souvent occupé** : une récolte de faction peut être `skipped`. Ce n’est pas un échec de l’unité pays ; le dire.
4. **Cycle automatique lent** : les appels réseau prennent du temps ; un réveil manuel attend le cycle actif. Ne pas relancer en boucle.
5. **`/api/projects`** exige le jeton de session ; un `curl` nu renvoie `forbidden token`. Le navigateur StarNet a le jeton. Ne pas l’écrire dans un fichier ou un prompt.
6. **PDF original absent** : le champ `source.pdf` de `data/starnet/roadmap.json` nomme `ATLAS_STARNET_Dossier_complet 1.pdf`, introuvable dans le dépôt. Le PDF reconstruit ne remplace pas l’original.
7. **Le dossier est une proposition** : P0 inventaire est `live` ; les autres phases restent `ready`/`planned` tant qu’une preuve mesurée ne les a pas validées.

## 8. Règles d’action pour les agents

1. **Lire avant d’agir** : état live, fichier source, ou API. Nommer la source et l’heure.
2. **Une action bornée par passage** : un pays, un rôle, un blocage, une vérification. Pas de balayage massif non demandé.
3. **Ne jamais inventer** : ni fiche, ni source, ni chiffre, ni statut. Une absence est une information.
4. **Ne pas confondre** : déclaration, disponibilité, faisabilité, engagement, preuve, résultat. Un rôle « open » n’est pas un succès.
5. **Ne pas s’attribuer le travail d’un autre** : le chef de faction coordonne ; les rôles produisent ; l’unité pays prend le terrain.
6. **Ne pas modifier les états à la main** pour « réparer » un affichage. Passer par les fonctions et les routes prévues ; consigner la preuve.
7. **Consentement** : toute action destructive, tout élargissement d’accès, tout envoi externe ou toute dépense demande l’accord du propriétaire.
8. **Secrets** : jamais de jeton, clé ou mot de passe dans un prompt, un journal, un fichier du projet ou une réponse.
9. **Rapport** : ce qui a été mesuré, ce qui a été fait, ce qui reste, ce qui a échoué. Un plan sans livrable n’est pas un résultat.
10. **Escalade** : si un rôle est bloqué, nommer la cause, la source et la prochaine vérification ; ne pas relancer à l’aveugle.

## 9. Mandat des agents d’écosystème

Les agents ajoutés à StarNet le 26 novembre 2026 forment un **conseil d’écosystème** : ils ne remplacent ni les chefs de faction, ni les neuf rôles métier, ni l’unité pays, ni le quart de nuit. Ils couvrent les fonctions transverses que le roster ne portait pas :

- orchestrer et cartographier l’écosystème ;
- tenir les données, les standards, l’intégration et la mémoire ;
- garantir la fiabilité, l’observabilité, la sécurité et la réponse aux incidents ;
- évaluer indépendamment les résultats et les risques ;
- tenir la gouvernance, les licences, la finance et les partenariats ;
- porter le produit, l’expérience des agents, la communauté et la communication.

Chaque agent reçoit ce briefing, le dossier et la mémoire. Il doit d’abord lire l’état réel, puis proposer **une** action bornée et la prouver. La liste nominative et les salles sont en section 12.

## 10. Références externes ayant guidé les rôles

Ces sources ne prouvent pas que StarNet fait ce qu’elles décrivent ; elles justifient la séparation des rôles et les garde-fous.

- Anthropic, *How we built our multi-agent research system* (orchestrateur + sous-agents, mémoire, agent de citation) : https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, *Building effective agents* (workflow orchestrator-workers) : https://www.anthropic.com/research/building-effective-agents
- Microsoft Learn, *Agentic Application Patterns* (orchestrator-workers) : https://learn.microsoft.com/en-us/azure/durable-task/sdks/durable-agents-patterns
- *Designing Intelligent Enterprise Agents: A Capability-Aligned Multi-Agent Architecture* (capacité, autorité, outils, mémoire, évaluation, propriétaire) : https://arxiv.org/html/2605.08258
- *AI Agent Systems: Architectures, Applications, and Evaluation* (planner/executor/reviewer, permissions, observabilité) : https://arxiv.org/html/2601.01743
- *Beyond Frameworks: Unpacking Collaboration Strategies in Multi-Agent Systems* (gouvernance centralisée, contrôle de participation, gestion du contexte) : https://aclanthology.org/2025.acl-long.1037.pdf
- *Multi-Agent Collaboration via Evolving Orchestration* (PlannerAgent, CriticAgent, ReflectAgent) : https://proceedings.neurips.cc/paper_files/paper/2025/file/f1320d2e2842169c6fc89dcbd80e94d0-Paper-Conference.pdf
- *The Orchestration of Multi-Agent Systems: Architectures, Protocols, and Enterprise Adoption* (agents de support, supervision, santé du système) : https://arxiv.org/html/2601.13671

## 11. Limites de cette mémoire

- Ce fichier est un **snapshot daté**, pas une vérité permanente. Les compteurs, statuts et fichiers changent.
- Il ne contient pas les secrets, les jetons, les clés ni les données privées des clients.
- Il ne remplace pas la lecture du dossier de 114 pages ni des fichiers d’état.
- Il ne prétend pas que les agents ajoutés ont déjà produit un résultat : leur premier passage reste à mesurer.
- Si une information manque ici, elle doit être cherchée à sa source ou déclarée absente — jamais complétée par une supposition.

## 12. Conseil ATLAS ajouté le 26 novembre 2026

**Mise à jour du 26/11/2026, 10:43 UTC.** La station live et `agent.roster.json` comptent **2 247 agents** (2 226 avant l’ajout). Les 21 agents ATLAS sont présents, avec **zéro doublon** de nom, d’identifiant ou de meuble, et **un seul bureau-ordinateur chacun**.

| Agent | Immeuble / salle | Bureau |
|---|---|---|
| ATLAS ORCH | ACCUEIL · HOME · ACCUEIL | p39828 |
| ECO SCOUT | SUPPORT · GLOBAL | p39829 |
| DATA STEWARD | SUPPORT · GLOBAL | p39830 |
| INTEGRATION ARCH | SUPPORT · GLOBAL | p39831 |
| RELIABILITY | SUPPORT · GLOBAL | p39832 |
| OBSERVABILITY | SUPPORT · GLOBAL | p39833 |
| INCIDENT | SUPPORT · GLOBAL | p39834 |
| SECURITY | SUPPORT · GLOBAL | p39835 |
| EVALUATOR | SUPPORT · GLOBAL | p39836 |
| STANDARDS | SUPPORT · GLOBAL | p39837 |
| POLICY | SUPPORT · GLOBAL | p39838 |
| LEGAL | SUPPORT · GLOBAL | p39839 |
| FINANCE | SUPPORT · GLOBAL | p39840 |
| MEMORY KEEPER | SUPPORT · GLOBAL | p39841 |
| KNOWLEDGE CURATOR | SUPPORT · GLOBAL | p39842 |
| PARTNERSHIPS | FORUM A | p39843 |
| COMMUNITY | FORUM B | p39844 |
| COMMS | FORUM C | p39845 |
| PRODUCT | ACCUEIL · HOME · ACCUEIL | p39846 |
| DEVX | SUPPORT · GLOBAL | p39847 |
| CUSTOMER SUCCESS | FORUM D | p39848 |

### Ce que chaque agent a reçu

- `docs.identity`, `docs.purpose`, `docs.manual` et `docs.context`.
- Un contexte d’environ 3 000 caractères qui cite le dossier (`docs/ATLAS-STARNET-DOSSIER.txt`), le PDF reconstruit (`docs/ATLAS-STARNET-DOSSIER.pdf`), la mémoire (`docs/ATLAS-STARNET-MEMORY.md`), les URL et API, les règles de vérité, le mandat, le périmètre et le premier livrable.
- Un prompt composé de 9 785 à 10 022 caractères dans le roster, contenant `MANDAT` et `ATLAS-STARNET-MEMORY`.

### Pourquoi deux agents ne sont pas dans les CŒURS

Les salles `JARVIS · CŒUR` et `ULTRON · CŒUR` mesurent 6×6 et leur holotable 4×2 occupe toute la rangée de sièges. Aucun bureau 2×1 ne peut s’y asseoir, et il n’existe pas de poste 1×1 compatible dans le catalogue. Pour ne pas poser un faux poste, **MEMORY KEEPER** et **KNOWLEDGE CURATOR** sont dans `SUPPORT · GLOBAL`, avec un vrai bureau assis. Les CŒURS restent intacts.

### Ce qui n’a pas été fait

- **Aucun run autonome n’a été lancé** pour ces 21 agents. Ils sont configurés et prêts ; leur `docs.context` prescrit un premier passage (lire la mémoire et l’état live, produire une note de 10 lignes, aucune action de masse). Dire qu’ils « gèrent » déjà les factions serait faux tant qu’un run n’a pas été mesuré.
- Aucun engagement, envoi externe, achat ou modification des factions n’a été effectué.
- Le provider/modèle hérité de NOVA n’a pas été testé pour ces agents ; le modèle noté est `nvidia/nemotron-3-ultra-550b-a55b`, provider `custom`.

### Note de mise en œuvre

Six agents (`ATLAS ORCH` et les cinq premiers) ont été créés par l’API live ; les quinze autres ont été ajoutés au save live après arrêt du sidecar, puis le roster a été recomposé et poussé avec `App.pushRoster()`. Le save et le roster ont été vérifiés à 2 247/2 247. Un conflit d’IDs `p22966`/`p22967` (bureau et plante au niveau 76, puis bureaux au niveau 0) a été corrigé : les doublons ont été supprimés et le pilote a reçu le bureau `p39828` dans `HOME · ACCUEIL`.

Sauvegardes avant l’ajout : `%LOCALAPPDATA%\StarNet\workspaces\agent.save.json.atlas-before-15-2026-11-26T10-39-42-995Z` et le fichier roster correspondant. Fichiers live : `%LOCALAPPDATA%\StarNet\workspaces\agent.save.json` et `agent.roster.json`.
