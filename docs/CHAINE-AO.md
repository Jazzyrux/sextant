# Chaîne AO — Angola (#5) : découverte → contrôle → dossier

Chaîne d'automatisation à trois maillons. **La sortie d'un maillon est l'entrée du suivant,
et rien d'autre.** Chaque maillon est produit par une cellule d'agents instanciée depuis
`docs/TEAM-PLAYBOOK.md` avec les skills de `.claude/skills/`. Aucun maillon ne lit la
conversation qui a lancé la chaîne : tout ce qui est nécessaire au maillon suivant est
écrit dans un fichier du dépôt.

> **État de ce dépôt.** Cette copie de travail ne contient pas l'arborescence ATLAS
> (`docs/TEAM-PLAYBOOK.md`, `.claude/skills/`, `data/jurisdictions/`, `src/`). La chaîne est
> donc définie et le maillon 1 exécuté ici, aux chemins exacts ci-dessous ; le rejeu dans le
> dépôt ATLAS ne demande aucun autre fichier que ceux listés. Voir §5.

---

## 1. Règles communes aux trois maillons

1. **Un maillon, un fichier de sortie.** Le chemin est fixe et versionné. Un maillon écrit
   son fichier de sortie et son entrée de `chain/AO/RUNLOG.md`, rien d'autre.
2. **Preuve datée.** Toute URL citée porte un code HTTP (ou l'échec réseau réel : DNS, TLS,
   timeout) et un horodatage UTC. Une URL non atteinte est marquée, jamais supprimée.
3. **Aucune donnée inventée.** Un chiffre sans source est absent, pas estimé. Un format
   d'identifiant sans texte officiel est `check: "unknown"`.
4. **Aucun contournement.** Pas de CAPTCHA, pas de compte, pas de paywall franchi.
   `robots.txt` et les conditions d'utilisation sont lus et respectés.
5. **Cellule réelle, périmètres disjoints.** Chaque agent possède un fichier et un seul.
   Les preuves brutes de chaque agent restent dans `chain/AO/raw/`, nommées par rôle.
6. **Le journal est écrit par le maillon lui-même**, en fin de course, avant de rendre la
   main. C'est ce qui rend la chaîne rejouable et auditable.

### Arborescence de la chaîne

```
docs/CHAINE-AO.md                     ce document (contrat de la chaîne)
chain/AO/RUNLOG.md                    journal, une entrée par maillon exécuté
chain/AO/raw/agent-operator.md        preuve brute — opérateur, identifiants, base légale
chain/AO/raw/agent-channels.md        preuve brute — canaux et sondes HTTP
chain/AO/raw/agent-data.md            preuve brute — jeux de données et licences
chain/AO/step1-sources.json           SORTIE maillon 1  (entrée maillon 2)
chain/AO/step2-sources-validees.json  SORTIE maillon 2  (entrée maillon 3)
chain/AO/step2-rejets.md              SORTIE maillon 2  — compte-rendu des rejets
chain/AO/step3-dossier.md             SORTIE maillon 3  — dossier pays
```

Un maillon ne modifie **jamais** le fichier d'un autre maillon. Le maillon 3 ne lit que
`step2-sources-validees.json` et `step2-rejets.md` : s'il a besoin d'un fait absent, il
ouvre un constat, il n'appelle pas le réseau pour se rassurer.

---

## 2. Maillon 1 — Découverte des sources

| | |
|---|---|
| **Rôle d'agent** | `source-analyst` (mandat `AF-WO-01` / `AL-WO-01`), doublé d'un `identifier-analyst` pour le format des identifiants et d'un agent données/licences |
| **Entrée** | `docs/TEAM-PLAYBOOK.md`, ce document, l'entrée roster `AO` ; réseau sortant |
| **Fichiers écrits** | `chain/AO/step1-sources.json` (sortie) et `chain/AO/raw/agent-*.md` (preuves) |
| **Sortie exploitable par le maillon 2** | JSON valide, une entrée par source, aucun champ de vérification vide |

**Contenu obligatoire de `step1-sources.json`**

