# Feuille de route

La feuille de route est de la **donnée**. Un fichier = une phase. Un item dit
**comment il est observé**, et l'état est recalculé à chaque lecture.

Règle centrale, et c'est la seule qui compte : **un fichier présent ne compte
jamais comme un item livré.** Le projet a déjà livré un import dupliqué qui
faisait planter le serveur au démarrage alors que tous les fichiers étaient là.
Seule une **mesure tenue** met un item dans le pourcentage.

## Où

| Dossier | Rôle |
| --- | --- |
| `data/roadmap/` | phases livrées avec le projet, versionnées |
| `.gev/roadmap/` | même format, écrit à l'exécution |
| `.gev/roadmap/evidence.json` | la preuve d'exécution, écrite par un agent |

`GEV_ROADMAP_DIRS` (chemins séparés par `,` ou `;`) remplace la liste.

## Une phase

```json
{
  "phase": 1,
  "id": "fondation-mondiale",
  "label": "Phase 1 — Fondation mondiale",
  "window": "0–3 mois",
  "gate": "100 questions d’or, 90 % avec source, recherche sous 2 s au p95",
  "items": []
}
```

Une phase sans item est **rejetée** : une phase vide n'est pas une phase.

## Un item

```json
{
  "id": "ingestion-bulk-avec-lineage",
  "title": "Ingestion bulk avec lineage",
  "ask": "un dump ingéré reste rejouable et auditable",
  "pillar": "données",
  "source": "prompt maître §45.5",
  "proof": { "probe": { "module": "services/starnet/agents/bulkImport.js" } }
}
```

`proof` est l'une des trois observations que l'app sait faire :

| Forme | Ce que ça prouve | Statut |
| --- | --- | --- |
| `{ "measure": "withoutRecipe", "op": "==", "value": 0 }` | un compte réel, tenu aujourd'hui | `shipped` / `partial` |
| `{ "probe": { "module": "…", "exports": ["…"] } }` | le module s'importe et expose ce qu'il promet | `loaded` / `broken` |
| `{ "file": "…" }` | le fichier est dans le dépôt | `present` |

`op` : `==`, `>=`, `<=`, `>`, `<`. Rien d'autre.

