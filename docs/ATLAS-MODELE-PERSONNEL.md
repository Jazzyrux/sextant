# ATLAS — modèle personnel de politique d’appels d’outils

Modèle compact entraîné pour de vrai sur CPU à partir des catalogues réels du dépôt, branché dans le MCP maison (`mcp/sextant-3d/server.mjs`) et dans le chat agent (`/api/ai/chat`) avec repli propre. Aucune réponse n’est écrite en dur : le modèle lit des traits de la demande et des poids versionnés, et le serveur MCP / le Worker ne contiennent aucun identifiant de couche, de cas ou de lieu.

## 1. Audit chiffré (18 décembre 2026)

Machine de travail : 4 vCPU, 15 GiB de RAM, 29 GiB libres, pas de GPU (`nvidia-smi` absent). Python 3.12.3 avec pip 24, mais **aucun paquet d’apprentissage installé** (ni numpy, ni PyTorch, ni ONNX, ni scikit-learn). Node 24.22.1, gcc/g++ présents. Aucun téléchargement de modèle géant n’a été fait : le réseau n’était pas nécessaire.

Existant du dépôt : MCP maison `mcp/sextant-3d/server.mjs` (48 tests), chat agent `/api/ai/chat` dans `scripts/site-worker.mjs`, runtime d’outils `scripts/atlas-ai-outils.mjs`, simulation `scripts/atlas-simulation.mjs`, catalogue de cas `public/atlas/catalogue-cas/` (10 000 cas, 20 familles, 52 sources), couches 207, 13 848 sources live en 70 shards, 239 skills, 8 serveurs MCP, 6 connecteurs. Le corpus d’invention v2 (`data/atlas/invention/cases-pass-01.jsonl`) contient **3 200 cas français** `ATLX-000001` à `ATLX-003200` avec le référentiel `scripts/atlas-cases-metiers.mjs` (80 secteurs, 5 contraintes métier réelles par secteur, soit 400 contraintes). Le réentraînement v2 a été poussé en `3bab6cbb` ; cette étape consolide ses têtes faibles sans modifier le corpus.

Options crédibles :
- Python/PyTorch : impossible sans installer de grosses dépendances et sans GPU pour un modèle de langage ; écarté.
- Petit modèle de politique en Node.js pur, sans dépendance : traits creux hachés + têtes linéaires softmax, SGD déterministe, poids JSON versionnés. C’est la voie retenue : réellement entraînée, reproductible, ~6,3 Mo, inférence en quelques millisecondes, utilisable dans le Worker sans `fs`.

## 2. Jeu de données (`scripts/atlas-modele-dataset.mjs`)

Généré dynamiquement depuis les référentiels réels, graine `20261218` :
- couches : `public/data/atlas-zones/inventory.json`, `public/data/layers/index.json`, catalogue IA et flux zone/WFS (routes de `AI_ROUTE_WHITELIST`, référentiels `ZONE_REFERENTIAL_NAMES`, calculs `COMPUTE_ROUTES`) ;
- cas : les 10 000 cas de `public/atlas/catalogue-cas/` (simulation et recherche de cas) et les 3 200 cas français du corpus d’invention v2 lus via `data/atlas/invention/index.json` ; le lecteur conserve `acteur`, `secteur`, `type_demande`, `contrainte_determinante`, `contraintes_metier`, `zone`, `type_calcul`, `sortie_attendue`, `sources`, `difficulte` et n’accepte que `langue === 'fr'` ;
- sources : 52 sources du catalogue des cas, connecteurs, serveurs MCP, 239 skills et un échantillon déterministe de 90 sources live (6 shards sur 70) ;
- découverte automatique de tout corpus JSON/JSONL supplémentaire sous `public/atlas/` et sous `data/atlas/invention/`.