- en-tête : `chain`, `step`, `country`, `iso2`, `cell` (rôles + fichiers possédés),
  `run` (`started_at`, `finished_at`, `network`, `method`), `counts` ;
- `sources[]` : `id`, `name`, `operator`, `channel_type`, `url`, `http_code`,
  `checked_at` (UTC), `access` ∈ `open | open_login | paywall | blocked | dead | unreached`,
  `contains`, `per_company_data` (booléen ou `null`), `licence` (`name`, `url`, `reuse` ∈
  `allowed | not_stated | forbidden | unknown`), `verification` ∈
  `verified | partially_verified | unreached | dead`, `verification_reason`,
  `evidence` (chemin du fichier brut), `discovered_by` ;
- `identifiers` : ce que la loi et les pages réellement atteintes disent du NIF et du numéro
  de registre, avec `check_digit` ∈ `documented | unknown` ;
- `open_questions[]`, `contradictions[]` (désaccords entre agents, à trancher au maillon 2),
  `handoff_to_step2` (liste des sondes à rejouer).

**Condition de passage au maillon 2** — toutes vraies :

1. `step1-sources.json` est un JSON valide (parse sans erreur) et respecte les champs ci-dessus ;
2. chaque `sources[].url` a soit un `http_code` numérique, soit un `verification` ∈
   `unreached | dead` avec sa raison ;
3. au moins une source par entreprise réellement atteinte, **ou** une preuve négative datée
   disant qu'il n'en existe pas ;
4. `identifier_notes` tranchées au niveau « ce que dit la source » : clé de contrôle
   `documented` ou `unknown` — jamais devinée ;
5. l'entrée du maillon 1 est écrite dans `RUNLOG.md`.

**Condition d'arrêt du maillon 1** (la chaîne s'arrête, le pays n'est pas livré) :

- aucune sonde réseau ne sort (VM sans accès) → `status: BLOCKED`, ne rien écrire d'autre ;
- zéro source atteinte → `status: BLOCKED` ;
- JSON invalide après une passe de correction → `status: FAILED` ;
- une source est citée sans preuve d'atteinte → elle est retirée, pas maquillée.

**Interdit au maillon 1** : conclure go/no-go, écrire le dossier pays, toucher `chain/AO/step2-*`.

---

## 3. Maillon 2 — Contrôle qualité des sources

| | |
|---|---|
| **Rôle d'agent** | `qa-reviewer` (mandats `AL-WO-04`, `DZ-WO-04`, `AF-WO-04`) + deux re-testeurs indépendants (canaux / données) |
| **Entrée** | `chain/AO/step1-sources.json` **et** les preuves `chain/AO/raw/agent-*.md` ; réseau sortant |
| **Fichiers écrits** | `chain/AO/step2-sources-validees.json`, `chain/AO/step2-rejets.md` |
| **Sortie pour le maillon 3** | mêmes sources, chacune avec un verdict, plus la liste de ce qui est rejeté |

**Méthode imposée**

- rejouer **chaque** URL de `sources[]`, à une heure nouvelle, sans se fier au code du
  maillon 1 ; rejouer les sondes négatives (DNS vide, timeout) au moins deux fois ;
- lire la page de licence et citer la clause ; une absence de licence n'est pas une licence ;
- vérifier les affirmations factuelles (opérateur, acte d'extinction, format des
  identifiants) contre la source première, pas contre un rapport d'agent ;
- trancher les `contradictions[]` du maillon 1 ; une contradiction non tranchable devient
  `unverifiable` avec sa raison.

**Contenu obligatoire de `step2-sources-validees.json`**

- `sources[]` : tout `step1` plus `verdict` ∈ `confirme | corrige | rejete | unverifiable`,
  `verdict_reason`, `retested_at`, `retest_http_code`, `corrected_fields[]` (pour `corrige`) ;
