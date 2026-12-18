# ATLAS — le chat devient un agent : outils, boucle et contrat SSE (étape 39)

Le chat `/api/ai/chat` n’est plus un simple texte : il appelle réellement les
couches, les sources, les zones et les simulations par des outils
OpenAI-compatibles, puis émet des actions carte que le front applique.

## 1. Audit de l’existant avant l’étape 39

- `/api/ai/chat` (`scripts/site-worker.mjs`) validait le corps, choisissait le
  fournisseur prioritaire (`src/services/aiProviders.js`, Token Harbor
  `deepseek-v4.1-flash:free` découvert via `GET /v1/models`), construisait un
  prompt système avec le contexte JSON et appelait le fournisseur.
- Une boucle d’outils existait déjà (4 tours) avec `tools`, `tool_calls` et
  messages `role: tool`. Elle **bufferisait** tous les événements d’outil avant
  de commencer le flux SSE : le front ne voyait les appels qu’à la fin.
- Les schémas `atlas_zone_flux` et `atlas_wfs_zone` portaient des `enum` de
  couches codées en dur ; aucune recherche dans le catalogue des couches
  (142 index + 148 inventaire + connecteurs + flux) ni dans les 13 848 sources
  `live-sources` n’existait.
- Les résultats d’outils ne portaient pas systématiquement la source et le
  chemin (`path`), et un refus de `tools` par le fournisseur retombait sans le
  signaler dans le flux.
- Les sessions restent dans R2/KV `AI_SESSIONS` par espace de travail
  (`/api/ai/sessions`, clé `atlas-ai-sessions/<workspace>.json`), inchangé.

## 2. Boucle agent et streaming SSE

- Requête OpenAI-compatible : `tools` (`type: function`), `tool_choice: auto`,
  réponse `choices[0].message.tool_calls`, puis messages
  `role: assistant` avec `tool_calls` et `role: tool` avec `tool_call_id`.
- Le premier appel fournisseur est fait avant l’ouverture du flux pour garder
  les codes HTTP clairs (429 avec `Retry-After`, 503 avec `attempts`).
- Dès que le fournisseur répond, un `ReadableStream` SSE est renvoyé ; chaque
  appel d’outil, exécution, action et delta de texte est émis **pendant** la
  boucle, pas après.
- Limites (étape 50, mode agent) : `AI_AGENT_MAX_PASSES = 12` passes de
modèle (dont la première), délai total 90 s, délai par outil 20 s (45 s pour
`atlas_wfs_zone` afin de couvrir le temps réel du WFS IGN, toujours borné par
le délai restant), battement SSE `progress` toutes les 8 s (aucun silence
pendant l’attente), corps 96 Ko, 32 messages max, résultat d’outil tronqué à
12 000 caractères pour le modèle. Un budget épuisé s’arrête proprement
(`TOOL_LOOP_LIMIT` pour les passes, `AI_TIMEOUT` pour le temps) sans boucle
infinie. L’ancienne limite de 6 tours est remplacée ; le modèle peut
enchaîner jusqu’à 12 passes pour atteindre un objectif multi-étapes.
- Arguments validés : un `arguments` non JSON ou non objet rend un résultat
  `{ok:false, code:'INVALID_ARGS'}` renvoyé au modèle, sans casser la boucle.
- Un outil en erreur (`ok:false`) est renvoyé au modèle comme résultat ; le
  modèle peut corriger ou expliquer.
- Aucun outil n’écrit de donnée ni n’envoie de message. Les seules actions sont
  des événements carte pour le front.
- Si le fournisseur refuse `tools` sur HTTP 400/422 : nouvel essai immédiat
  **sans** `tools`/`tool_choice`, marqué `toolsSupported: false` et
  `toolsRefused: {status, error, model}` dans `meta` et `done`. Si le nouvel
  essai échoue aussi, la route garde son erreur HTTP (429/503) avec les
  tentatives chiffrées.

## 3. Outils (catalogue réel, zéro identifiant codé en dur)