Enrichissement de l’étape de consolidation (toujours dérivé des catalogues ou des champs du corpus, aucune table écrite à la main) :
- `simulation-invention` : chaque cas cible `atlas_simulation` avec `{ type: type_calcul, zone: zone }`. Cinq variantes d’entraînement par cas (formulations dérivées de `sortie_attendue`, du type découpé en mots, de l’acteur, du secteur et de la contrainte déterminante) vont **uniquement au train** : la validation invention reste les 474 demandes réelles du corpus. **14 796 variantes** retenues (0 doublon).
- `skill` : 8 formulations déterministes par skill (239 skills) au lieu de 2 → **1 912 exemples** (272 en validation).
- `lecture-couche` : 5 formulations × 2 communes réelles par couche (207 couches) au lieu d’une seule → **2 060 exemples** (271 en validation).
- `recherche-couches` : 5 formulations par couche + variante géométrie → **1 190 exemples** (160 en validation).
- `affichage-zone` : formulations `Affiche … dans …`, `Montre … sur …`, `Affiche la couche … sur …`, `Affiche <court> dans le <département sans code>` pour les couches WFS/flux → **5 656 exemples** (893 en validation).
- `action-carte` : `Affiche la couche …`, `Montre la couche …`, `Affiche … sur la carte`, `Charge le jeu de données …`, `Cadre … et affiche …` pour tous les départements → **2 444 exemples** (350 en validation).
- `liste-couches` : **60 formulations** (10 en validation) ; `referentiels` : 16 formulations × 2 référentiels réels (`naf`, `effectif`) = **32 exemples** (5 en validation).

Résultat final : **49 494 exemples** (**44 402 train / 5 092 validation** strictement séparés), dont 34 698 exemples de base et 14 796 variantes d’invention en train. 339 doublons ignorés, 12 conflits écartés, 21 exemples de validation déplacés en train car étiquettes jamais vues en train. Les 21 outils sont couverts : simulation 30 191 (dont 17 996 exemples `simulation-invention`), cas 3 334, carte 2 854, WFS zone 2 828, flux zone 2 828, lecture de couche 2 060, skills 1 912, recherche de couches 1 190, géocodage 615, recherche de sources 478, globe 410, fiche de lieu 410, sélection 206, liste des couches 60, référentiels 32, trajet 29, sources zone 21, itinéraire 18, MCP 8, connecteurs 6, calculs 4. Les cibles et gabarits sont dérivés des exemples : 19 gabarits, 1 676 classes `cible` par outil (dont 42 pour `atlas_simulation`), 439 classes `cible2`. Les identifiants `ATL-xxxxx` sont recopiés depuis la demande (mécanisme de copie générique).

Empreintes SHA-256 : train `cf5f678b8d66a610a9535a5785d16e4f012324510a6287e470ac26b14e4ca4a8`, validation `2d8f65e1cff5b5cebe95f6d6e6d8078195a86fad8dc75a2a91f2a75dadf06bcf`.

## 3. Entraînement réel (`scripts/train-atlas-policy.mjs`)

Architecture : 5 têtes softmax linéaires sur traits creux hachés (unigrammes + bigrammes, dimension 384) — `outil` (21 classes), `couche` (207), `parametres`/gabarit (19), `cible` par outil (total 1 676), `cible2` par outil (total 439), soit 2 362 classes. Prior de copie générique sur `cible`/`cible2`, sans table en dur : bonus 2,5 si la forme normalisée de l’étiquette (ou sa partie après un préfixe `repo:`, `atlas:`…) est dans la demande, ou si tous ses mots significatifs y sont (pluriel simple et préfixe de mot acceptés). SGD déterministe, lr initial 0,8, 30 époques, seuil de confiance 0,45.

Commande : `node scripts/train-atlas-policy.mjs` (génère le jeu, entraîne, réévalue le modèle sérialisé et relu). Durée mesurée : **208,5 s** sur 4 vCPU. Poids : `public/data/atlas-policy/policy-model.json` (6 339 676 octets, version `atlas-policy-1.0.0`, `entraineLe` 2026-12-18T04:04:12.495Z). Rapport : `public/data/atlas-policy/training-report.json`.

### Avant / après sur la validation séparée (5 092 exemples)

| Mesure | Avant (poids nuls) | Après | Gain |
| --- | ---: | ---: | ---: |
| Exactitude outil | 9,72 % | 100,00 % | +90,28 pts |
| Exactitude couche | 0,12 % | 100,00 % | +99,88 pts |
| Exactitude gabarit | 0,20 % | 100,00 % | +99,80 pts |
| Paramètres exacts | 0,20 % | 99,98 % | +99,78 pts |
| Combinaison (outil + couche + paramètres) | 0,00 % | 99,98 % | +99,98 pts |