- `counts` : `confirme`, `corrige`, `rejete`, `unverifiable` ;
- `rejected[]` : `id`, `claim` (l'affirmation fausse ou inventée), `why`, `proof` ;
- `usable_for_dossier[]` : les `id` que le maillon 3 a le droit de citer.

**Condition de passage au maillon 3** :

1. chaque source a un `verdict` et un `retest_http_code` (ou la raison de l'échec) ;
2. `rejete` et `unverifiable` sont **absents** de `usable_for_dossier` ;
3. au moins une source `confirme` par entreprise avec `licence.reuse` documentée
   (`allowed` ou `not_stated` explicitement) — sinon le dossier est plafonné, voir §4 ;
4. `step2-rejets.md` existe, même vide, et liste les rejets avec leur preuve ;
5. l'entrée du maillon 2 est écrite dans `RUNLOG.md`.

**Condition d'arrêt du maillon 2** :

- plus de 30 % des sources rejetées → `status: REJECTED_STEP1`, retour au maillon 1 ;
- toutes les sources par entreprise rejetées → `status: BLOCKED`, pas de maillon 3 ;
- le canal principal injoignable au re-test (échec réseau persistant) → `status: UNVERIFIABLE`,
  la chaîne s'arrête et attend une nouvelle passe réseau.

**Interdit au maillon 2** : rédiger le dossier, ajouter une source qui n'était pas au
maillon 1 sans la marquer `ajoutee` et la justifier, modifier `step1-sources.json`.

---

## 4. Maillon 3 — Dossier pays

| | |
|---|---|
| **Rôle d'agent** | chef de mission (`data/jurisdictions/AO.json` dans le dépôt ATLAS) + `identifier-analyst` + `qa-reviewer` en relecture |
| **Entrée** | `chain/AO/step2-sources-validees.json` **uniquement** (+ `step2-rejets.md` pour ne pas réutiliser un fait rejeté) |
| **Fichiers écrits** | `chain/AO/step3-dossier.md` (sortie de la chaîne), puis, dans le dépôt ATLAS, les fichiers pays habituels |
| **Sortie** | dossier AO au standard AF/AL/DZ/AD, commité |

**Contenu obligatoire de `step3-dossier.md`**

- opérateur réel, entités absorbées/disparues avec date et instrument juridique ;
- identifiants : format, clé de contrôle `documented | unknown`, et conséquence sur l'état ;
- canaux vérifiés avec code HTTP et licence, RGPD/base légale si des personnes physiques
  apparaissent ;
- volume (ou « inconnu »), frictions, décision **go/no-go argumentée** ;
- section « ce qui est prouvé / ce qui reste inconnu », séparée ;
- chaque affirmation porte l'`id` de la source validée qui la soutient.

**Règle de plafonnement** (reprise de `docs/QUALITY-GATES.md`) : clé de contrôle non
documentée ⇒ plafond `catalogued`. Réutilisation non autorisée par écrit ⇒ aucune ingestion
en masse ; au mieux un import assisté, et le dossier le dit.

**Condition de passage / de fin** :

1. aucune citation d'une source absente de `usable_for_dossier` ;
2. aucun chiffre sans `id` de source ;
3. `status: DONE` dans le journal, avec la décision go/no-go et l'état retenu ;
4. commit du dossier et des fichiers de chaîne.

**Condition d'arrêt** : source validée insuffisante pour un fait obligatoire → le dossier
sort avec ce fait marqué `inconnu` et l'état plafonné ; il ne sort jamais avec un fait inventé.

---

## 5. Rejeu sans cette conversation

1. Lire ce document, puis `chain/AO/RUNLOG.md` : la dernière entrée dit où la chaîne s'est
   arrêtée et quel fichier est la prochaine entrée.
2. Instancier la cellule du maillon voulu depuis `docs/TEAM-PLAYBOOK.md` (rôles du §2/§3/§4),
   avec périmètres de fichiers disjoints.
3. Écrire la sortie au chemin exact, valider le JSON (`python3 -m json.tool`), vérifier la
   condition de passage du maillon.
4. Ajouter l'entrée au journal : date UTC, maillon, résultat, fichiers, ce qui passe ou bloque,
   prochaine entrée.
5. Ne jamais réécrire une sortie antérieure : une nouvelle passe crée une nouvelle entrée de
   journal et remplace le fichier de sortie du maillon concerné, avec la date de la passe.

**Ordre** : 1 → 2 → 3. Aucun saut. Un maillon rejoué invalide les sorties suivantes.
