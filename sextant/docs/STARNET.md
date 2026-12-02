# StarNet — le cerveau du monde

> **Runtime (2026-11-29).** Le plan de contrôle est désormais
> `services/starnet/runtime/` : une file SQLite avec baux, des équipes et des plages
> horaires, et des harnesses interchangeables. Les bâtiments, bureaux et
> étages ne décident plus de rien ; ils restent des vues en lecture. Lire
> [`docs/RUNTIME.md`](RUNTIME.md) avant de modifier une boucle d’agents.

StarNet est la couche qui relie **God’s Eye View** (la surface), **la source**
(les données) et les **bureaux** (le travail). Il ne remplace aucun des trois :
il les fait travailler ensemble et il rend le résultat mesurable.

Tous les agents et systèmes d’agents vivent dans **`services/starnet/`** :
agents, armées, factions, intel, platform, providers, extensions et quart de
nuit. Le registre complet est lisible dans l’écran (Factions, Armées, Systèmes)
et par `GET /api/starnet/factions`, `/armies`, `/systems`.

Les **factions persistées sont des cellules StarNet réelles**, pas des cartes
lues par un plugin. Une cellule n’est pas un seul agent : elle contient un chef,
un agent par rôle métier, son unité pays et son équipe d’intégration avec ses
propres rôles.

| Niveau | Agents |
| --- | --- |
| Chefs de cellule pays | 220 |
| Rôles métier des factions (9 × 220) | 1 980 |
| Unités pays (`country-army.json`) | 218 (dernier relevé) |
| Chefs d’équipe d’intégration | 221 |
| Rôles des équipes d’intégration (4 × 221) | 884 |
| Rôles du quart de nuit (`STEWARD_ROLES`) | 10 |
| **Total hors NOVA** | **3 533 (dernier relevé)** |
| **Crew complète avec NOVA** | **3 534 (dernier relevé)** |

Cela forme **224 cellules** : 220 cellules pays, 2 cellules internationales
(`GLOBAL`, `EU`), la cellule `nuit` et la cellule **FORGE**. Le dashboard expose ces mesures par
`GET /api/starnet/crew` ; chaque carte faction porte `CELLULE <n>` et le détail
rôles/unité/équipe. Une cellule pourra plus tard être dupliquée en plusieurs
cellules StarNet par pays sans changer ce schéma d’identifiants.

**Ollama est retiré.** Le provider actif est `custom`, pointé sur **NVIDIA NIM**
(`https://integrate.api.nvidia.com/v1`) avec le modèle
`nvidia/nemotron-3-ultra-550b-a55b`, lu depuis `GEV_AI_MODEL`. La clé reste dans
`.env` (`NVIDIA_API_KEY`) et n’est jamais écrite dans le roster. Les premiers
runs réels ont couvert le rôle `faction-fr-role-veille`, l’unité
`faction-fr-unit`, le rôle d’équipe `faction-fr-team-veille-sources`, l’agent
de nuit `night-archiviste`, `integration-forge-team-agent-smith` et
`integration-forge-team-soul-smith`. Au dernier relevé du 25 novembre 2026 :
**24 runs**, **21 terminés**, **15 livrables** écrits. Le run de contrôle
`faction-fr-role-collecte` a produit la fiche
`.gev/starnet/city-runs/faction-fr-role-collecte-921cad48-9053-4b24-9f43-7734a740f254.md`
en 19,6 s. Cela prouve la chaîne agent → NVIDIA NIM aux niveaux pays, unité,
équipe, nuit et forge, et la chaîne cockpit → harness → livrable.

## Ce que StarNet refuse

- **Un revenu inventé.** L’objectif est `10 000 000 USD observés`. Sans clé
  Stripe, la réponse est `non mesuré`, pas `0`.
- **Un bureau fictif.** Marketing, analyses et commerce existent dans le
  registre avec `staffed: false`. Leur absence est affichée.
