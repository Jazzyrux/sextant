# Preuves, méthode et limites de l'audit

## Référence et périmètre

Audit demandé le **9 décembre 2026**, sur le dépôt public `Jazzyrux/sextant`, branche main au commit **`a2e47abd984a15f0dc46bf48549992433dce1eb5`**. La branche de cadrage part de cette référence. Le dépôt privé `sextant-observatoire` a été identifié par ses métadonnées ; son contenu n'est pas utilisé pour les conclusions.

Le travail confronte le code, les configurations et les contrôles GitHub aux documents de vision et à l'extension Obsidian du 9 décembre. Le ZIP de l'extension a également été relu. Les fichiers historiques sont conservés comme sources datées ; leur statut « proposition » n'est pas extrapolé à l'ensemble du logiciel actuel.

L'inspection est ciblée sur les contrats qui déterminent la valeur et la fiabilité d'ATLAS : provenance, versions, droits, périmètre, relations, scénarios, mission, runtime, validation et livraison. Le clone contient **9 400 fichiers suivis**, dont **1 249 fichiers nommés `.test.mjs`, `.test.js` ou `.test.ts`**. Ces comptes décrivent le dépôt ; ils ne constituent ni une mesure de couverture ni une lecture exhaustive de tous les fichiers.

## Niveaux de preuve employés

| Niveau | Ce qui est établi | Limite |
| --- | --- | --- |
| Source de conception | Intention, contrat ou hypothèse écrite | Ne prouve pas l'implémentation |
| Lecture du code | Chemin, condition, objet ou configuration présent | Ne prouve pas son activité distante |
| Reproduction locale | Comportement observé avec entrées et commande conservées | Périmètre du cas et environnement local |
| Contrôle GitHub | SHA, branche, PR et verdict de workflow lus | État daté ; les contrôles couvrent leurs assertions |
| Lecture HTTP publiée | Réponse effectivement servie sur l'URL appelée | Ne valide pas l'ensemble du parcours navigateur |
| Usage utilisateur | Non exécuté pendant cet audit | Reste une exigence de G3/G4 |
| Résultat commercial | Non établi pendant cet audit | Aucun revenu ou demande prouvés par le code |

## Contrôles exécutés

| Contrôle | Résultat | Pièce |
| --- | --- | --- |
| Installation `PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund` | Code 0, dépendances installées | Environnement Node `v24.22.3`, npm `11.21.3` |
| `npm run build` | Code 0, deux builds produits | [Résumé build](preuves/build-resume.txt) |
| Tests runtime `node --test services/starnet/runtime/*.test.mjs` | 32 tests, 32 succès, 0 échec | [Rapport runtime](annexes/audit-runtime.md) |
| Tests nautique et adaptateurs | 48 tests, 48 succès, 0 échec | [Journal](preuves/tests-donnees.txt) |
| Tests MCP `node --test mcp/sextant-3d/*.test.mjs` | 46 tests, 46 succès, 0 échec | [Journal](preuves/tests-mcp.txt) |
| Index des apprentissages avant écriture | Code 0, index à jour | Contrôle répété après consignation |
| Reproduction runtime, puis rejeu par le coordinateur | 4 défauts confirmés, sortie 1 attendue | [Sortie](preuves/audit-runtime-resultats.json) |
| Reproduction données, puis rejeu par le coordinateur | Origine/périmètre, historique, masque, fraîcheur, budget et composant dormant reproduits | [Sortie](preuves/audit-donnees-resultats.json) |

Les tests exécutés ciblés représentent **126 tests verts**. Ils coexistent avec les défauts reproduits. La suite complète n'a pas été relancée localement : son verdict distant sur le SHA audité a été lu. Aucune conclusion de couverture globale ne découle de l'addition des tests.

Le build signale un fragment JavaScript principal d'environ **11,22 MB minifiés / 3,32 MB gzip**, ainsi que d'autres fragments lourds. Cette observation est une piste de performance, sans mesure de latence utilisateur. Elle ne justifie pas de placer une refonte générale devant les défauts de justesse prouvés.

## Reproduire les défauts

Depuis la racine du checkout, avec les dépendances installées :

```sh
node docs/cadrage/2026-12-09/preuves/reproduire-runtime.mjs .
node docs/cadrage/2026-12-09/preuves/reproduire-donnees.mjs .
```

Le premier diagnostic utilise des bases mémoire et un serveur local temporaire dont les providers sont désactivés. Il ne fait aucun appel de modèle payant. **Son code de sortie 1 est attendu tant qu'au moins un symptôme runtime est encore observé.** Le deuxième utilise des entrées et fetches synthétiques ; son code 0 signifie seulement que le diagnostic a fini. Il faut lire les sorties, pas le compter comme un test de réussite.