`scripts/atlas-ai-outils.mjs` lit au moment de l’appel les assets publiés :
`/data/atlas-zones/inventory.json` (148 couches), `/data/layers/index.json`
(142), `/atlas/ai/catalog.json` (connecteurs natifs, MCP),
`/data/live-sources/index.json` et `/data/live-sources/part-XXX.json`
(13 848 sources en 70 paquets de 200), `/atlas/catalogue-cas/index.json`
(52 sources). Les clés des flux zone/WFS viennent des définitions de routes
existantes (`zoneFlux.js`, `wfsFlux.js`).

Chaque résultat d’outil porte `source` (nom, licence, chemins) et `path`
(route ou asset réellement lus). Les actions carte portent `path: "sse:action"`.

| Outil | Rôle | Entrées principales | Source / chemin |
| --- | --- | --- | --- |
| `atlas_search_layers` | Cherche les couches réelles (mot-clé, thème, pays, géométrie, catalogue), rend compteurs, attributs, routes et provenances | `q, theme, country, geometry, catalogue, limit` | assets `inventory.json`, `index.json`, `catalog.json`, `zoneFlux.js`, `wfsFlux.js` |
| `atlas_search_sources` | Cherche dans les 13 848 sources live (par paquets de 200, 1 à 10 paquets par appel), connecteurs, MCP et sources des cas | `q, family, country, protocol, geometry, catalogue, part, parts, limit` | `/data/live-sources/part-XXX.json`, `catalog.json`, `catalogue-cas/index.json` |
| `atlas_list_layers` | Liste les clés zone-flux et WFS déclarées | — | définitions de routes |
| `atlas_read_layer` | Lit une couche du catalogue dans une bbox, un point ou un lieu géocodé ; choisit la route existante adaptée | `layer, bbox, focus, place, zoom` | `/api/atlas/zone-flux`, `/api/atlas/wfs-zone` ou `/api/atlas/zones` |
| `atlas_zone_flux` | Flux par zone existant (schéma sans `enum` codé en dur) | `layer, bbox, zoom, naf, effectif` | `/api/atlas/zone-flux` |
| `atlas_wfs_zone` | Flux WFS par zone existant | `layer, bbox, zoom` | `/api/atlas/wfs-zone` |
| `atlas_zone_sources` | Découverte des sources d’une zone (bornée à 8 sources et 2 sondes dans le chat) | `country, bbox` | `/api/atlas/zone-sources` |
| `atlas_zone_travel` | Trajet ou géocodage existant | `from, to, q, profile` | `/api/atlas/zone-travel` |
| `atlas_zone_referentials` | Référentiels NAF / effectif | `name` | `/api/atlas/zone-referentials` |
| `atlas_geocode` | Géocode un nom de lieu | `q` | `/api/atlas/zone-travel?q=` |
| `atlas_place` | Fiche de lieu : géocodage ou point, couches demandées (max 4), actualités et feux FIRMS en option | `place, lat, lon, layers, bbox, news, fires, radiusKm` | `/api/atlas/zone-travel`, routes de couches, `/api/atlas/news`, `/api/firms` |
| `atlas_simulation` | Lance une simulation par cas ou paramètres libres et lit score, rendu, tableau, blocages, exports | `cas, type, zone, bbox, niveau, rendu, seuils, filtres, critere_score` | `/api/atlas/simulation` |
| `atlas_cases` | Cherche dans les 10 000 cas d’usage | `q, famille, secteur, type, source, page, limit` | `/api/atlas/catalogue-cas` |
| `atlas_route` | Lecture blanche de routes ATLAS | `path, params` | liste blanche existante |
| `atlas_compute` | Calculs plans, shards, marché, collaboration | `path, body` | `/api/atlas/plans|shards|market|collab` |
| `atlas_connector` | Instantané de connecteur natif | `id` | `/atlas/connectors/<id>.json` |
| `atlas_mcp` | Serveurs MCP publics réels | `server, tool, arguments` | `/api/ai/mcp` |
| `atlas_skill` | Exécute un skill intégré ou rend sa procédure | `id, args` | catalogue des skills |
| `atlas_globe_focus` | Cadre le globe (lat/lon, bbox ou lieu) — action héritée `{type:'focus'}` | `lat, lon, bbox, place, zoom, layerId, label` | SSE `action` |
| `atlas_select_layer` | Affiche ou masque une couche — action héritée `{type:'layer'}` | `layerId, on` | SSE `action` |
| `atlas_map` | Action carte générique : `showLayer`, `frameZone`, `loadDataset` | `action, layerId, on, lat, lon, zoom, bbox, label, place, url, format` | SSE `action` |