- **Un chiffre sans date ni source.** Chaque fait du read model porte son
  fichier ou son API d’origine.
- **Un LLM qui improvise.** Le Jarvis du monde répond par correspondance sur
  des faits persistés ; une question hors périmètre est refusée.

## Les fichiers d’état

| Fait | Fichier |
| --- | --- |
| Unités pays, factions | `.gev/agents/country-army.json`, `.gev/agents/factions.json` |
| Équipes d’intégration | `.gev/agents/integration-army.json` |
| Source | `.gev/pipeline/state.json` |
| Quart de nuit | `.gev/steward/state.json`, `.gev/smith/ledger.json` |
| Snapshot mondial | `.gev/macro/world-snapshot.json` |
| Modèle local | `.gev/training/model.json` |
| Objectif | `.gev/starnet/goal.json` |
| Bureaux futur | `.gev/starnet/offices/<id>.json` |

Un fichier absent donne `null`, jamais `0`.

## Passer un bureau de « déclaré » à « staffé »

Écrire `.gev/starnet/offices/marketing.json` :

```json
{
  "staffed": true,
  "facts": { "campaigns": 0, "channels": 0 },
  "note": "Aucune campagne lancée : le bureau est staffé, pas encore productif."
}
```

Le bureau apparaît alors comme staffé, avec ses faits mesurés. Aucun chiffre
n’est ajouté par le code.

## Le cycle de croissance

StarNet ne lance pas un quatrième démon. Les cycles existants continuent :

- les armées prennent le terrain ;
- la source lit le catalogue ;
- le quart de nuit améliore l’app ;
- StarNet lit leurs états, calcule l’écart avec la cible et nomme les actions
  suivantes.

Quand la cible est atteinte, `goal.reached` passe à `true` et le plan s’arrête.
Tant qu’elle ne l’est pas, `goal.continuation` reste `active`.

## Le vrai StarNet, en sidecar

Le dépôt `androoAGI/starnet` est cloné dans **`starnet-harness/`** (sparse
checkout : `sidecar/`, `frontend/`, `bin/`, `shared/`, `dev/`). Il tourne à
côté de Sextant, pas à sa place :

```bash
cd starnet-harness
set -a; . ../.env; set +a
export CUSTOM_OPENAI_KEY="$NVIDIA_API_KEY"
export CUSTOM_OPENAI_BASE_URL='https://integrate.api.nvidia.com/v1'
STARNET_API_TOKEN=sextant-dev-token \
SKYNET_WORKSPACES=C:/sextant/.starnet-workspace \
SKYNET_DEFAULT_MODEL="$GEV_AI_MODEL" \
node dev/seed.js --keep --workspace C:/sextant/.starnet-workspace
```

- UI et API : `http://127.0.0.1:8787`
- jeton local : en-tête `X-StarNet-Token: sextant-dev-token`
- provider : `custom` → NVIDIA NIM, clé `NVIDIA_API_KEY` chargée depuis `.env`
  et exposée au sidecar sous `CUSTOM_OPENAI_KEY`.
- `node-pty` est installé localement ; le terminal PTY n’est plus le blocage
  documenté précédemment.

Le plugin **`sextant-registry`** vit dans
`.starnet-workspace/plugins/sextant-registry/`. Il est approuvé et actif, et
ouvre la fenêtre **SEXTANT PRODUCTION** : dashboards Production, Tour,
Chantier, Factions, Armées et Systèmes, sélecteur de cellule et boutons de
production. Au dernier relevé : 220 factions, 218 unités pays, 134 modules,
224 cellules, 220 pays, 2 205 agents chargés dans le harness et 3 534 agents
au roster. Ses huit outils sont exposés à la crew via le terminal placé dans la
station :

