# 03 — Données, provenance et preuves

**Destinataire : Freebuff, chantier données.** Audit du 9 décembre 2026, code examiné au commit `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Les défauts ci-dessous sont constatés et restent à corriger. Les diagnostics locaux utilisent des données synthétiques ; ils ne constituent pas une inspection de la production extérieure.

**P000 commune : rendre démontrable le cycle ATLAS complet, de l’observation sourcée à la décision puis au résultat, sur le socle existant.** Ce chantier garantit que les informations traversant ce cycle conservent leur sens, leurs droits, leur périmètre et leur histoire.

## 1. Socle à conserver

Conserver les collecteurs, le stockage SQL, les identités nationales, les alias et la provenance par champ. Le [rapprochement existant](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/merge.js#L476-L516) choisit déjà les champs selon leurs sources. Le [graphe d’entreprise](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/intel/graph.js#L266-L369) possède des relations, des bases `observed`/`derived`/`declared` et des dimensions manquantes. Étendre ces mécanismes par adaptation progressive.

Le parcours nautique apporte un extrait daté, une fixture explicitement signalée et des réponses « inconnu ». Il sert de banc d’essai. La même garantie doit fonctionner pour une entreprise et une mesure de capteur : ATLAS ne se réduit pas aux épaves.

## 2. P0 — Réparer les sorties qui constituent de fausses preuves

### D01 — Périmètre et origine

La [page nautique](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/page.js#L215-L235) remplace l’extrait australien par tout `/api/shipwrecks`. Cette route réunit Wikidata et EMODnet à l’échelle mondiale. Le [moteur](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L650-L669) qualifie néanmoins la couverture d’australienne et l’attribue à Wikidata. Un record EMODnet situé en Grande-Bretagne reproduit cette erreur.

**Livrer :** un périmètre explicite commun aux modes connecté et hors ligne ; une origine et une licence dérivées des données ; un dénominateur rattaché à la version réellement utilisée. Tester deux régions et deux sources mélangées. Une copie d’origine ne vaut pas confirmation indépendante.

### D02 — Historique réel

[L’historique W02](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L760-L794) reçoit uniquement le record courant, range ses champs dans `same` et compare un compteur courant à `7 979` figé. Il ne compare pas deux contenus historiques.

**Livrer :** deux versions immutables accessibles, avec empreinte, origine et périmètre ; un rapprochement par identité ; un diff des valeurs. Sans ancienne valeur, répondre « comparaison impossible ». Distinguer changement du fait, correction tardive et changement de couverture. Rejouer les deux versions sans accès réseau et obtenir les mêmes résultats.

### D03 — Droits appliqués à toutes les sorties

[Le masque](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L494-L505) efface `claim.value`, mais les coordonnées restent dans [la réponse, le texte et l’objet navire](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/nautique/engine.js#L1196-L1229).

**Livrer :** une projection autorisée avant rendu, export ou transmission à un agent. Le test doit inspecter toute la sortie sérialisée : aucune valeur interdite dans le texte, les coordonnées, l’historique ou l’export ; provenance et raison restent visibles dans leur périmètre autorisé. Propager un retrait aux dérivés concernés.

## 3. Contrat minimal commun

Rattachement : [V01-E02-T03](../../../obsidian/execution/volumes/01-vision/taches/V01-E02-T03.md), **V02-E04-T01 à T03**, **V04-E02-T01 à T03**. Réutiliser leurs sous-tâches ; ne pas créer un backlog parallèle.

| Élément | Minimum attendu |
| --- | --- |
| Identité | Identifiant stable du sujet et du fait/relation ; valeur, unité, ambiguïté éventuelle |
| Provenance | Source, identifiant amont, origine indépendante, preuve accessible, transformations et paramètres |
| Droits | Usages permis : lecture, calcul, export, apprentissage ; périmètre client ; référence de décision |
| Portée | Géographie, population, résolution, couverture et limites |
| Temps | Temps du fait/validité, première connaissance, collecte et réponse distingués ; inconnu permis |
| Version | Identifiant immutable, empreinte, parents et correction liée à l’original |
| Nature | **O** observé, **D** déclaré/documenté, **E** estimé/inféré, **S** simulé, **X** exploratoire |

La nature décrit comment une information est produite. Elle reste distincte de l’état d’exécution : `à faire`, `en cours`, `bloqué`, `terminé`. Un registre officiel publie des déclarations ; sa lecture réussie ne transforme pas automatiquement celles-ci en observations indépendantes. Un scénario terminé reste simulé.

Les corrections P0 peuvent précéder la généralisation du contrat. L’historique dépend de **V02-E04-T01** et **V04-E02-T03** ; les identités et origines de **V02-E04-T02** et **V04-E02-T02** ; les droits/retraits de **V02-E04-T03** et **V04-E02-T01**. Respecter les prérequis déjà inscrits dans ces tâches.

## 4. P1 — Fiabiliser avant extension ou raccordement

| ID | Constat et commande à exécuter |
| --- | --- |
| D04 | [openSenseMap](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L432-L465) conserve une mesure périmée et convertit une chaîne vide en zéro. Préserver temps/unité par mesure, distinguer zéro/manquant et appliquer la fraîcheur métier. |
| D05 | [Le budget global](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/adapters.mjs#L875-L926) permet de nouvelles requêtes après expiration. Vérifier les signaux déjà annulés, arrêter la file et distinguer échecs/non démarrés. |
| D06 | [Le registre](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/src/live/registry.mjs#L91-L116) attribue `ok:true` à 12 712 boîtes à partir d’une sonde de 150. Distinguer inventorié, sondé individuellement, échantillonné, payload valide, frais et rendu. Les 13 848 entrées correspondent à 43 couches regroupées. |
| D07 | [Le MCP entreprises](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/pipeline/mcp.mjs#L89-L145) rebaptise `updated_at` en observation et l’heure de lecture en connaissance. Exposer les bonnes dates et la provenance par champ déjà stockée. |
| D08 | [La détection de changement](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/agents/detection-de-changement.js#L37-L101) assimile absence et fermeture ; son helper donne un objet à une méthode SQL. Corriger avant raccordement et tester une réussite réelle. Aucune utilisation active n’a été identifiée pendant cet audit. |

## 5. Recette et clôture

Adapter le contrat à **trois familles** : fait nautique, fiche entreprise, mesure live. Exiger les cas négatifs : source indisponible, donnée périmée, périmètre différent, doublon d’origine, droit refusé, identité ambiguë, correction tardive, ancienne version absente et collecte interrompue. Une absence ne prouve ni fermeture ni indisponibilité d’un acteur.

Pour chaque réparation : diagnostic avant, test de non-régression, résultat après, SHA et revue indépendante. Les 48 tests ciblés de l’audit sont verts malgré D01–D05 : compléter les assertions métier, pas le compteur de tests. Clôturer seulement lorsque les trois projections et leur export passent la recette, puis raccorder leurs preuves à la décision et au résultat du parcours P000.

| Preuve à conserver | Contenu |
| --- | --- |
| Diagnostic initial | Entrées synthétiques, sorties D01–D05/D08, SHA audité |
| Versions | Contenus autorisés ou références vérifiables, empreintes, dates et périmètres |
| Recette après correction | Cas positifs/négatifs, commandes, résultats, SHA corrigé |
| Décision de clôture | Relecteur, limites restantes, tâches existantes concernées |

Les données de production extérieures et les volumes historiques restent à revérifier sur leur instance. Une réparation locale ne vaut pas preuve de déploiement.
