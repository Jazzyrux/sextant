# Rapport W02 — rendre visibles dates, corrections et origines

Vague [W02](../../vagues/W02.md), sur le parcours nautique déjà livré en W01
(PR #30, fusionnée sur `main` en `40faca6` le 2026-12-09). Ce rapport dit ce que
la page montre, sur quelles pièces, et ce qu'elle ne prouve pas. Il suit le
[registre de vérité](../../conception/registre-verite.md) : on garde
l'affirmation originale avec sa date, on ajoute la correction datée, on ne
réécrit pas l'histoire. Il applique [REAL-F04](../../conception/corrections/REAL-F04.md)
(un compteur daté n'est pas un taux de couverture), [IDEA-03](../../conception/innovations/IDEA-03.md)
(deux passés côte à côte) et [IDEA-04](../../conception/innovations/IDEA-04.md)
(une origine, une contribution à la preuve).

## Délivré

| Élément | Ce que l'utilisateur voit | Pièce |
| --- | --- | --- |
| Date de la donnée et date de la réponse | Deux badges séparés sur chaque réponse : « donnée : … » et « réponse : … » | `src/nautique/engine.js` (`dataDate`, `answerDate`) |
| Vue historique d'une réponse | Deux versions datées de l'extrait, les champs identiques, le champ qui change et pourquoi | `data/nautique/versions.json`, champ `history` |
| Nombre d'origines | « 1 origine — … — ce n'est pas un consensus », « 2 origines indépendantes », « 0 origine » | `origins` dans chaque résultat |
| Correction de registre | Ancienne valeur avec sa date et sa source, nouvelle valeur avec sa date, tâche nommée | `data/nautique/corrections.json` |
| Périmètre | ACN fictifs, aucun lien réel navire-société, parseur lexical, historique borné | `DOMAIN.limits` dans `src/nautique/states.js` |

## Deux versions datées de l'extrait

Les deux versions ont la **même origine Wikidata**. La seconde est une copie
servie par la route en direct. Ce n'est donc pas une origine indépendante, et ce
n'est pas une correction.

| Version | Date (UTC) | Enregistrements | Source | Licence |
| --- | --- | --- | --- | --- |
| v1 | 2026-12-09T07:47:19.877Z | 67 | `data/nautique/australia-wrecks.json` (Wikidata Query Service) | CC0-1.0 |
| v2 | 2026-12-09T07:54 | 7 979 | `/api/shipwrecks` (`services/web/server.mjs`) | CC0-1.0 |

Contrôle du 2026-12-09 : la route rend `200`, 3 629 867 octets, 7 979
enregistrements. La vue historique compare, pour le Batavia, le nom, la position
et la date de naufrage : ils ne changent pas. Ce qui change est la **couverture**
(67 contre 7 979) et l'heure du relevé. Un champ inconnu reste « inconnu ».

Ce que cette vue ne fait pas : elle ne reconstruit pas ce que l'utilisateur
savait hier. Elle ne montre pas non plus de correction d'un tiers. La route peut
aussi servir EMODnet ; ce mélange d'origines n'est pas mesuré ici, et la page le
dit.

## Nombre d'origines

Une origine est un groupe déclaré, pas une similarité calculée. Une copie d'une
même source ne compte pas deux fois. Le comptage ignore les fiches de méthode
(`asic:jeu`, `extract:couverture`) : il ne porte que sur les affirmations
décisives de la réponse.

- **Wikidata et sa copie en direct** : 1 origine.
- **Wikidata plus le dossier `chain/AU`** : 2 origines, mais le dossier ne porte
  pas de données de navire ; il documente le registre ASIC.
- **Fixture** : elle s'affiche comme non probante. Elle ne forme jamais un
  consensus.
- **0 origine** : une réponse sans affirmation décisive.

## Corrections réelles

Deux corrections viennent de la deuxième passe du vérificateur W01
(`obsidian/execution/catalogue/rapport-verification-W01.md`) et de la revue de la
vraie base. Aucune n'est inventée pour la démonstration.

| ID | Tâche | Ancienne valeur (date, source) | Nouvelle valeur (date, source) |
| --- | --- | --- | --- |
| CORR-W02-01 | `lien-societe-reelle` | « lien par fixture » pour « qui possède le navire aujourd'hui ? », 2026-12-09, `register-fixture.js` | « inconnu : propriétaire actuel non établi », 2026-12-09, `engine.js` (`asksCurrentOwner`) + test, sha `9640cff` |
| CORR-W02-02 | `registre-asic-reel` | « `chain/au` absent », 2026-12-09, `W01-livraison.md` avant contrôle | « `chain/AU` porte le dossier ; aucun CSV/ZIP ASIC installé », 2026-12-09, dossier ASIC + rapport, sha `9640cff` |

L'ancienne valeur reste visible avec sa date. La nouvelle a la sienne. La tâche
touchée est nommée. Aucune ligne n'est effacée.

## Preuves observées

- `node scripts/replay-questions-nautique.mjs` : 29/29 (20 dans le domaine,
  9 hors domaine), code de sortie 0.
- `node --test src/nautique/engine.test.mjs` : 28 tests, 0 échec.
- `node scripts/nautique-extract.mjs --check` : `ok`, 67 enregistrements réels,
  relevé du 2026-12-09T07:47:19.877Z.
- `npm run build` : le globe reste identique ; `/nautique.html` est produit.
- Base W01 sur `main` : `ci` (run 48267478589) et `qa-front` (run 48267478614)
  verts sur `40faca6`. La tête W02 est contrôlée de la même façon après fusion.

## Ce qui n'est pas prouvé

- **Aucune reconstruction du passé de l'utilisateur.** La vue historique compare
  deux versions datées d'un extrait ; elle ne dit pas ce qu'un modèle savait.
- **Pas de poids de modèle.** Le rejeu documentaire ne prouve rien sur
  l'apprentissage : aucun poids n'est lu ni modifié ici.
- **Pas de jeu ASIC.** Aucun CSV/ZIP ASIC n'est installé. Les ACN affichés sont
  fictifs ; seul leur contrôle mod 10 est réel.
- **Pas de lien réel navire-société.** La règle de rapprochement n'existe pas.
- **Un seul pays.** Le corpus reste l'Australie ; rien ne généralise aux autres
  pays.
- **Parseur lexical.** Une question libre sans nom de navire, ou sans tournure
  prévue, n'est pas comprise. La limite est affichée à l'utilisateur.
- **Pas de source non redistribuable branchée.** Le masquage des droits est
  vérifié par test, pas sur une source réelle.

## Périmètre de la vague

W02 est un démonstrateur fonctionnel : un parcours rejouable, des versions
datées, des corrections datées, un comptage d'origines. Ce n'est pas une preuve
d'utilité réelle, et aucun calendrier ni budget n'est engagé.
