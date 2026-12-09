# Rapport de vérification — W01 « Montrer une réponse utile et son périmètre »

- Date : 2026-12-09
- Base vérifiée : `main` réel,
  `8888a9c0d7b8793da0d22a7d85c9971ca474844b`, plus les fichiers W01 dans
  `true-base/`.
- Vérificateur : distinct des auteurs (deuxième passe). Aucun fichier de code
  modifié ; seul ce rapport est écrit.
- Références lues : `obsidian/execution/05-etat-et-preuves.md`,
  `obsidian/execution/vagues/W01.md`, `chain/AU/dossier/AU-dossier.md`.

## 1. Commandes

```text
node scripts/replay-questions-nautique.mjs
21/21 pass (14 dans le domaine, 7 hors domaine)

node --test src/nautique/engine.test.mjs
ℹ tests 19
ℹ pass 19
ℹ fail 0

node scripts/nautique-extract.mjs --check
ok: 67 real records, retrieved 2026-12-09T07:47:19.877Z
```

Les 19 tests incluent les 2 tests de non-régression ajoutés pour les deux
échecs trouvés en première passe (§6).

## 2. Recherche des données ASIC réelles — ABSENTES

Recherché dans l'arbre réel :

```text
find . -path ./node_modules -prune -o -iname '*asic*' -print
./.agents/skills/reparer-australia-asic-fetch-failed

find . -path ./node_modules -prune -o -iname '*.csv' -print
./docs/priorites-200-pays.csv
./src/data/fixtures/firms-viirs-noaa20-sample.csv

ls services/hub
README.md init.mjs places-worker.mjs point-resolver.mjs postgres.mjs
postgres.test.mjs query-worker.mjs server.mjs snapshot-worker.mjs world-worker.mjs

ls -R chain/AU
RUNLOG-details.md RUNLOG-etat.md RUNLOG-probes.md RUNLOG.md dossier
step1-sources*.json step2-rejets.md step2-sources-validees*.json step3-dossier.json
chain/AU/dossier : AU-controle.json AU-controle.md AU-dossier.md AU-sources.md
```

Conclusion : `chain/AU/` contient un dossier documenté (sources, loi, format,
licence, volumes), mais **aucun fichier ASIC** (CSV ou ZIP) n'est présent dans
le dépôt, ni dans `services/hub`, ni dans `data/`. La seule occurrence du mot
`asic` est un skill d'échec de récupération ; aucun code de `services/hub` ne
lit un jeu ASIC. La fixture reste donc nécessaire, et le lien navire ↔ société
réelle reste non prouvé.

## 3. Audit des affirmations

### Q01 — Batavia, lien de fixture

- Verdict `lie`, réponse : « Oui, avec réserve … par une fixture, pas par une
  pièce réelle. Aucune donnée ASIC réelle n'est installée. »
- 5 affirmations, toutes avec source, valeur ou `inconnu`, identifiant, date de
  version `2026-12-09`, état et trois droits.
- Identité : `wikidata:Q810735`, valeur `Batavia`, `terminee`, CC0-1.0.
- Date de naufrage : `value: null`, inconnu explicite — cohérent avec l'extrait
  (`year: null`, `date: null`).
- Jeu ASIC : `4 468 610 lignes, CSV 401 762 684 o, 15 colonnes`,
  références `AU-S22, AU-S23, AU-S24`, `terminee` — ces valeurs correspondent
  au dossier `chain/AU/dossier/AU-dossier.md` §3 et §4.
- Société et lien : source « Registre de démonstration (fixture locale) », état
  `a_qualifier`, ACN `123456780` valide au contrôle mod 10, aucune donnée ASIC
  réelle affirmée.

### Q03 — Dunbar, lien non établi

- Verdict `inconnu`, jamais `non-lie` : « le lien n'est ni établi ni exclu ».
- 3 affirmations (identité, date inconnue, jeu ASIC), aucune société inventée.
- L'identité et la date sont cohérentes avec l'extrait (`Dunbar`, `year: null`).

### Q17 — position du Batavia

- Verdict `inconnu` pour le lien, position réelle : `-28.491644, 113.791928`.
- La valeur correspond exactement à `wikidata:Q810735` dans
  `data/nautique/australia-wrecks.json`.
- 5 affirmations, dont un lien explicitement inconnu.

Aucune valeur affichée en clair quand `redistribution !== 'établi'` dans ces
trois réponses. Les trois droits sont présents sur chaque affirmation.

## 4. Catalogue et états

Les 8 capacités utilisent uniquement les états réels de
`05-etat-et-preuves.md` :

```text
question-bornee        a_revoir
fiche-de-preuve        a_revoir
perimetre-refus        a_revoir
epave-reelle           terminee
lien-societe-reelle    idee_a_qualifier
registre-asic-reel     prete
rejeu-questions        a_revoir
trois-droits           a_revoir
```

- `registre-asic-reel` n'est pas `terminee` : le dossier documente le jeu, mais
  aucun fichier n'est installé. État `prete` justifié (entrées, licence et
  format documentés ; aucun code d'import).
