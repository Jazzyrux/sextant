# Chantier 05 — Laboratoire, modèles et mesure de l’amélioration

**Directive du 9 décembre 2026.** Référence auditée : `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Cette note définit le travail et sa recette ; les défauts identifiés restent à corriger dans les livraisons de code.

## Mandat et existant à préserver

Le laboratoire contribue à **P000 : un cycle ATLAS complet, de l’observation sourcée à une décision puis à son résultat**. Il doit établir ce qu’une méthode améliore, dans quel périmètre, à quel coût et avec quelles erreurs. La priorité porte sur le gain observé du cycle, puis sur son transfert.

Des capacités analytiques et ML existent déjà. `intel/studyModel.js` produit des études quantitatives et qualitatives sur le carnet ; `graph.js` et le stockage associé portent des relations et des études. Les méthodes décrites agrègent des champs observés ou lisent du texte déclaré, sans extrapoler les valeurs manquantes. Réutiliser ces composants pour les références simples. [Sources : études](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/studyModel.js#L1-L14), [Intelligence](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/docs/INTELLIGENCE.md).

Les artefacts sectoriel et spécialisés sont lisibles. Leurs métriques enregistrées du 12 novembre indiquent 0,5054 d’exactitude et 0,4174 de macro-F1 pour le modèle sectoriel ; dix détecteurs spécialisés, dont cinq étiquetés `production` par le seuil interne F1 ≥ 0,35. Leurs précisions enregistrées vont de 0,412 à 0,568. **Ces performances ont été lues, pas réévaluées par cet audit.** Elles ne démontrent pas une généralisation géographique. [Sources : modèle sectoriel](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/models/sector-model.json), [spécialistes](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/specialists.js).

`localModel.js` apprend aussi à nommer un agent depuis une trace et compare son score à une classe majoritaire. Cette tâche précise doit rester distincte d’une compréhension générale du monde. [Source](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/localModel.js#L1-L21).

## Livraisons dans l’ordre

### 1. P0 — Qualifier les assertions scientifiques

Créer une fiche par capacité réellement appelée : tâche, entrées, sorties, pays/langue, corpus, version, métriques enregistrées, dernière évaluation exécutée, limites et responsable. Relier l’étiquette `production` à sa règle explicite. Un score stocké ne devient pas une mesure actuelle ; une sortie numérique ne devient pas une probabilité calibrée.

Séparer calcul déterministe, description statistique, similarité, prévision et effet causal. Pour le premier cycle, deux scénarios déterministes avec hypothèses constituent une simulation bornée. Ne leur attribuer aucune prédiction du comportement des clients ou des partenaires.

### 2. P1 — Préparer une expérience courte et réfutable

Retenir une question liée au parcours : le système réduit-il les erreurs de composition, le temps de vérification ou les affirmations non justifiées ? Écrire avant l’essai le périmètre, la référence, les métriques, le coût des erreurs, les seuils de passage et la condition d’arrêt.

Figer données, versions et partitions adaptées. Séparer exemples de développement et cas de recette ; éviter que copies d’une même origine ou variantes d’une même entité contaminent les deux groupes. Conserver les droits et les dates réellement démontrables. Une absence de preuve historique reste visible.

Livrer un dossier d’étude et des exécutions reliées : question, protocole, données, sorties, écarts, décision. Un résultat qui réfute l’hypothèse est une sortie valide et doit pouvoir arrêter l’adaptation proposée.

### 3. P1 — Comparer champion et candidat

Prendre comme champion la méthode simple actuellement acceptable : règles, recherche structurée ou traitement assisté mesuré. Le candidat peut réutiliser un modèle existant. Un nouvel entraînement ne devient prioritaire qu’après identification d’un défaut que données, récupération de preuves ou règles ne résolvent pas suffisamment.

Comparer précision, rappel lorsque pertinents, abstention, couverture, latence, coût et temps humain de correction. Fixer les seuils selon le coût d’une mauvaise décision dans ce cas. Un meilleur score moyen qui augmente les erreurs coûteuses ne suffit pas à promouvoir le candidat.

L’abstention doit produire une prochaine vérification compréhensible. Comptabiliser les demandes totales, les cas refusés, les cas assistés et les corrections. Le gain se calcule avant/après sur des cas comparables, avec la taille de l’échantillon et ses limites.

### 4. P1 puis P2 — Promouvoir et transférer avec preuves

Un rôle distinct reproduit les indicateurs décisifs et examine les erreurs. Une promotion lie modèle, données, paramètres et parcours concerné. Prévoir restauration et traitement des dossiers déjà affectés ; restaurer le code n’annule pas une décision externe.

Tester ensuite un second contexte avec ses propres critères. Une performance norvégienne sur des noms ne devient pas une performance française ou australienne par changement d’étiquette. Mesurer le transfert avant d’étendre collecte, entraînement ou concurrence.

## Recette, dépendances et tâches

La recette doit reproduire les sorties déterministes, retrouver l’origine des métriques, comparer le champion au candidat et montrer au moins un cas d’abstention et un cas défavorable. Le rapport annonce les gains mesurés, les régressions, le coût complet et la décision de conserver, corriger ou abandonner.

Dépendances : question et scénarios du chantier produit ; versions et droits du chantier données ; états d’exécution fiables ; coût réel fourni par Starnet. Aucun résultat utilisateur n’est déduit d’un simple nombre de tests.

**Backlog :** `V03-E01-T02`, `V03-E02-T01/T02/T03`, `V03-E03-T01/T02/T03`, `V03-E06-T01/T02/T03`, `V04-E03-T01`, `V04-E04-T02`, `V04-E05-T01/T02` et `V04-E06-T01/T02/T03`. Rapprocher les livraisons des [volumes 03](../../../obsidian/execution/volumes/03-laboratoire/BACKLOG.md) et [04](../../../obsidian/execution/volumes/04-intelligence/BACKLOG.md), avec preuves datées.