`atlas_map` avec `loadDataset` ne charge qu’un jeu du catalogue ou un chemin
interne `/data/`, `/atlas/` ou `/api/atlas/` sans `..` ; une URL externe est
refusée.

## 4. Contrat SSE exact pour le front

En-tête : `Content-Type: text/event-stream; charset=utf-8`,
`Cache-Control: no-cache, no-transform`. Chaque événement est
`event: <nom>\ndata: <JSON>\n\n`.

Ordre : `meta`, puis pour chaque tour `tool_call` → `tool` (→ `action` si
l’outil émet une action), puis `delta` de la réponse finale, puis `done`.
En cas d’échec en cours de flux : `error`, `delta` d’erreur lisible, `done`
avec `ok: false`.

| Événement | Données | Usage front |
| --- | --- | --- |
| `meta` | `provider, providerId, label, mode, keyless, free, model, toolsRequested, toolsSupported?, toolsRefused?, maxPasses, maxMs, agent {mode, multiPass, plan, verification, maxPasses, maxMs, toolTimeoutMs, toolTimeoutMsWfs, keepaliveMs}` | Badge fournisseur/modèle et budget agent ; si `toolsSupported === false`, afficher l’avertissement chiffré (`toolsRefused.status`, `toolsRefused.error`) |
| `tool_call` (nouveau) | `callId, name, args, step, argsError?` | Afficher l’outil en cours (état « appel ») ; `argsError` signale des arguments invalides |
| `tool` | `name, args, result, callId, step, source, path` | Afficher le résultat et la provenance ; `result.ok === false` = échec clair ; `result.action` duplique l’action |
| `action` | `type, ... , tool, callId` | Appliquer l’action carte (voir §5) |
| `delta` | `{text}` | Ajouter le texte Markdown au message assistant |
| `error` (nouveau) | `code, error, status?, retryAfterSeconds?, steps?, maxSteps?` | Afficher l’erreur structurée ; codes : `INVALID_OUTPUT`, `TOOL_LOOP_LIMIT`, `AI_TIMEOUT`, `RATE_LIMITED`, `PROVIDER_ERROR`, `PROVIDER_UNREACHABLE`, `AI_STREAM_FAILED` |
| `pass` (étape 50) | `pass, maxPasses, maxMs, phase, elapsedMs, remainingMs, observed?` | Passe en cours (`analyse`, `observation`) et budget visible ; émis avant chaque passe |
| `plan` (étape 50) | `revision, objectif, steps[] (2 à 5), reason?, pass, elapsedMs` | Plan court visible ; une seconde émission (révision 2+) signale une révision avec sa raison |
| `verification` (étape 50) | `callId, name, pass, ok, checks[], blockers[], counters{}, action?` | Vérification serveur du résultat d’outil (compteurs, statut, blocage) affichée sous l’étape |
| `progress` (étape 50) | `pass, maxPasses, maxMs, waiting, elapsedMs, remainingMs` | Battement de progression pendant une attente longue ; événement additif ignorable par un ancien front |
| `done` | `ok, ms, passes?, maxPasses?, plan?, planRevisions?, provider, providerId, label, mode, keyless, free, model, toolsRequested, toolsSupported?, toolsRefused?, code?, error?` | Fin de flux ; si `ok === false`, afficher `error` et ne pas laisser l’indicateur « en cours » |