| Outil | Lecture |
| --- | --- |
| `sextant_production` | runs, livrables, XP, niveaux de travail, erreurs |
| `sextant_produce` | lance une fiche réelle sur un agent et attend son livrable |
| `sextant_cycle` | lance un cycle Monde, Pays ou Catalogue |
| `sextant_factions` | factions, pays, cycle, mission, rôles |
| `sextant_armies` | unités pays et équipes d’intégration |
| `sextant_systems` | modules, tests, zones |
| `sextant_roadmap` | feuille de route ATLAS / StarNet, phases P0–P4, première mission |
| `sextant_status` | objectif 10 M$, revenu Stripe, globe, bureaux |

Le plugin ne recopie rien : il lit l’API Sextant `http://127.0.0.1:4180` à
chaque appel. Si Sextant est arrêté, la fenêtre affiche l’erreur au lieu d’un
chiffre.

### Produire une fiche de cellule

Le bouton **Lancer la fiche** du dashboard appelle le plugin, qui appelle
`POST /api/starnet/produce` avec `{agentId, model?}`. Le serveur réutilise
`services/starnet/migrations/driveCity.mjs` : il envoie la consigne bornée au
harness local (`POST /api/run`), attend la réponse, puis écrit la fiche et son
`runId` dans `.gev/starnet/city-runs/`. La réponse n’est `produced: true` que
lorsqu’un nouveau livrable existe ; un run sans texte est un échec, pas un
succès silencieux.

```bash
curl -s -X POST http://127.0.0.1:4180/api/starnet/produce \
  -H 'content-type: application/json' \
  -d '{"agentId":"faction-fr-role-collecte"}'
```

La route répond `400` pour un `agentId` invalide, `404` si l’agent est absent du
roster, `409` si une production est déjà en cours, et `503` si le roster ou le
harness ne répond pas. Vérifié le 25 novembre 2026 : `produced: true`, run
`921cad48-9053-4b24-9f43-7734a740f254`, 813 caractères, 19,6 s.

## Feuille de route ATLAS / StarNet

Le dossier `ATLAS_STARNET_Dossier_complet 1.pdf` (25 novembre 2026, volumes
01–06) est la feuille de route du projet pour les agents. Le texte extrait est
conservé dans `docs/ATLAS-STARNET-DOSSIER.txt` et dans
`.starnet-workspace/roadmaps/ATLAS-STARNET-DOSSIER.txt` ; la lecture structurée
est dans `data/starnet/roadmap.json` et `docs/ATLAS-STARNET-ROADMAP.md`.

`GET /api/starnet/roadmap` sert cette lecture : phases P0–P4, portes de
passage, volumes, première mission et prochaines actions. Le plugin expose
`sextant_roadmap` pour les salles où son terminal est placé. Chaque system du
roster reçoit aussi le résumé P0–P4 : un agent n’a donc pas besoin d’un outil
supplémentaire pour connaître la priorité.

Le dossier est une **proposition de conception**, pas une preuve de
déploiement. Le seul point P0 mesuré `live` est l’inventaire (`14/14`). La
mission pilote, les identités/politiques et les candidats de données restent
`ready` ; P1 à P4 restent `planned`.

Trois passages réels ont démarré le chantier :

| Agent | Résultat | Preuve |
| --- | --- | --- |
| NOVA (`agent`) | P0 live confirmé, mission pilote « à décider », livrable = fiche mission | `.gev/starnet/roadmap-runs/nova.md` |
| FORGE (`integration-forge-team`) | fiche agent + skill + soul + critère d’acceptation | `.gev/starnet/roadmap-runs/forge.md` |
| FORGE (`integration-forge-team-skill-smith`) | `SKILL.md` de `skill-mission-pilote` | `.gev/starnet/roadmap-runs/skill.md` |

Les trois runs se sont terminés `reason: done`, `turns: 1`, `outcome:
succeeded`, sans appel d’outil. Les transcriptions NDJSON sont dans le même
dossier. Aucun agent, skill ou soul n’est déclaré installé : la Forge a produit
les fiches, pas encore les fichiers exécutables.

## Migrer les factions dans la crew