Comparaison directe avec le modèle v2 précédent (`3bab6cbb`) sur **la même validation finale** (5 092 exemples, même runtime) :

| Mesure | Modèle v2 | Modèle v3 | Écart |
| --- | ---: | ---: | ---: |
| Exactitude outil | 97,94 % | 100,00 % | +2,06 pts |
| Exactitude couche | 99,65 % | 100,00 % | +0,35 pt |
| Paramètres exacts | 95,37 % | 99,98 % | +4,61 pts |
| Combinaison | 95,37 % | 99,98 % | +4,61 pts |
| Replis (confiance < 0,45) | 329 | 28 | −301 |

Courbe (validation, extrait) : époque 1 → outil 99,94 / couche 96,13 / paramètres 93,09 / combiné 92,91 ; époque 5 → 100 / 99,94 / 99,00 / 99,00 ; époque 10 → 100 / 100 / 99,78 / 99,78 ; époque 20 → 100 / 100 / 99,96 / 99,96 ; époque 30 → 100 / 100 / 99,98 / 99,98. `repli` signalé sur 28 exemples de validation.

Détail par famille après consolidation (n, outil %, paramètres %, combiné %), avec le modèle v2 sur la même validation pour les familles ciblées :

| Famille | n val | v2 combiné | v3 outil / paramètres / combiné |
| --- | ---: | ---: | ---: |
| skill | 272 | 97,79 % | 100 / 100 / 100 |
| lecture-couche | 271 | 65,31 % | 100 / 100 / 100 |
| recherche-couches | 160 | 78,75 % | 100 / 100 / 100 |
| liste-couches | 10 | 20,00 % | 100 / 100 / 100 |
| référentiels | 5 | 20,00 % | 100 / 100 / 100 |
| simulation-invention | 474 | 99,58 % | 100 / 99,79 / 99,79 |
| affichage-zone | 893 | 95,07 % | 100 / 100 / 100 |
| action-carte | 350 | 87,43 % | 100 / 100 / 100 |
| Toutes les autres familles | — | 100 % | 100 / 100 / 100 |

## 4. Branchement

### MCP maison (`mcp/sextant-3d/server.mjs` + `modelePersonnel.mjs`)

- Outil `atlas_modele_personnel { demande, seuil_confiance? }` : lit `public/data/atlas-policy/policy-model.json` (ou `ATLAS_POLICY_MODEL`), rend `{ etat:'ok', disponible, repli, raison, proposition:{ outil, couche, parametres, confiance:{ globale, outil, couche, parametres, cible }, alternatives }, modele:{ nom, version, chemin, fiche }, conseil?, source, path }`.
- Si le fichier est absent, illisible ou invalide : `etat:'ok'`, `disponible:false`, `repli:true`, `raison:'modele_indisponible'`, `proposition:null`, `conseil` vers les outils ordinaires ; l’erreur MCP (`isError`) n’est pas déclenchée, le reste du serveur continue.
- Si la confiance est sous le seuil : `proposition` rendue quand même, `repli:true`, `raison:'confiance_faible'`, `conseil` de vérification.
- Ressource `atlas://modele-personnel` : fiche JSON (version, architecture, classes, métriques avant/après, chemins, usage). En cas de modèle absent : contenu `indisponible` honnête.

### Chat agent (`scripts/site-worker.mjs`)

- Outil déclaré dans le catalogue `aiToolCatalog`, dans `aiChatToolDefinitions` (filtrable par `enabledTools`) et exécuté par `aiModelePersonnelExecuter` via le runtime pur `scripts/atlas-ai-outils.mjs` (aucun `fs` dans le Worker : lecture de l’asset `/data/atlas-policy/policy-model.json` par `env.ASSETS.fetch`). Non modifié par cette étape.
- Provenance par défaut `atlas_modele_personnel` → `/data/atlas-policy/policy-model.json`.
- Même contrat de repli que le MCP : `ok:true` avec `disponible:false` / `repli:true` et `conseil` si le modèle manque ou si la confiance est faible ; le chat poursuit normalement, l’outil n’est jamais bloquant.
- Le prompt système invite à appeler `atlas_modele_personnel` pour une demande complexe, puis à poursuivre avec `atlas_search_layers` et les outils ordinaires si `repli:true`.