Avant le flux, les erreurs HTTP restent JSON : `400` corps/messages invalides,
`403` origine étrangère, `405` méthode, `413` corps trop grand, `429`
`RATE_LIMITED` + `Retry-After`, `503` `AI_UNAVAILABLE` avec `attempts`.

## 5. Contrat des actions carte (`event: action`)

Le front applique les actions ; les outils n’écrivent jamais la carte.

- Héritées (mêmes formes qu’avant) :
  - `{type:'focus', lat, lon, zoom, layerId?, label?, bbox?}` (émise par
    `atlas_globe_focus`, et par l’outil `globe` des cartes existantes)
  - `{type:'layer', layerId, on}` (émise par `atlas_select_layer`)
- Nouvelles (`type:'map'`, émises par `atlas_map`) :
  - `{type:'map', action:'showLayer', layerId, on, label?}` → afficher ou
    masquer la couche (`on:false` = masquer).
  - `{type:'map', action:'frameZone', lat, lon, zoom, bbox?, label?, layerId?}`
    → cadrer le globe sur le centre/zone ; `bbox` est `w,s,e,n`.
  - `{type:'map', action:'loadDataset', layerId, dataset:{id, label, url,
    format, unit, objects, source, license}}` → charger le jeu interne à
    l’URL donnée (`/data/...json`, `/api/atlas/...`), afficher `label`,
    `source` et `license` ; ne jamais suivre d’URL externe depuis cette action.

Chaque `action` porte aussi `tool` et `callId` pour le rapprocher de l’appel.
Le même objet est présent dans `event: tool` (`result.action`) : le front doit
l’appliquer **une seule fois** (idempotence ou ignorer `result.action` quand
`event: action` est traité).

## 6. Preuve réelle du support `tools` chez Token Harbor

La clé n’est pas présente dans l’environnement local de cette session
(`TOKENHARBOR_API_KEY` absente ; `scripts/atlas-ai-tools-check.mjs` affiche
`{"skipped":true,...}` sans demander de clé). Le secret du Worker publié existe
et a été interrogé en production le 2026-12-17 :
`GET /api/ai/status` → `provider: "tokenharbor"`, `free: true`,
`model: "deepseek-v4.1-flash:free"`, `modelAvailable: true`.
`POST /api/ai/chat` avec `enabledTools: ["atlas_list_layers"]` et
« Appelle l'outil atlas_list_layers puis réponds OK. » a renvoyé HTTP 200
`text/event-stream`, `event: tool` avec `name: "atlas_list_layers"` et le
résultat réel (7 couches zone-flux, 7 couches WFS), puis `event: delta` et
`event: done` (`ok: true`, 3 798 ms, modèle servi `deepseek-v4.1-flash`,
modèle demandé `deepseek-v4.1-flash:free`). Le fournisseur accepte donc
`tools` et renvoie des `tool_calls` sur le modèle `:free` : aucun blocage.

Le script `scripts/atlas-ai-tools-check.mjs` refait ce test court directement
contre Token Harbor dès que `TOKENHARBOR_API_KEY` est posée, sans jamais
afficher la clé.

## 7. Tests

- `tests/atlas-etape39-chat-agent-outils.test.mjs` (6 tests) : recherche
  dynamique couches et sources (compteurs, attributs, chemins, pagination
  `nextPart`), lecture générique d’une couche + géocodage + fiche de lieu,
  actions carte `showLayer`/`frameZone`/`loadDataset` + action héritée `focus`,
  erreur d’outil / arguments invalides / outil inconnu renvoyés au modèle,
  fournisseur sans `tools` (422 → repli sans outils, `toolsSupported:false`),
  budget de 12 passes (`TOOL_LOOP_LIMIT`, `maxPasses:12`, arrêt propre).
- `tests/atlas-etape50-chat-agentique.test.mjs` (6 tests) : plan + `meta.agent`
  + observation vérifiée, mission de 9 passes au-delà de l’ancienne limite de
  6 tours, révision de plan + vérification d’un blocage + impasse nommée,
  plan garanti par `tool_choice` et repli si le fournisseur l’ignore,
  « bonjour » direct sans plan ni outil, plan invalide refusé sans casser la
  boucle.
