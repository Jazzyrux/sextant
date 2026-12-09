# Inventaire — état réel du serveur et de l'API

Passe du **2026-12-09T00:40Z**, mise à jour après la découpe des modules.
Périmètre : ce fichier. Méthode : lecture des fichiers listés en §5, extraction
mécanique des routes de `services/pipeline/server.mjs`, commandes rejouées.
Aucun service n'a été démarré hors test. Ce qui n'est pas dans un fichier est
écrit `inconnu`.

---

## 1. Services HTTP du dépôt

| Service | Fichier d'entrée | Écoute | Script npm | Preuve |
|---|---|---|---|---|
| Pipeline (« La Source ») | `services/pipeline/server.mjs` | `127.0.0.1:4190` | `npm run source` | `_src/server.mjs:104-105` ; `_src/services-README.md` |
| StarNet | `services/starnet/server.mjs` | `4180` annoncé | `npm run starnet` | `_src/services-README.md` ; fichier d'entrée **non lu ici** |
| Hub | `services/hub/server.mjs` | `inconnu` | `inconnu` | **non vérifié ici** |
| MCP « coffre » | `mcp/sextant-3d/server.mjs` | stdio | `node mcp/sextant-3d/server.mjs` | `_src/MCP-COFFRE.md` |
| **API des registres (nouvelle)** | `services/registers/server.mjs` | `0.0.0.0:4310` (`PORT`, `REGISTERS_PORT`) | aucun script npm (package.json non modifié) | `services/registers/server.mjs` |

`package.json` n'a pas de copie locale : les scripts ci-dessus viennent de
`_src/services-README.md`, pas du `package.json`. Pour `hub`, rien ne l'atteste.

---

## 2. Routes réelles de `services/pipeline/server.mjs`

Comptage mécanique : 40 comparaisons `pathname ===`, 3 préfixes, la boucle
`libraries`/`pharmacies` (×2), la regex `atlas/<layer>/…` (×2) et le 404 `/api/*`
→ **46 routes effectives**. Ce comptage n'est pas une garantie d'exhaustivité.

| Groupe | Routes | Réponses |
|---|---|---|
| Statique et diagnostic | `GET /`, `/index.html`, `/ingestion`, `/station.css`, `/health` | fichiers de `static/` ; `{ok, service:'pipeline', pid, uptime, worker}` |
| Catalogue et journal | `GET /api/pipeline/status`, `/log`, `/datasets`, `/ingestion`, `/ingestion/log`, `/ingestion/count` | catalogue, journal, mesure ; `503 COUNT_FAILED`, `503 STARNET_UNAVAILABLE` |
| Orchestration | `POST /api/pipeline/scan`, `POST /api/pipeline/run` | scan ou lecture StarNet ; `503 PIPELINE_SCAN_FAILED`, `503 PIPELINE_RUN_FAILED` |
| MCP | `GET`/`POST /api/pipeline/mcp` | `serverInfo`, `tools`, `resources` ; appel JSON-RPC |
| Sources | `GET /api/pipeline/sources`, `/provider/<id>/…`, `/sources/ckan/analysis` | proxy ; `404 PROVIDER_UNKNOWN`, `400 CKAN_PORTAL_REQUIRED` |
| Atlas | `GET /api/pipeline/atlas`, `/atlas/sql/status`, `/atlas/discover`, `/atlas/<layer>/status`, `/atlas/<layer>/points`, `/layers` | couches, points, état SQLite ; `503 ATLAS_LAYER_UNAVAILABLE`, `502 ATLAS_DISCOVERY_FAILED` |
| Couches géographiques | `GET /api/pipeline/gdp|defibrillators|libraries|pharmacies|macro|businesses/{status,points}` | points et état ; `503 *_UNAVAILABLE` |
| CKAN | `GET /api/pipeline/ckan/{status,survey,catalog,inspect,records,points,services,geojson}`, `POST /ckan/extract` | silo CKAN ; `400`/`502`/`503` par route |
| Passerelle | `GET /api/pipeline/macro/*`, `/businesses/*` | relais StarNet ; `503 STARNET_UNAVAILABLE` |
| Inconnu | `/api/*` | `404 {error:'Unknown pipeline route'}` |

**Conclusion de lecture :** ce serveur ne sert aucun registre d'entreprises. Il
sert le globe, l'orchestration du crawl et le MCP. Il n'a ni pays, ni source de
registre, ni canal, ni entité, ni état de preuve.

---

## 3. Ce qui tourne / ce qui est mort / ce qui n'a jamais été fait

| Affirmation | Statut réel |
|---|---|
| `services/pipeline/server.mjs` répond | **non observé ici** : aucun processus démarré hors test |
| `services/starnet/server.mjs` répond | **non observé ici** ; fichier non lu |
| `services/hub/server.mjs` | **inconnu** : ni port, ni commande, ni lecture |
| `mcp/sextant-3d/server.mjs` | annoncé testé 18/18 dans `_src/MCP-COFFRE.md`, **non reproduit ici** |
| Routes mortes du pipeline | **inconnu** : aucune trace de suppression dans les fichiers lus |
| API de registres d'entreprises | **n'existait pas avant cette cellule** : aucune route ne lisait `chain/` |
| `services/registers/` (nouvelle API) | mesuré : `node --test services/registers/*.test.mjs` → **24 tests, 24 passés, 0 échec** |