```bash
node services/starnet/migrations/factionsToStarNet.mjs --dry-run
node services/starnet/migrations/factionsToStarNet.mjs
```

Le script est idempotent : un agent déjà présent est mis à jour, jamais
dupliqué ; NOVA et les agents inconnus sont conservés. Il lit les factions, les
unités pays, les équipes d’intégration et `STEWARD_ROLES`, puis crée la
hiérarchie complète. La preuve est écrite dans
`.gev/starnet/migration-factions.json` ; une sauvegarde de `agent.save.json` et
`agent.roster.json` est déposée dans `.starnet-workspace/migration-backups/`.

Le provider NVIDIA est écrit dans le roster par la migration :

```bash
set -a; . ./.env; set +a
node services/starnet/migrations/factionsToStarNet.mjs \
  --provider custom --model "$GEV_AI_MODEL"
```

Le script ne lit ni ne copie la valeur de la clé ; seule l’application StarNet
la reçoit à l’exécution.

## Vérification

```bash
node --test services/starnet/core/chantier.test.mjs services/starnet/core/crew.test.mjs services/starnet/core/starnet.test.mjs
curl http://127.0.0.1:4180/api/starnet/crew
curl http://127.0.0.1:4180/api/starnet/city
curl http://127.0.0.1:4180/api/starnet/chantier
curl -X POST http://127.0.0.1:4180/api/starnet/produce \
  -H 'content-type: application/json' -d '{}'
curl http://127.0.0.1:4180/api/starnet/status
curl --get --data-urlencode "q=Où en est le revenu ?" http://127.0.0.1:4180/api/starnet/ask
```

`/crew` répond `total: 3534`, `factions: 220`, `roles: 1980`, `units: 218`,
`teams: 221`, `teamRoles: 884`, `night: 10`, `cells: 224`, `runnable: 3534` et
`providerReady: true`. Ces nombres sont recalculés depuis `agent.roster.json`,
pas recopiés dans l’interface. `/api/starnet/city` expose les 224 cellules et
les runs ; la page `/city` du port 4180 n’existe plus (404), la Cité se consulte
dans le harness 8787 ; `/chantier` répond `14/14` ; `POST /produce` sans
`agentId` répond `400`
(`agentId invalide`), pas `405`.

## Chantier 1 — inventaire StarNet

Le premier P0 du volume 02 est **« Inventaire Starnet et matrice des
responsabilités »**, avec pour acceptation « accès et dépendances réels
recensés ». Il tourne sur `GET /api/starnet/chantier` et s’affiche dans la
fenêtre Sextant du harness 8787 sous **CHANTIER 1 · INVENTAIRE STARNET**. Le module
`services/starnet/core/chantier.js` ne décrit pas une organisation théorique :
il lit le roster, `agent.save.json`, les fichiers d’état, l’objectif, le livre
d’entreprises, les 224 cellules et les quatre services locaux. Un accès absent
est un échec visible, pas un zéro inventé.

Le dernier passage mesure **14/14 contrôles verts** : roster lisible et sans
doublon, roster et sauvegarde alignés, provider/modèle sur tous les agents,
Ollama absent, 220 cellules pays, 224 cellules, équipe FORGE, objectif,
feuille de route, fichiers d’état, API 4180, harness 8787 et livre
d’entreprises. Le statut est `pass` ; il ne déclare aucun owner « staffé ».

### La cellule FORGE

L’équipe dédiée à la création d’agents, de skills et de souls est persistée
dans `.gev/agents/integration-army.json` sous `FORGE`, puis migrée comme les
autres cellules :

| Agent | Mission |
| --- | --- |
| `integration-forge-team` | chef de la Forge |
| `integration-forge-team-agent-smith` | concevoir et créer des agents avec identité, mandat et accès bornés |
| `integration-forge-team-skill-smith` | écrire et éprouver les compétences |
| `integration-forge-team-soul-smith` | écrire l’identité durable, la voix, les valeurs et la mémoire |
| `integration-forge-team-revue-creation` | relire un agent, un skill ou une âme avant de le déclarer utilisable |

