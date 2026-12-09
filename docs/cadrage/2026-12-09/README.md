# ATLAS / Sextant / Starnet — cadrage de direction

**Dossier du 9 décembre 2026 · audit de `Jazzyrux/sextant` au commit `a2e47abd984a15f0dc46bf48549992433dce1eb5`.**

Ce cadrage répond à la demande de Jules : confronter le projet construit à son idéologie, établir la priorité absolue et diriger l'exécution de Freebuff. Les constats sont sourcés ; les décisions de cadrage définissent la prochaine séquence. Ce dossier n'atteste aucune correction du logiciel ni lancement d'une session Freebuff.

## Décision centrale

> **P000 — Rendre démontrable un cycle ATLAS complet, de l'observation sourcée à une décision puis à son résultat, sur le socle Sextant existant.**

ATLAS conserve l'ambition d'un monde documenté et relié, exploré par la carte, les graphes, le temps, les dossiers et les scénarios. Starnet organise le travail qui découvre, qualifie, construit, exécute et apprend. Une première tranche nautique éprouve des contrats communs ; elle ne définit pas tout le produit.

Le point bloquant actuel est la confiance dans les preuves : le code peut déclarer un succès malgré un échec, attribuer une mauvaise origine, affirmer un historique non comparé ou afficher une valeur réputée masquée. L'extension fonctionnelle doit reposer sur leur correction.

## Ordre de lecture

| Document | Usage |
| --- | --- |
| [00 — Note globale](00-note-globale.md) | État des lieux, écarts, décisions et priorités |
| [01 — P000 et critères de passage](01-P000.md) | Résultat attendu, exemple de recette, preuves de clôture |
| [02 — Runtime et exécution](02-runtime-et-execution.md) | Échecs, délais, reprise, validation et démarrage |
| [03 — Données et preuves](03-donnees-et-preuves.md) | Origines, droits, dates, versions et couverture |
| [04 — Produit et scénarios](04-produit-et-scenarios.md) | Parcours, relations, options, contraintes et mission |
| [05 — Laboratoire et modèles](05-laboratoire-et-modeles.md) | Études, références, évaluations et amélioration mesurée |
| [06 — Starnet et économie](06-starnet-et-economie.md) | Bureaux, mandats, coûts, capacité et résultat |
| [07 — Livraison et recette](07-livraison-et-recette.md) | CI, déploiement, provenance des versions et revue |
| [08 — Ordre de travail Freebuff](08-ordre-freebuff.md) | Instruction directement utilisable par l'exécutant |
| [09 — Backlog JSON](09-backlog.json) / [CSV](09-backlog.csv) | Travail ordonné, dépendances, critères, IDs des volumes |
| [10 — Preuves et limites](10-preuves.md) | Méthode, reproductions, résultats, sources et angles non observés |

Les [annexes](annexes/) conservent les audits détaillés. Les [preuves](preuves/) contiennent les diagnostics reproductibles et les instantanés utilisés. Le contexte historique du coffre reste intact ; les enseignements de l'audit sont consignés via son MCP.

## Première séquence imposée

1. Lire les règles du dépôt et ce cadrage ; vérifier si `main` a changé depuis le SHA audité.
2. Reproduire les défauts et conserver les sorties avant correction.
3. Traiter en parallèle les lots runtime et données, sans conflit de propriété de fichiers.
4. Intégrer les correctifs avec leurs tests négatifs ; rapprocher les tâches existantes du coffre.
5. Construire puis faire rejouer le cycle P000. Le résultat utilisateur et le résultat économique disposent de preuves distinctes.

**La prochaine livraison doit contenir du comportement vérifié.** Les nouvelles idées restent accessibles dans le catalogue et les six volumes ; leur mise en œuvre entre dans la file lorsqu'elle débloque une capacité ou un usage démontré.