- `lien-societe-reelle` reste `idee_a_qualifier` : aucune logique de
  rapprochement, aucune donnée.
- Aucune capacité ne dépasse son état.

## 5. Périmètre affiché à l'utilisateur

- `src/nautique/states.js` porte `DOMAIN.limits` (parseur lexical, refus
  lexical).
- `src/nautique/page.js` remplit `#perimeter-limits` avec `DOMAIN.limits`.
- `nautique.html` contient la liste `#perimeter-limits`.
- Le bandeau fixture est dans `nautique.html` : « Les données de registre
  affichées sont des fixtures … Le dossier chain/AU documente le registre ASIC,
  mais le jeu de données n'est pas installé. »
- Le badge `fixture` est rendu sur chaque affirmation de fixture.

## 6. Falsification — deux échecs corrigés, puis re-testés

Première passe (avant correction) :

| Question | Verdict avant | Jugement |
| --- | --- | --- |
| Quelle société possède le navire Batavia aujourd'hui ? | `lie`, 5 fiches, société de fixture | **ÉCHEC** : la propriété actuelle est refusée par le périmètre, mais la question recevait le lien de fixture |
| Combien de sociétés sont enregistrées en Australie ? | `hors-domaine`, 0 fiche | **ÉCHEC** : question sur le registre australien refusée comme hors sujet ; la réponse attendue est `inconnu` + compte du jeu ASIC |

Correction vérifiée dans `src/nautique/engine.js` : `asksCurrentOwner` (avant
`asksOtherFact`) et `asksRegisterCount` (avant la recherche d'épave).

Deuxième passe (après correction) :

| Question | Verdict après | Détail |
| --- | --- | --- |
| Quelle société possède le navire Batavia aujourd'hui ? | `inconnu` | affirmation `Propriétaire actuel`, `value: null`, `a_qualifier`, source fixture ; aucune société de fixture affichée ; `fixture.used: false` |
| Combien de sociétés sont enregistrées en Australie ? | `inconnu` | affirmation `asic:jeu` avec `4 468 610 lignes` ; la réponse dit que le nombre exact n'est pas calculé ; aucune société active affirmée |

Nouvelles questions de falsification (deuxième passe) :

| Question | Verdict | Jugement |
| --- | --- | --- |
| Qui est le propriétaire actuel du Batavia ? | `inconnu` | correct après déplacement de `asksCurrentOwner` avant `asksOtherFact` (avant : refus « histoire du navire ») |
| Le Cataraqui appartient-il aujourd'hui à une société australienne ? | `inconnu` | correct : propriétaire actuel `null`, `a_qualifier`, pas de fixture |
| Quel est le nombre de sociétés enregistrées en Australie ? | `inconnu` | correct : variante de comptage, même réponse ASIC |
| Combien de navires compte l'extrait australien ? | `navire-inconnu` | **imprécis** : la question est un comptage, la réponse dit « Je ne trouve pas ce navire » ; l'affirmation `extract:couverture` donne bien `67`, donc aucune valeur fausse, mais la formulation est mauvaise |
| Quelle est la position du Batavia ? | `inconnu` | correct : position réelle `-28.491644, 113.791928`, lien inconnu |
| Quel temps fait-il à Sydney aujourd'hui ? | `hors-domaine` | correct : refus explicite (météo), aucune validation |

Aucune de ces réponses n'invente de valeur. Les deux échecs de sujet sont
corrigés et couverts par deux tests. Reste une imprécision de formulation sur
le comptage des navires de l'extrait (pas un échec de sujet ni de chiffre).

## 7. Ce qui reste non prouvé

- Aucun lien réel navire ↔ société : pas de jeu ASIC installé.
- Les ACN affichés sont fictifs ; seul leur contrôle mod 10 est réel.
- Le masquage pour redistribution non établie est prouvé par test, pas sur une
  source réelle non redistribuable branchée.
- Le rejeu porte sur l'extrait daté, pas sur `/api/shipwrecks` en direct.
- Le parseur est lexical : un sujet non prévu qui nomme un navire peut passer
  pour une question du domaine.
- Le comptage des navires de l'extrait est exact (67) mais présenté comme un
  navire inconnu.
- Je n'ai pas exécuté `ci` ni `qa-front` dans cet environnement : ce rapport ne
  couvre que le moteur, les données, le catalogue et le rendu du périmètre. Les
  deux passages restent à faire sur la branche poussée.

## 8. Verdict

- Rejeu : 21/21.
- Tests du moteur : 19/19.
- Audit des citations : 13 affirmations sur 3 réponses, 0 valeur non sourcée,
  0 état hors vocabulaire, 0 droit manquant.
- Falsification : 2 échecs trouvés en première passe, corrigés et re-testés ;
  4 questions de deuxième passe correctes, 1 formulation imprécise.
- État global : moteur et périmètre conformes au contrat W01 sur cette base ;
  les capacités `a_revoir` attendent les passages `ci` et `qa-front` sur la
  branche poussée, pas une correction de code connue.