Les deux runs `agent-smith` et `soul-smith` ont répondu via NVIDIA NIM et se
sont terminés `succeeded`. Le chef de la Forge et le `skill-smith` ont ensuite
produit la fiche P0 et le `SKILL.md` de `skill-mission-pilote` (voir la section
Feuille de route).

## La Cité des cellules

La Cité se consulte **uniquement dans le harness StarNet**
(`http://127.0.0.1:8787/`, fenêtre Sextant → onglet Cité). Depuis le
25 novembre 2026, la page `http://127.0.0.1:4180/city` n’existe plus : le
serveur 4180 répond `404` et ne sert que `GET /api/starnet/city`, la donnée.
Le snapshot (construit par `services/starnet/core/city.js`) ne dessine pas une
organisation théorique : il lit `agent.roster.json`, `agent.save.json`,
`.gev/agents/factions.json`, `runs.jsonl`,
`.gev/starnet/city-runs/index.json`, `.gev/starnet/activities.json` et les
métriques MCP. Les bâtiments Commerce et Services ne sont jamais pré-remplis :
seuls les étages issus d’une proposition d’agent approuvée par le propriétaire
existent.

Le donjon est une **tour de 8 étages de 28 cellules** (224 au total), avec un
ascenseur par étage et une facilité par niveau : accueil/ML-MCP, entraînement,
quartiers, archives, infirmerie, forge, observatoire, toit/plaza. JARVIS occupe
le troisième module de l’étage 1, ULTRON celui de l’étage 8 ; les 14 forums se
répartissent sur les étages (1 au 1, 2 aux étages 2 à 7, 1 au 8). Depuis le
25 novembre 2026, le harness a la même tour : ses 224 bays sont répartis 28 par
étage, chaque étage a son ascenseur, et le rail `ÉTAGES` du monde live comme le
rail `É1…É8` de BUILD MODE changent l’étage actif.

Le harness ne montre plus **un chef = un pays**. Les 220 cellules pays sont
devenues des **bureaux de bataillon** de 10 postes : le chef, puis les neuf
rôles réels du roster (`veille`, `recensement`, `collecte`, `enrichissement`,
`juridictions`, `connecteurs`, `sources`, `macro`, `contrôle`). Chaque poste a
son desk typé par famille de rôle, son agent, son nom et l’état mesuré du rôle
(statut, tentatives, échecs, dernier résultat) dans son `brief`. La
différenciation visuelle vient du rôle, de la famille, du poids, de la couleur
et du skin ; les `skills` du roster étant vides, elles ne sont pas remplies
artificiellement. Les quatre cellules non-pays (`EU`, `FORGE`, `GLOBAL`, `NUIT`)
gardent leur agent et leur bureau existants.

La migration `services/starnet/migrations/buildBattalionTower.mjs` reconstruit
les étages en **7 colonnes × 4 rangées de bureaux 9×6**, avec un couloir en L,
un ascenseur, une facilité, les forums et les cœurs. Elle ajoute **2 205 agents**
(NOVA + 2 200 agents pays + 4 agents spéciaux), **2 767 meubles** et **2 205
postes de travail** dans 255 salles. Le routeur garde **224 bays** (un par chef
de cellule) et `routingOk: true`. La sauvegarde pré-migration est dans
`.starnet-workspace/agent.save.pre-battalion.json`. L’admission privée du
sidecar passe de 2 048 à 3 072 meubles pour cette tour ; l’importeur de
partage reste sous sa propre limite de 3 000.

Chaque cellule pays possède **16 salles** : bureau, neuf rôles métier, unité,
équipe, salle de concertation, main JARVIS, salle de repos et salle
d’entraînement. Le dernier relevé de l’API :