- Tests IA existants : `tests/atlas-ai-chat.test.mjs`,
  `tests/atlas-etape29-tokenharbor.test.mjs`, `tests/atlas-etape17.test.mjs`,
  `tests/atlas-ai-workspace.test.mjs` (dont 4 tests étape 42 : rendu SSE des
  étapes/outils et dédoublonnage des actions carte, erreurs `maxSteps` et
  `retryAfterSeconds`, `meta.toolsSupported=false`, `tool_call` en échec).

## 8. Front branché — étape 42 (`public/atlas/ai-workspace.js`)

- **Étapes d’outils visibles** : chaque `tool_call` crée une étape dans le fil
  (nom lisible via le catalogue ou le nom humanisé, arguments résumés, état
  « En cours… ») ; le `tool` suivant le complète (Réussi / Échec, message
  d’erreur, source et chemin). `tool.result.action` et l’événement `action`
  sont fusionnés sur la même étape par `callId`.
- **Erreurs et outils refusés** : `error` et `done.ok === false` remplissent
  un bloc `Erreur <CODE>` (statut HTTP, `steps`/`maxSteps`, `retryAfterSeconds`)
  et retirent l’attente ; le message de `delta` n’est pas dupliqué si le même
  texte d’erreur est déjà présent. `meta.toolsSupported === false` affiche un
  avertissement sobre « Sans outils » avec le motif `toolsRefused` s’il existe.
- **Actions carte canoniques** : `showLayer` devient `layer`, `frameZone`
  devient `focus` (centre calculé depuis `lat/lon` ou `bbox`), `loadDataset`
  est un cas `dataset` dédié. Une signature d’action (sans `tool`/`callId`)
  est mémorisée dans `assistant.appliedActions` : le doublon éventuel dans
  `tool.result.action` n’est appliqué qu’une fois, y compris dans le chemin
  local.
- **Réutilisation des fonctions carte** : `layer`/`showLayer` passent par
  `toggleLayer` → `window.ATLAS_LIVE.toggle(layerId, true)` (ou repli
  `ATLAS_EXPERIENCE.action('legacy-layer')`), `focus`/`frameZone` par
  `window.ATLAS_EXPERIENCE.focusZone`, `loadDataset` par le même `toggleLayer`
  sur `layerId` avec contrôle du chemin interne (`/data/`, `/atlas/`,
  `/api/atlas/`) et toast `Chargement…` / `Jeu chargé : label · source · licence`.
- **Caméra animée** : `focusZone` anime le globe (700 à 1 500 ms). Avant de
  charger une couche dépendant de la vue (`frameZone` avec `layerId`,
  `loadDataset` WFS/zone visible), le front attend la fin du geste via
  `ATLAS_LIVE_CAMERA().moving` puis recapture le contexte (`bbox` de la zone
  affichée) ; le chargement continue en arrière-plan sans bloquer le flux SSE.
- **Mobile** : étapes et erreurs sans débordement, contrôle `pointer:coarse`
  à 44 px (étapes d’outils comprises).
- **Déploiement** : `site-deploy.json` liste désormais le module importé
  `scripts/atlas-ai-outils.mjs`, sans quoi le Worker publié peut rester sur un
  ancien bundle.

## 9. Étape 50 — vrai mode agent : plan, passes, vérification, mission

- **Outil `atlas_plan`** : toujours listé dans le catalogue (`/api/ai/catalog`)
  et donc activé par défaut ; il prend `{objectif?, steps[2..5], raison?}` et
  émet l’événement SSE `plan` (révision 1, puis 2+ avec `reason`). Les étapes
  sont normalisées, bornées à 5 et refusées en `INVALID_ARGS` si moins de 2.
  Le front ajoute automatiquement le nouvel outil aux listes locales
  existantes (version de stockage 3).
