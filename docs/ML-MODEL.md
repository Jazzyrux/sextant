# Le modèle ML maison

Sextant entraîne lui-même ses classifieurs. Il n'y a ni GPU, ni serveur de
modèle, ni clé d'API : les artefacts sont deux fichiers JSON et le score est une
arithmétique locale, exécutée à l'identique dans le navigateur, dans le serveur
Node et dans le Worker publié.

| Artefact               | Fichier                                            | Taille  | gzip   | Contenu                                                 |
| ---------------------- | -------------------------------------------------- | ------- | ------ | ------------------------------------------------------- |
| Secteur général        | `services/starnet/agents/models/sector-model.json` | 1,93 Mo | 213 Ko | 18 secteurs, 12 000 jetons, priors + vraisemblances     |
| Spécialistes verticaux | `services/starnet/agents/models/specialists.json`  | 0,98 Mo | 372 Ko | 10 détecteurs un-contre-le-reste, 12 000 jetons de fond |

## Ce qui est entraîné, et sur quoi

Les deux modèles sont des Naive Bayes multinomiaux sur les **jetons du nom**
d'entreprise (mots de 3 lettres et plus, plus les bigrammes). Le corpus est le
registre norvégien Enhetsregisteret (Brreg, licence NLOD 2.0) : nom → code NACE →
secteur. La validation porte sur un dixième du corpus mis de côté (le reste est
l'entraînement), jamais sur les lignes vues à l'entraînement.

| Modèle       | Version                         | Entraîné le | Lignes                                         | Vocabulaire | Classes      |
| ------------ | ------------------------------- | ----------- | ---------------------------------------------- | ----------- | ------------ |
| Secteur      | `sector-nb-2026-11-12-933759`   | 2026-11-12  | 1 181 039 (933 759 train / 103 836 validation) | 12 000      | 18           |
| Spécialistes | `specialists-2026-11-12-932163` | 2026-11-12  | 932 163 documents, 3 546 525 jetons            | 12 000      | 10 verticaux |

### Métriques réelles du modèle sectoriel

| Mesure                         | Valeur |
| ------------------------------ | ------ |
| Exactitude (validation)        | 0,5054 |
| Macro-F1                       | 0,4174 |
| Classe majoritaire (référence) | 0,2898 |

Le modèle bat la référence de 21,6 points d'exactitude, et il est présenté comme
ce qu'il est : un **repli** quand la règle sectorielle ne sait pas, pas un
oracle. `classifyCompanyName` n'est appelé que sur le bucket `other`, et chaque
prédiction porte sa confiance, sa marge et la version du modèle.

### Métriques réelles des dix détecteurs verticaux

Seuil de production : F1 ≥ 0,35. Un détecteur en dessous reste au laboratoire,
apparaît avec `status: "lab"` et **n'a pas de prix** : le catalogue ne vend pas
ce que les métriques ne soutiennent pas.

| Vertical     | Documents | F1    | Précision | Rappel | Seuil | Base  | Statut     |
| ------------ | --------- | ----- | --------- | ------ | ----- | ----- | ---------- |
| services     | 269 641   | 0,604 | 0,568     | 0,644  | 0,3   | 0,289 | production |
| realestate   | 107 295   | 0,563 | 0,543     | 0,584  | 0,4   | 0,115 | production |
| construction | 70 917    | 0,492 | 0,440     | 0,557  | 0,4   | 0,076 | production |
| health       | 57 615    | 0,465 | 0,412     | 0,535  | 0,4   | 0,062 | production |
| logistics    | 34 577    | 0,421 | 0,546     | 0,342  | 0,8   | 0,037 | production |
| retail       | 43 150    | 0,251 | 0,197     | 0,347  | 0,4   | 0,046 | lab        |
| industry     | 25 282    | 0,183 | 0,185     | 0,182  | 0,8   | 0,027 | lab        |
| tech         | 33 364    | 0,164 | 0,113     | 0,294  | 0,4   | 0,036 | lab        |
| finance      | 14 844    | 0,123 | 0,076     | 0,312  | 0,6   | 0,016 | lab        |
| food         | 4 363     | 0,040 | 0,022     | 0,220  | 0,8   | 0,005 | lab        |

## Où vit le code

| Rôle                                                                         | Fichier                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Tokenizer + les deux scores (aucun `node:*`, aucun réseau)                   | `services/starnet/agents/modelInference.js`                   |
| Chargement de l'artefact sectoriel (fichier, ou `GEV_SECTOR_MODEL`)          | `services/starnet/agents/sectorModel.js`                      |
| Chargement de l'artefact des verticaux (fichier, ou `GEV_SPECIALISTS_MODEL`) | `services/starnet/agents/specialists.js`                      |
| Entraînement du secteur                                                      | `scripts/train-sector-model.mjs` (`npm run train:sector`)     |
| Entraînement des verticaux                                                   | `scripts/train-specialists.mjs` (`npm run train:specialists`) |
| Route de l'édition publiée                                                   | `server/site/api/model.js`                                    |

`modelInference.js` existe pour une raison précise : `sectorModel.js` et
`specialists.js` lisent un fichier avec `node:fs`, ce qu'un Worker ne peut pas
faire. Le calcul, lui, est portable — il est donc isolé, et les deux chargeurs
comme le Worker l'appellent. Il n'y a **qu'un seul** tokenizer : le changer
invalide les deux artefacts, et il est aussi celui que lisent les scripts
d'entraînement.

## Contrat HTTP de l'édition publiée

Aucune clé, aucun amont, aucun `node:*` : les artefacts sont importés en JSON
(`import … with { type: 'json' }`) et le Worker score en mémoire.

```http
GET /api/model
```

```json
{
  "edition": "published",
  "inference": {
    "family": "multinomial-naive-bayes",
    "features": "company-name tokens (words of 3+ letters, plus bigrams)",
    "runtime": "in-process, no key, no network",
    "productionF1": 0.35
  },
  "sector": { "available": true, "version": "sector-nb-…", "vocabulary": 12000, "classes": 18, "metrics": { "accuracy": 0.5054, "macroF1": 0.4174, "majorityBaseline": 0.2898, "perClass": { … } } },
  "specialists": { "available": true, "verticals": 10, "production": 5, "metrics": { … } },
  "classes": 18,
  "productionVerticals": 5,
  "api": { "classify": "/api/model/classify?name=…" },
  "provenance": { "source": "brreg.jsonl.gz", "licence": "NLOD 2.0 (Brreg Enhetsregisteret)" }
}
```

```http
GET /api/model/classify?name=DNB%20BANK%20ASA&limit=5
```

```json
{
  "edition": "published",
  "name": "DNB BANK ASA",
  "sector": { "sector": "finance", "confidence": 0.99, "margin": 12.3, "second": "services", "tokens": 5, "modelVersion": "sector-nb-…" },
  "specialists": [ { "id": "finance", "label": "Finance & assurance", "probability": 0.82, "status": "lab", "metrics": { … } } ],
  "sectorModelVersion": "sector-nb-…",
  "specialistModelVersion": "specialists-…"
}
```

- `limit` borne la liste des verticaux (1 à 10, défaut 5), triée par probabilité décroissante.
- `name` vide, blanc ou > 200 caractères → `400` (`missing_name`, `name_too_long`) ; jamais de prédiction inventée.
- `POST` → `405` ; sous-route inconnue → `404`.
- La réponse est identique octet pour octet à deux appels identiques : aucun état, aucune graine.
- Un test compare les probabilités de la route à celles de `classifySpecialists` (édition Node) : les deux éditions ne peuvent pas diverger sans casser le test.

### Ce que ça coûte au Worker

Les deux artefacts ajoutent 2,91 Mo au bundle (585 Ko compressés), sous la limite
de 10 MiB du Worker. Si un jour le budget se resserre, la réduction honnête est
de garder les 12 000 jetons du secteur et de tronquer les `tokenCounts` de chaque
vertical à ses K jetons les plus spécifiques — jamais de remplacer le modèle par
des règles déguisées en modèle.

## Réentraîner

```bash
# 1. le corpus (nom, org, nace) gzippé, une ligne JSON par société
ls .gev/datasets/brreg.jsonl.gz

# 2. les deux artefacts
npm run train:sector        # → services/starnet/agents/models/sector-model.json
npm run train:specialists   # → services/starnet/agents/models/specialists.json

# 3. les tests qui vérifient que le modèle battra toujours la référence
node --test services/starnet/agents/sectorModel.test.mjs services/starnet/agents/specialists.test.mjs
```

Les deux scripts écrivaient par défaut dans `server/agents/models/`, un dossier
qui n'existe plus depuis le déplacement vers `services/starnet/agents/models/` :
un réentraînement produisait des fichiers que personne ne chargeait. Les deux
valeurs par défaut sont corrigées ; sans `--out`, l'artefact va maintenant là où
le code le lit.

Le corpus `brreg.jsonl.gz` n'est pas versionné (il pèse plusieurs giga-octets) :
sans lui, les scripts s'arrêtent proprement avec `missing … ; run prepare:brreg
first`. La chaîne d'entraînement a été rejouée de bout en bout sur un corpus
synthétique (20 000 lignes, 20 codes NACE) pour prouver qu'elle produit bien les
deux artefacts, leurs métriques et leurs rapports.

## Limites assumées

- Le nom seul : ni description, ni NACE, ni effectif à l'inférence. C'est ce qui
  explique une exactitude de 0,51 et pas 0,9 — et c'est pour ça que la règle
  sectorielle reste prioritaire.
- Le corpus est norvégien : les jetons sont norvégiens, et un nom français
  (« BOULANGERIE DUPONT ») tombe souvent sur `other`. Un corpus français
  (Sirene) est le prochain gain réel, pas un changement d'algorithme.
- Cinq verticaux seulement sont vendables. Les cinq autres restent visibles,
  mesurés, et explicitement non vendus.
- Aucune donnée personnelle : seulement des raisons sociales publiques.