| Mesure | Valeur | Source |
| --- | --- | --- |
| Agents au roster | 3 534 | `agent.roster.json` |
| Cellules | 224 (220 pays + GLOBAL + EU + FORGE + nuit) | roster |
| Étages | 8 × 28 cellules | modèle city |
| Bureaux | 224 (220 pays + 4 spéciaux) | `agent.save.json` |
| Postes par bureau pays | 10 (chef + 9 rôles) | `agent.save.json` |
| Agents du harness | 2 205 (NOVA + 2 200 pays + 4 spéciaux) | `agent.save.json` |
| Meubles du harness | 2 767 | `agent.save.json` |
| Salles de concertation | 224 + 14 forums | modèle city |
| Salles de repos | 225 (224 cellules + quartier central) | modèle city |
| Salles d’entraînement | 225 (224 cellules + centre) | modèle city |
| Salle ML/MCP | 1 | `.gev/discovery/mcp-state.json`, `.gev/credentials/mcp-clients.json`, `.gev/mcp/recipes` |
| Couloirs | 40 (5 par étage, ascenseur compris) | modèle city |
| Facilités globales | 8 (ML/MCP, entraînement, repos, archives, infirmerie, forge, observatoire, plaza) | modèle city |
| Compétences au catalogue | 169 (dernier relevé) | `.agents/skills` |
| Serveurs MCP découverts | 20 000 | `.gev/discovery/mcp-state.json` |
| Clients MCP | 230 (44 en attente) | `.gev/credentials/mcp-clients.json` |
| Recettes MCP | 123 | `.gev/mcp/recipes` |
| Runs mesurés | 23 (20 réussis) | `runs.jsonl` |
| Livrables mesurés | 14 | `.gev/starnet/city-runs/index.json` |
| Niveau de production max | 7 | livrables mesurés |

Le niveau d’une cellule est `1 + nombre de livrables mesurés`, plafonné à 20.
Il ne se confond pas avec le niveau d’un agent, qui ne monte que sur une
approbation explicite (`POST /api/growth/ratings`, verdict `great`). Une
occupation non mesurée reste `null`, jamais `0`.

### La station physique du harness

La station active est construite par
`services/starnet/migrations/buildTowerStation.mjs`, autour de HOME et serveur
arrêté :

```bash
node services/starnet/migrations/buildTowerStation.mjs          # dry run, valide
# harness 8787 arrêté : la sauvegarde ne doit pas être réécrite pendant l’écriture
node services/starnet/migrations/buildTowerStation.mjs --write
```

Le dernier passage a écrit **255 salles**, **1 007 meubles**, **224 bureaux**
(1 par cellule), **224 bays de routage**, **225 chefs dont NOVA** et
**8 couloirs**, sur **8 étages de 28 bureaux**. Chaque étage mesure `94 × 14` :
28 bureaux 4×3, un couloir 70×2, un ascenseur 6×8 avec sa baie, une facilité
(ML/MCP, entraînement, repos, archives, infirmerie, forge, observatoire, plaza),
et — selon l’étage — un forum, JARVIS (É1) ou ULTRON (É8). Les cellules gardent
leur id de salle, leur bureau, leur bay et leur `agentId` : 255 salles passent
sous la limite routeur de 256.

Le modèle (`frontend/app/worldmodel.js`) porte `meta.levels`, `meta.levelNames`,
`room.level` et `prop.level` (0-based). Une sauvegarde sans ces champs charge
exactement un étage au niveau 0. `projectGeometry({}, n)` projette l’étage `n` ;
`projectGeometry({}, null)` aplatit les huit étages avec un décalage de 256
tuiles, et c’est cette projection que `sidecar/station-store.js` compile pour
que les 224 bays restent routables. Les tapis restent limités au niveau 0 pour
l’instant (`BELTS_LEVEL`) : leur carte `doc.belts` n’a pas encore de dimension
d’étage.

