# 07 — Livraison, recette et preuve de publication

**Cadrage du 9 décembre 2026.** Référence principale : `a2e47abd984a15f0dc46bf48549992433dce1eb5`. PR front examinée séparément : [#32](https://github.com/Jazzyrux/sextant/pull/32), tête `0f58e22695fdaf6ada532ad573e543e10e442313`. Cette PR documentaire établit des exigences ; elle ne les implémente pas.

## Objectif et responsabilités

**P000 : rendre démontrable un cycle ATLAS complet, de l'observation sourcée à une décision puis à son résultat, sur le socle Sextant existant.** Une livraison sert cette démonstration. Le commit étudié, le commit testé, l'artefact construit et la version réellement servie doivent être identifiables séparément.

La fonction **LIVRAISON/PLATFORM** possède la chaîne de construction et publication. **QA** possède la recette et les preuves. **PRODUIT** vérifie le parcours utile. Chaque chantier fournit son verdict et ses limites. Le pilotage accepte le passage d'un palier sur dossier concret ; Freebuff réalise les lots et fournit les preuves sans confondre son affirmation avec leur validation.

## Ce qui existe et doit rester

Le dépôt a une CI de build, lint et tests, des contrôles runtime/API et des vérifications visuelles. Pour le SHA principal, le [run CI 48276972859](https://github.com/Jazzyrux/sextant/actions/runs/48276972859) est vert. L'[instantané GitHub](preuves/github-snapshot.json) conserve le contexte observé. Ces contrôles sont utiles : les compléter sur les risques trouvés, conserver leurs résultats et éviter une réécriture générale de la livraison.

Un vert démontre les assertions exécutées. Les quatre défauts runtime reproduits malgré 32 tests verts montrent pourquoi la recette doit aussi couvrir les échecs et les parcours réels.

## Écarts établis

1. **Protection de branche absente au contrôle.** `main` est retournée avec `protected: false` et la liste des rulesets vaut `[]`. Ce constat daté figure dans [la preuve GitHub](preuves/github-snapshot.json) ; il ne prouve aucune modification indue passée.
2. **Publication sans dépendance au gate complet.** [site.yml](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.github/workflows/site.yml) attend son propre build, pas la CI complète. [render.yaml](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/render.yaml#L10-L20) active l'autodéploiement de `main`. [deploy-image](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/.github/workflows/deploy-image.yml#L1-L24) construit et teste une image ; il ne déploie rien. Aucune panne Render n'a été observée dans cet audit.
3. **Statut figé présenté comme actuel.** L'[état Pages capturé](preuves/pages-etat.json), généré à 10:03 UTC, conserve quatre workflows `in_progress` alors que GitHub les donne ensuite réussis. Le [script statique](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/site/app/statique.js#L88-L125) interroge `commits/main` et appelle ce SHA « Version publiée ». Une tête de branche ne démontre pas la version servie.
4. **Construction front non verrouillée dans la PR32.** Ses workflows installent le front avec [npm install --prefix src/front --no-package-lock](https://github.com/Jazzyrux/sextant/blob/0f58e22695fdaf6ada532ad573e543e10e442313/.github/workflows/ci.yml#L35-L45). Le [manifeste front](https://github.com/Jazzyrux/sextant/blob/0f58e22695fdaf6ada532ad573e543e10e442313/src/front/package.json) fixe les dépendances directes, mais aucun lockfile front ne verrouille leur graphe complet. Corriger avant fusion.

## Travaux ordonnés pour Freebuff

### P0 — Fiabiliser le droit de dire « livré »

**LIV-01 — Rendre les règles effectives.** Mettre en place une protection vérifiable de `main`, une PR avec revue et les checks pertinents requis. Identifier les noms exacts et gérer explicitement les checks conditionnels ; un contrôle non lancé n'est pas un succès. Conserver une voie de correction documentée des incidents, avec trace de l'exception. Ne pas présenter une consigne Markdown comme une protection GitHub déjà installée.

**LIV-02 — Relier validation et publication.** Publier seulement l'artefact du SHA ayant obtenu les verdicts requis. Relier Pages au gate complet et établir une politique Render effective : configuration de déploiement ou promotion contrôlée. Vérifier le réglage réel de l'environnement ; modifier le YAML seul ne prouve pas son application. Capturer artefact/digest, SHA, résultat de publication, URL et possibilité de retour à la version précédente.

**LIV-03 — Verrouiller les dépendances du front.** Choisir un workspace intégré ou un paquet séparé avec lockfile commité. Installer avec `npm ci` selon cette structure dans CI, QA, Pages et images. Une installation fraîche doit suivre le même graphe. La refonte #32 reste un chantier distinct ; elle ne remplace pas les corrections P0 et doit satisfaire les mêmes critères avant fusion.

**LIV-04 — Corriger le tableau de statut.** Afficher `sourceSha`, `builtSha`, `deployedSha`, `capturedAt` et la source de chaque verdict. Identifier clairement un instantané. Rafraîchir à la fin des workflows ou interroger une source actuelle avec date et gestion d'erreur. Écrire « tête de main » lorsque seule cette donnée est connue. Une source non joignable donne inconnu/périmé, jamais réussite présumée.

### P1 — Livrer le cycle pilote

**LIV-05 — Créer un dossier de recette unique par livraison.** Il relie question pilote, observations/version, décisions, tâches, sorties, coûts mesurables, verdicts, SHA et environnement. Joindre les scénarios négatifs du [runtime](02-runtime-et-execution.md), les contrôles de données et le parcours utilisateur. Un échec de source ou une impossibilité justifiée est un résultat recevable s'il est présenté correctement.

**LIV-06 — Vérifier après publication.** Lire le SHA réellement servi puis exécuter le parcours borné autorisé sur cet environnement. Vérifier la fraîcheur des preuves et le comportement dégradé. Une sonde [HTTP 200 avec `ok: true`](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/web/server.mjs#L128-L152) indique la vie du web, pas la disponibilité de toute la chaîne.

### P2 — Reproduire le transfert

Rejouer installation, migration, restauration et recette sur un second environnement puis un second cas. Mesurer les adaptations nécessaires. L'automatisation du déploiement s'étend après cette preuve, avec même traçabilité et mêmes critères d'arrêt.

## Trois recettes distinctes

| Niveau | Question | Preuve minimale |
| --- | --- | --- |
| Code | Les règles tiennent-elles, y compris en échec ? | SHA testé, commandes, résultats, cas négatifs. |
| Environnement | Le système requis tourne-t-il réellement ici ? | Versions servies, dépendances disponibles, stockage, reprise, artefact. |
| Utilisateur | Une personne peut-elle accomplir le cycle et comprendre ses limites ? | Parcours observation → décision → résultat, source visible, verdict compris. |

Le gate pilote exige les trois. Un niveau non observé reste non observé. Après changement, rejouer les contrôles affectés et les gates requis ; éviter les batteries répétées sans risque identifié.

## Décisions, dépendances et hors périmètre

Les corrections runtime/données et le contrat du pilote sont les dépendances de cette recette. Un lot ne ferme que ses critères démontrés. Le dossier contient aussi les limites et le moyen de retour ; aucun verdict global ne masque un composant manquant.

Décisions : preuves immuables rattachées au SHA, état de publication lu dans l'environnement, dépendances verrouillées, contrôle indépendant du résultat. Hors périmètre : changement de framework pour satisfaire cette note, campagne d'expansion, publication payante ou promesse de fonctionnement distant non observé. La recette doit rendre une décision possible, pas créer un nouveau tableau sans effet sur la livraison.