### Sorties de chaîne disponibles

| Pays | Fichiers | Mesure |
|---|---|---|
| AO (Angola) | `step1-sources.json`, `step2-sources-validees.json`, `step3-dossier.json` | 27 sources au maillon 1 ; maillon 2 : 21 confirmées, 4 corrigées, 0 rejetée, 2 non vérifiables, **19 utilisables** ; maillon 3 : `state: catalogued`, plafond atteint, 30 affirmations |
| AU (Australie) | `step1-sources.json` (6) + `step1-sources-part2.json` (8, partie 2/4) | maillon 1 annonce 30 sources ; **aucun maillon 2, aucun dossier** |

Conséquence : AO est servi avec un état atteint ; AU seulement avec
`state.reached: null` et `usable: null`. Un booléen « utilisable » écraserait
cette différence.

---

## 4. Écarts entre l'existant et ce que la cellule devait livrer

| Exigence | Existant avant | Écart |
|---|---|---|
| Lecture d'un pays (identité, opérateur, état, plafond) | rien | `/v1/jurisdictions/{iso2}` |
| Sources (URL, preuve, code HTTP, date, utilisable) | rien | `/v1/jurisdictions/{iso2}/sources` + état à 3 valeurs |
| Canaux d'accès | rien | `/v1/jurisdictions/{iso2}/channels` |
| Entité d'entreprise | rien | `/v1/entities` + provenance |
| Erreurs propres, 404 et 422 | pipeline : 404 JSON minimal, 400/502/503, **aucun 422** | contrat d'erreur unifié |
| OpenAPI | **aucune** dans les fichiers lus | `services/registers/openapi.json` |
| README de lancement français | `services/README.md` décrit le pipeline | README dédié |
| Tests en une commande | non exécutés ici pour le pipeline | 24 tests dédiés |
| CI sur poussée et PR | `.github/workflows/starnet-runtime.yml` (non lu) | workflow dédié, non destructif |

Le 422 est réel : `GET /v1/jurisdictions/ANGL` n'est ni un 404 (la route existe)
ni un 500.

---

## 5. Preuves

- `_src/server.mjs` (1 509 lignes, copie de `services/pipeline/server.mjs` sur
  `main`) : en-tête 1-22, imports 23-66, constantes 70-123, `serveStatic`
  601-633, `notFound` 636-643, `route()` 645-1461, écoute 1463-1500.
- `_src/atlas.mjs` (2 953 lignes) : `COUNTRY_LABELS` 49, `ATLAS_SOURCE_LAYERS`
  1760, `atlasStatus` 2213, `atlasCatalog` 2502, `countryAnalysis` 2669.
  Aucun registre d'entreprise dans ce module.
- `_src/CHAINE-AO.md` : contrat des 3 maillons et plafonnement (§4).
- `_src/MCP-COFFRE.md` : `mcp/sextant-3d/server.mjs`, stdio, 18 tests annoncés.
- `_src/services-README.md` : ports 4173 / 4180 / 4190, commandes `npm run …`.
- `_src/CONTEXTE.md`, `_src/INDEX.md` : cadrage, 6 volumes, 112 notes ; aucune
  route d'API.
- `chain/AO/step1-sources.json` (`produced_at`, 27 `sources`),
  `step2-sources-validees.json` (`counts`, 19 `usable_for_dossier`,
  `ceiling: catalogued`), `step3-dossier.json` (`state`,
  `state_ceiling_reached`, 30 `claims`), `chain/AU/step1-sources.json`
  (`counts` 30, 6 sources), `chain/AU/step1-sources-part2.json` (8 sources).
- Mesures du service : `node --check` sur les modules (OK), 24/24 tests,
  `PORT=4324 node services/registers/server.mjs` → 2 pays, 1 entité, 6 fichiers.

## 6. Contradictions à trancher

1. `_src/services-README.md` annonce `npm run socle` pour le globe (4173) alors
   que `services/pipeline/server.mjs` est « La Source » (4190).
2. Le contrat `docs/CHAINE-AO.md` nomme le maillon 3 `step3-dossier.md` ; la
   sortie versionnée est `chain/AO/step3-dossier.json`.
3. Le contrat du maillon 2 promet `retested_at`/`retest_http_code` ; le fichier
   réel porte `at`/`http`. L'API accepte les deux.
4. Les affirmations du dossier AO portent le préfixe `AF-` (hérité de
   l'Afghanistan). L'entité qui cite `AF-07` l'explique dans sa provenance.
5. `counts.channels` compte les sources typées (27), pas les canaux testés du
   dossier (`channels_tested: 14`). Deux mesures différentes, documentées dans
   le README.