Les rails sont `frontend/app/floors.js` + `css/floors.css` (monde live) et le
bloc `#refit-floors` de `frontend/app/build.js` (BUILD MODE). `World.setLevel(n)`
re-dérive l’étage, dépose le héros à l’ascenseur (ou dans HOME à l’étage 0) et
re-place les 28 corps de l’étage à leur bay/bureau ; les autres étages ne sont
ni dessinés ni simulés. `station.addLevel()` ajoute un étage vide éditable. La
sauvegarde pré-migration reste dans `.starnet-workspace/agent.save.pre-tower.json`.

L’ancienne version compacte `buildCompactStation.mjs` reste le document
historique : 245 salles sur un seul deck, bounds `94 × 72`, 1 000 meubles. Sa
portée et ses 6 couloirs coûtaient moins au rendu, mais elle n’avait aucun
étage. L’ancienne version large `buildCellStation.mjs` reste disponible jusqu’à
256 salles, mais elle a été remplacée : sa portée `225 × 148` et ses 3 bureaux
par cellule coûtaient trop au rendu. HOME et ses meubles sont conservés dans les
trois cas.

Le harness ne peut pas spawner 3 534 corps : son thread principal gèle. La
séparation est donc explicite :

```bash
node services/starnet/migrations/trimHarnessAgents.mjs --apply
```

`doc.agents` ne garde que **NOVA + les 224 chefs installés = 225 agents** ;
`agent.roster.json` reste intact avec les **3 534 agents**. Le donjon et le
roster gardent tout le monde ; le harness n’affiche que les corps réellement
installés. L’API city expose `totals.agents` (roster) et
`totals.harnessAgents` (station) séparément, et l’overlay JARVIS répond sur
cette distinction. Le reçu est `.gev/starnet/harness-agents.json`.

Le harness réécrit `agent.roster.json` avec son propre `doc.agents` à chaque
sauvegarde : c’est ce qui avait fait retomber le donjon à 225. Le roster est
donc passé en lecture seule (`attrib +R`) après restauration. Pour une migration
qui doit légitimement le modifier, retirer l’attribut, écrire, puis le remettre :

```bash
attrib -R .starnet-workspace/agent.roster.json
# migration du roster
attrib +R .starnet-workspace/agent.roster.json
```

Enfin, un agent de roster ne spawnait à sa cellule que si son bay était dans
`routingPlan.bays` ; un bay sans tapis est volontairement exclu de ce plan, donc
les 224 corps restaient à HOME. `starnet-harness/frontend/app/world.js` a été
corrigé : `spawnAgent` place un agent rejoué au pied de son `bay` (ou de son
bureau) assigné, et `syncCrewFromPlan` garde la main sur les corps du plan.
Chaque cellule a maintenant un bay de routage en plus du bureau.

La Cité a été chargée dans le navigateur : 3 534 agents, 224 cellules,
230 étages (224 pays + 6 volumes du document), 3 660 salles mesurées
(3 546 pays + 114 pages), 238 salles de concertation, 225 repos,
225 entraînement, 1 ML/MCP, 8 facilités. Les bâtiments Commerce et Services
sont vides tant qu’aucune proposition d’agent n’est approuvée. La page `/city`
du port 4180 a été supprimée (404) : la seule surface est la fenêtre Sextant
du harness 8787. Le harness compact a été vérifié avec
`window.__SKYNET_TEST__.summary()` : `ready: true`, `bodies: 225`, héros NOVA,
224 chefs de cellule. **224/224 corps sont dans leur cellule, 0 à HOME** :
AFGHANISTAN est en `38,4` (zone `35..38 × 3..5`), ALBANIE en `48,4`
(zone `45..48 × 3..5`). Le routeur ne tient plus la station : aucun
avertissement `routing` au démarrage. Les captures d’écran n’ont pas pu être
produites (fenêtre Freebuff minimisée) ; la vérification est celle du canvas,
de l’API et des corps, pas une revue visuelle.