Trois champs disent la vérité d'un item qui n'est pas livré : `blocked` (licence,
clé, décision humaine, déploiement), `note` (personne ne l'observe), `intent`
(l'item peut devenir un objectif exécutable).

## Les huit statuts

| Statut | Sens | Compte comme livré |
| --- | --- | --- |
| `shipped` | une mesure tenue le prouve | **oui** |
| `partial` | la mesure existe, la cible n'est pas atteinte | non |
| `loaded` | un agent a chargé le module ; le comportement n'est pas mesuré | non |
| `present` | le code est là, personne ne l'a chargé | non |
| `broken` | le module ne s'importe pas, ou sort tout seul | non |
| `todo` | le fichier attendu n'existe pas | non |
| `blocked` | dépend d'une licence, d'une clé, d'une décision | non |
| `unmeasured` | aucune observation déclarée | non |

`progress` d'une phase = `shipped / items`. Un item `loaded` ou `present` est
affiché, expliqué, et **exclu du compte** : c'est ce qui empêche une phase de
dire « 91 % » quand rien n'est prouvé en marche.

## La preuve d'exécution

Chaque item qui déclare une `probe` est chargé par la **sentinelle**, un rôle du
quart de nuit. Le module est importé **dans un processus à part** — un script qui
appelle `process.exit(1)` à l'import ne doit pas tuer le serveur qui le sonde —
puis le résultat est écrit dans `.gev/roadmap/evidence.json` :

```json
{ "probes": { "ingestion-bulk-avec-lineage": { "ok": true, "exports": 7, "at": 1795… } } }
```

- `ok: false` → l'item passe `broken`, avec l'erreur d'import.
- pas d'entrée → l'item reste `present` : personne ne l'a chargé.
- `loaded` n'est toujours pas `shipped` : charger un module ne prouve pas son
  comportement, seulement qu'il tient debout.

À la main : `POST /api/businesses/roadmap { "action": "probe" }`. Le quart le fait
seul, via l'intention `preuve-executee` (mesure `roadmapUnproven`).

## Adopter un item

Un item peut porter un objectif :

```json
"intent": { "measure": "blockedRoles", "op": "==", "value": 0, "action": "forge-skill" }
```

`POST /api/businesses/roadmap { "action": "adopt", "id": "…" }` écrit
`.gev/intentions/roadmap-<id>.json` (format dans `docs/INTENTIONS.md`). Refus,
avec leur raison : item déjà `shipped`, item sans `intent`, intention existante.

## Voir l'état

`GET /api/businesses/roadmap` renvoie les phases, chaque item avec son statut, sa
raison, sa mesure, sa preuve datée, et les totaux (`shipped`, `loaded`,
`present`, `broken`, `blocked`, `unmeasured`). L'écran « ATELIER · QUART DE
NUIT » affiche les phases, la part réellement prouvée, et un bouton pour charger
les modules sur demande.

## Phases 6 et 7 — ce qui manquait encore

La feuille de route s'arrêtait aux phases 0 à 5. Deux phases ont été ajoutées
le 21 novembre 2026, pour que le modèle qui apprend et le graphe par société ne
restent pas des idées hors du registre.

### Phase 6 — Le modèle qui apprend, et le graphe (15 items)

Corpus de collecte (`agentTrainingCorpus.js`), dataset de fine-tuning
(`agentFinetune.js`), sectorisation apprise (`sectorModel.js`), lecteurs
spécialisés (`specialists.js`), graphify par société (`intel/graph.js`),
vecteurs par entité (`vectors/embeddings.js`), déduplication par voisinage
(`agents/dedupe.js`) : ces modules sont **chargés par la sentinelle**, pas
prouvés.

Quatre items portent une mesure réelle, comptée sur disque à chaque lecture :

| mesure | valeur | attente |
|---|---|---|
| `models` | 2 | ≥ 2 — tenu |
| `graphs` | 1 | ≥ 10 |
| `datasets` | 2 | ≥ 1 — tenu |

Quatre items sont **bloqués**, nommément :

- `entrainement-local` : `training/finetune_lora.py` n'existe pas. Le pipeline
  s'arrête au dataset.
- `modeles-versionnes` : les deux modèles n'ont pas de manifeste de version.
- `evaluation-du-modele` : aucun jeu de test tenu à part du corpus.
- `extraction-de-relations` : le graphe relie du structuré ; aucun extracteur
  de relations depuis un texte n'existe.
- `boucle-collecte-modele` : aucun lien automatique collecte → corpus.

### Phase 7 — Le reste du prompt maître (12 items)

Métrique North Star, registre des risques, tarification, accessibilité,
internationalisation, packs hors-ligne, salle de crise, pages preuve,
place de marché, gouvernance, coût par réponse, observatoire public. Aucun
n'est déclaré livré : la plupart portent une note qui dit ce qui manque.

### Le cartographe

Nouveau rôle du quart (`services/starnet/agents/companyGraph.js`) : il écrit le graphe
d'une société dans `.gev/graphs/<id>.json`, avec sa date, et ne repasse jamais
sur une société déjà graphée. Objectif `graphify-societes` (mesure `graphs ≥ 10`,
priorité 92), compétence `graphifier-une-societe`.

Deux défauts trouvés en le lançant pour de vrai :

1. les identifiants de registre contiennent `:` (`annuaire:100892…`), ce qui
   écrivait un flux alternatif NTFS au lieu d'un fichier — le nom est
   maintenant assaini (`annuaire_100892….json`), l'identifiant reste intact
   dans le JSON ;
2. le graphe rend `{ graph: { nodes, edges } }` : compter `result.nodes`
   annonçait « 0 nœud » pour un graphe de 12 nœuds et 10 liens.

### Le dresseur, et le cartographe qui ne s'arrête plus à 200

`services/starnet/agents/trainingSet.js` : le quart écrit désormais lui-même le dataset de
fine-tuning depuis le carnet — traces `agent_log`, résultats `harvest_tasks`,
compétences `.agents/skills` — puis `train.jsonl` + `validation.jsonl` + un
`manifest.json` qui dit ce qui est entré. Rôle `dresseur`, objectif
`dataset-finetune` (mesure `datasets ≥ 1`, priorité 94). Un carnet sans trace est
refusé, jamais écrit à vide.

Premier passage réel : 500 traces + 1 040 résultats + 8 compétences donnent
**965 exemples d'entraînement et 170 de validation** ; `datasets = 2`, l'item
`corpus-qui-grandit` devient tenu.

`nextUngraphed` ne lit plus les 200 premiers identifiants : il parcourt le
carnet par pages (`LIMIT ? OFFSET ?`) jusqu'à trouver une société sans graphe, et
s'arrête sur un carnet entièrement graphé au lieu de tourner en rond. Un test
couvre 206 sociétés dont les 205 premières sont graphées : la 206ᵉ est trouvée.

### Le dataset suit la collecte, et le modèle apprend vraiment

**Fraîcheur mesurée.** `trainingStaleness()` compare `manifest.generatedAt` à
`MAX(agent_log.at)`. L'objectif `dataset-finetune` ne demande plus « un dataset
existe » mais `trainingStale <= 0` : dès qu'une trace est plus récente que le
manifeste, le quart réécrit `train.jsonl` + `validation.jsonl`.

Passage réel :

```
dresseur | build-training-set | ok | dataset écrit : 949 entraînement + 168 validation
                                    (500 traces, 1040 résultats)
                                    · modèle réentraîné (précision 97,6 % sur 168 validation)
```

**Un modèle entraîné ici.** `services/starnet/agents/localModel.js` : bayésien naïf
multinomial qui nomme l'agent à partir du texte d'une trace, entraîné sur
`train.jsonl`, évalué sur `validation.jsonl` (jamais sur son jeu
d'entraînement). Ce n'est **pas** un LoRA : `training/finetune_lora.py` n'existe
toujours pas. Ce qu'il prouve : une boucle complète traces → dataset → modèle →
précision mesurée, sur la machine, sans dépendance externe.

Deux pièges corrigés en regardant le chiffre : le corpus écrit
`[agent] [niveau] message`, donc prédire l'agent en lisant le texte donnait
99 % en recopiant la réponse. Les étiquettes sont masquées partout avant
tokenisation ; la précision restante (97,6 %) vient des tournures propres à
chaque agent — les traces sont très stéréotypées, ce n'est pas une preuve de
généralisation à des agents inconnus.

**`nextUngraphed` sans `limit`.** Le paramètre ne servait plus à rien depuis la
pagination ; il est supprimé, avec celui de `graphifyNext`.

**Trois actions par passage.** `STEWARD_MAX_ACTIONS = 3` : réveiller un pays est
lent, écrire un dataset et un graphe prend des millisecondes. À deux, la
fraîcheur du dataset affamait le cartographe.