## 5. Tests et vérifications

- `tests/atlas-modele-personnel.test.mjs` : génération déterministe, séparation train/validation, couverture des 21 outils, lecture du corpus d’invention v2 (3 200 cas français uniquement, 400 contraintes métier, 42 types, 14 décisions, cible `{type, zone}` exacte), variantes d’invention en train seulement rattachées à des couples type+zone réels, couverture élargie de `skill`, `lecture-couche`, `recherche-couches`, `liste-couches`, `referentiels` (total et validation), zéro identifiant hardcodé, poids et métriques versionnés, inférence réelle (WFS Landes, flux zone DVF Landes, simulation avec copie `ATL-00001`, cas d’invention v2, skill repo copié génériquement, paraphrase libre « Affiche les routes du département des Landes » résolue), repli confiance faible / modèle absent, outil et ressource MCP, outil chat en SSE avec modèle présent puis absent.
- `mcp/sextant-3d/server.test.mjs` : liste d’outils (`atlas_modele_personnel`), appel réel, ressource `atlas://modele-personnel`, repli modèle absent (`ATLAS_POLICY_MODEL`) et confiance faible.
- Vérifications exécutées à l’état final le 18 décembre 2026 : ciblés `tests/atlas-modele-personnel.test.mjs` 4/4 ; MCP `node --test mcp/sextant-3d/*.test.mjs` 48/48 ; suite complète `node scripts/run-unit-tests.mjs` : 36/36 lots, 15 095 tests, 15 090 pass, 0 échec, 5 ignorés, code de sortie 0 ; `npm run lint`, `npm run lint:atlas`, `npm run check:boundaries`, `npm run build` tous verts ; apprentissage écrit dans le coffre via `coffre_apprendre` et `apprentissages-index.mjs --check` à jour.

## 6. Limites et restes honnêtes

- Ce n’est **pas un modèle de langage** : c’est un petit classifieur linéaire de politique d’appels d’outils entraîné sur les formulations et le vocabulaire des générateurs. Les 99,98 % de validation mesurent des exemples i.i.d. du même générateur, pas la robustesse générale à des paraphrases libres.
- Il reste **1 erreur sur 474 cas d’invention réels** (99,79 %) : `stress_foncier` prédit `reseau_partenaires` sur un cas d’Aveyron, dont le libellé de sortie « Pression et disponibilité foncière » ne partage aucun mot avec le code du type ; le texte de l’archétype (« réseau de courtage ») tire vers un autre type. C’est la seule faiblesse chiffrée restante dans la validation.
- Les familles `liste-couches` (10 exemples de validation) et `référentiels` (5) ont maintenant des effectifs exploitables, mais restent petites : un seul cas d’erreur y pèserait 10 à 20 points.
- Les variantes d’invention (14 796) sont des formulations dérivées du corpus et restent dans le train ; la validation invention garde les 474 demandes réelles d’origine, ce qui rend la comparaison v2 → v3 directe sur cette famille.
- La paraphrase libre « Affiche les routes du département des Landes » est désormais résolue avec confiance (0,9414, sans repli) grâce au vocabulaire élargi et à la copie par mots ; le repli `confiance_faible` reste testé sur des demandes hors sujet (`bonjour`, seuil 0,99) et le repli `modele_indisponible` sur un asset absent.
- Seules 90 sources live (6 shards sur 70) et 52 sources du catalogue de cas sont représentées comme cibles ; les 13 848 sources ne sont pas toutes individualisées dans le jeu.
- Pas de GPU, pas de PyTorch/ONNX ; aucun appel réseau pour l’entraînement, aucun téléchargement de modèle, `site-deploy.json`, `public/atlas/`, `scripts/site-worker.mjs` et le corpus d’invention non modifiés, site non publié.