- **Boucle multi-passes** : `AI_AGENT_MAX_PASSES = 12`, délai total 90 s,
  délai par outil 20 s, `AI_CHAT_HEARTBEAT_MS = 8000` ; `meta.agent` et `done`
  exposent le budget et le nombre de passes. Pour les demandes d’action ou de
  mission (verbes comme afficher, charger, préparer, trouver, analyser,
  prospection…), le premier appel force `tool_choice` sur `atlas_plan` puis
  retombe sur `auto` si le fournisseur refuse, avec un repli qui demande le
  plan avec le seul outil `atlas_plan` si le modèle a appelé un autre outil
  sans planifier ; les salutations (« bonjour ») et questions simples restent
  sans plan ni outil forcé. Chaque résultat d’outil reçoit
  un événement `verification` calculé par le serveur (`ok`, `checks`,
  `blockers`, `counters`, `action`) et le modèle reçoit après chaque passe un
  message système « Observation outil vérifiée (passe N) » avant de décider.
  Un budget de sous-requêtes par invocation (18 appels réseau/actifs suivis,
  enveloppe `env.ASSETS.fetch` avec cache des assets JSON de l'invocation +
  `fetchImpl` transmis aux routes zone/WFS/référentiels, y compris
  `zone-sources` borné à 8 sources et 2 sondes) coupe
  les outils réseau avec un blocage propre `WORKER_BUDGET` avant la limite
  réelle du site (~20 sous-requêtes) ; les lectures `zone-flux` et
  `zone-referentials` du chat passent par l'invocation liée
  `AtlasSiteLoopback` (1 sous-requête parent chacune, quota propre pour le
  géocodage, le NAF et l'API entreprises). Le modèle est invité
  à conclure avec ce qui est déjà vérifié au lieu de relancer un outil saturé.
  Une impasse nommée par le modèle dans sa conclusion termine proprement
  (`done.ok:true`), tandis que les budgets épuisés renvoient
  `TOOL_LOOP_LIMIT` (`maxPasses`) ou `AI_TIMEOUT` (`budget:'temps'`).
- **Étape 51 — preuves en ligne et repli entreprises** : le délai de
  `atlas_wfs_zone` passe à 45 s (`meta.agent.toolTimeoutMsWfs`) pour absorber
  les tranches WFS IGN lentes sans casser le budget total de 90 s ni les
  12 passes. Si l’API Recherche d’Entreprises renvoie 429/5xx, `atlas_zone_flux`
  pour la couche `entreprises` bascule automatiquement sur le référentiel
  officiel INSEE SIRENE géolocalisé désormais servi par `/api/atlas/zones`
  (`ouv-fr-entreprises-sirene`, maille 0,04°, somme exacte des cellules) :
  résultat `ok:true, fallback:true, code:'SOURCE_ALTERNATIVE'` avec les
  compteurs réels `objectsRead`, `matched`, `zonesTotal`, `cellsTotal`, un
  échantillon de zones localisées et l’action `frameZone` sur la couche de
  repli ; `sourceBlocked` conserve le 429 initial. La conclusion doit nommer
  la source de repli et sa population (établissements SIRENE géolocalisés,
  distincte des entreprises actives de l’API). Le relief lit le manifeste
  local `/atlas/terrain-tiles.json` avant toute requête de tuile : les tuiles
  hors couverture sont ignorées sans requête réseau, donc sans 404.
- **Étape 54 — cohérence des zones, repli entreprises et keyless** :
  `resoudreZoneAffichage` refuse tout `département …` sans correspondance
  officielle dans `geo.api.gouv.fr` (sans repli sur un géocodage homonyme) et
  rejette un résultat de géocodage dont le score est < 0,55, de type rue sans
  numéro ou sans mot significatif commun avec la demande ; l’outil renvoie
  `ZONE_UNRESOLVED` sans action `frameZone`. Pour `entreprises`,
  `atlas_zone_flux` bascule sur INSEE SIRENE `ouv-fr-entreprises-sirene` non
  seulement sur 429/5xx mais aussi sur lecture partielle (`done:false`),
  avec `sourceBlocked.code:'SOURCE_PARTIELLE'` et les compteurs complets ;
  `atlas_zone_referentials` (NAF/effectif) est hors quota suivi du chat pour
  ne plus renvoyer `WORKER_BUDGET` dans la même invocation. Le front
  `/api/atlas/zone-flux?layer=entreprises` absorbe un 503/5xx amont en 200
  `fallback:true` (features points INSEE, `done:true`, `nextPage:null`).
  Le Worker importe `AI_KEYLESS_PROVIDERS` et `AI_TOKENHARBOR_LIMITS` depuis
  `src/services/aiProviders.js` ; sur `RATE_LIMITED`, `aiChatRoute` et
  `aiInsight` essaient les fournisseurs sans clé avant de renvoyer le 429
  enrichi (`limitesFournisseur`, `tentativesRepli`, `fallback.mode:'keyless'`,
  `Retry-After`) ; un succès keyless renvoie 200/SSE avec le fournisseur sans
  clé (`fallback:'keyless'` pour l’analyse).
- **Prompt** : autorise explicitement la réflexion brève et le mode agentique
  (planifier, plusieurs passes outil → observation → décision, vérifier,
  nommer une impasse) ; impose `atlas_plan` seulement pour les demandes
  multi-étapes/missions et impose la réponse directe pour les salutations et
  questions simples ; liste les familles d’outils et rappelle de ne pas
  répéter un outil avec les mêmes arguments ni de prétendre qu’une couche est
  dessinée si l’outil a renvoyé un blocage.
- **Front (`public/atlas/ai-workspace.js`)** : affiche le plan (objectif,
  étapes numérotées, badge « révisé » et raison), la ligne de passe
  (`Passe 2/12 · observation · en cours`, temps restant) et la vérification
  sous chaque étape d’outil (`Vérifié · …` ou `Blocage vérifié · …`).
  L’état est persisté dans la session (plan, historique, passes,
  vérifications) et reste lisible sur mobile 390 px (retour à la ligne,
  `min-width:0`, `overflow-wrap:anywhere`, cibles 44 px conservées).
  Les anciens événements SSE restent valides : `plan`, `pass`, `progress`,
  `verification` et les champs ajoutés à `meta`/`done`/`error` sont additifs.
- **Tests** : `tests/atlas-etape50-chat-agentique.test.mjs` (5 tests : budget
  et plan, mission de 9 passes au-delà de l’ancienne limite, révision +
  vérification d’un blocage + impasse, plan invalide) ; `tests/atlas-ai-workspace.test.mjs`
  (2 tests front : plan/passes/révision/vérification et styles mobile) ;
  `tests/atlas-etape39-chat-agent-outils.test.mjs` mis à jour pour le budget
  de 12 passes.
- **Limites connues** : le fournisseur Token Harbor `deepseek-v4.1-flash:free`
  reste interrogé sans paramètre de raisonnement natif ; la réflexion passe
  par les passes d’observation et le plan visible. Chaque invocation Worker
  garde la limite de sous-requêtes (50) : le prompt demande d’économiser les
  appels, mais une mission très large peut encore atteindre cette limite
  avant les 12 passes ; les lectures lourdes restent chargées par le front
  via les curseurs zone/WFS (orchestration existante). Les tests réels
  Token Harbor de l’étape 50 sont mesurés sur le Worker publié.

## 10. Reste et limites connues (étape 39 et antérieures)

- Le test réel direct Token Harbor avec `TOKENHARBOR_API_KEY` locale n’a pas
  tourné (clé absente de cette VM) ; la preuve passe par le Worker publié.
- `atlas_search_sources` lit au maximum 10 paquets de 200 sources par appel
  (limite de sous-requêtes du Worker) et rend `nextPart` pour continuer ; une
  recherche sur les 13 848 sources demande donc plusieurs appels du modèle.
- Un refus de `tools` en cours de boucle (après un premier tour accepté) est
  signalé dans `done`/`meta` mis à jour mais pas encore par un événement dédié.
- La re-mesure en production du correctif étape 37 (`daf90a60`) reste à faire
  après publication.