Ces diagnostics sont des pièces d'audit, pas une recette suffisante des futurs correctifs. En particulier, un symptôme qui disparaît parce qu'un autre chemin casse ne prouve pas la réparation. Les tickets exigent des tests positifs, négatifs et un verdict indépendant.

Les fichiers de résultats portent le **SHA audité**. Lors d'un rejeu sur une autre version, consigner séparément le SHA réellement exécuté et conserver la sortie d'origine ; l'étiquette historique du script ne certifie pas le nouveau checkout.

## État GitHub observé

L'[instantané GitHub](preuves/github-snapshot.json) conserve les branches, les runs main lus, la PR32 et la réponse des rulesets.

- Main au SHA audité : `protected: false` ; rulesets retournés : `[]`.
- [CI complète](https://github.com/Jazzyrux/sextant/actions/runs/48276972859) : success.
- [API registres](https://github.com/Jazzyrux/sextant/actions/runs/48276972674) : success.
- [Image web](https://github.com/Jazzyrux/sextant/actions/runs/48276972798) : success.
- [QA géométrie](https://github.com/Jazzyrux/sextant/actions/runs/48276973027) : success.
- [Pages](https://github.com/Jazzyrux/sextant/actions/runs/48276972733) : success.

Les branches des six volumes, `atlas/conception-evolution` et `docs/atlas-starnet-vault-20261209` pointaient toutes sur `3afbec695513f1926bcd03549e56b2acdc755548`. Elles constituent des points de départ communs, pas des preuves de huit équipes actives. D'autres branches Freebuff ont des commits distincts.

La [PR32](https://github.com/Jazzyrux/sextant/pull/32), ouverte au moment de l'examen, avait pour tête `0f58e22695fdaf6ada532ad573e543e10e442313`. Les différences de workflows et du manifeste front ont été lues. La refonte n'a pas été fusionnée ni construite localement par cet audit. Son état courant peut évoluer après l'instantané.

## Publication observée

Les requêtes HTTP directes suivantes ont réussi :

- [Racine publiée](https://jazzyrux.github.io/sextant/) : HTTP 200 ; HTML de l'application, chargeur Cesium, assets et script statique.
- [État publié](https://jazzyrux.github.io/sextant/statut/data/etat.json) : HTTP 200 ; [copie conservée](preuves/pages-etat.json).
- [Version publiée](https://jazzyrux.github.io/sextant/statut/data/version.json) : HTTP 200 ; [copie conservée](preuves/pages-version.json).
- [Script statique](https://jazzyrux.github.io/sextant/statique.js) : HTTP 200.

Les métadonnées de publication nomment `a2e47abd984a15f0dc46bf48549992433dce1eb5` et une génération à `2026-12-09T10:03:12.737Z`. Elles contiennent quatre workflows encore `in_progress`, alors que les lectures GitHub ultérieures donnent success. Le code du tableau repose sur cet instantané.

Le contrôle de l'ancienne URL Freebuff de démonstration a reçu **HTTP 403 dans cet environnement**. Cela ne démontre pas une indisponibilité pour tous les utilisateurs. Aucun hostname Render opérationnel n'a été établi et aucune panne Render n'est alléguée. Aucune clé n'a été demandée ou lue pour cette vérification.

## Sources fonctionnelles principales

Les trois annexes contiennent les permaliens sur le SHA audité, les chemins, les causes et leurs conséquences :

- [Vision et fidélité au produit](annexes/audit-vision.md).
- [Données, projections et métriques](annexes/audit-donnees.md).
- [Runtime, exécution et exploitation](annexes/audit-runtime.md).

Les chiffres de données et de modèles cités dans les notes sont des lectures de rapports ou d'artefacts **datés**. Les bases de dizaines de millions d'entreprises n'ont pas été recomptées. Les métriques des modèles n'ont pas été réentraînées ni réévaluées. Le statut `production` d'un catalogue est qualifié comme une règle interne, sans conclure à une efficacité métier générale.

## Limites et état de la livraison

Cette livraison ajoute des notes, un backlog et des preuves. Elle ne modifie aucun moteur applicatif, aucune base métier, aucun réglage de production ni protection GitHub. Les critères de passage restent à exécuter. Les actions d'engagement auprès de tiers et les dépenses ne font pas partie de cet audit.

Les environnements personnels, secrets, bases non versionnées, harness externe, services cloud et clients réels n'ont pas été inventoriés de façon exhaustive. Leur existence ne peut être ni affirmée ni niée à partir du seul clone. L'audit prescrit l'inventaire nécessaire à la prochaine recette.

La revue finale vérifie les liens locaux, la cohérence des dépendances, les IDs de tâches du coffre, les fichiers de preuve et l'absence de modification applicative. Les enseignements durables sont consignés par `coffre_apprendre`, conformément aux règles du dépôt.
