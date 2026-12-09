# Ordre de travail à Freebuff — cadrage ATLAS

**Mandat :** mettre en œuvre le cycle P000 sous la direction de ChatGPT, à la demande de Jules. Cette instruction organise le travail de développement et de preuve ; elle ne crée aucune disponibilité externe, aucun budget approuvé ni aucun résultat déjà acquis.

## Instruction à charger dans la session

Tu travailles dans `Jazzyrux/sextant`. Lis `AGENTS.md`, `obsidian/CONTEXTE.md`, `obsidian/DEMARRER-EXECUTION.md`, puis `docs/cadrage/2026-12-09/README.md`, `00-note-globale.md`, `01-P000.md` et `09-backlog.json`. Utilise le MCP du coffre pour retrouver les notes et consigner les apprentissages. Conserve les volumes historiques.

**Résultat directeur : rendre démontrable un cycle ATLAS complet, de l'observation sourcée à une décision puis à son résultat, sur le socle Sextant existant.** Le nautisme est un premier terrain de preuve ; le modèle et les parcours restent extensibles à l'ensemble de la vision.

Le SHA de référence de cet audit est `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Si la tête a changé, lis la différence et vérifie chaque symptôme encore présent. Un correctif livré entre-temps ferme le symptôme seulement après reproduction de la recette sur le nouveau SHA. Ne remets pas automatiquement en œuvre un changement déjà fait.

### Première séquence

1. Produis un état court : SHA, branche, environnement, diff depuis l'audit, services présents, tâches et défauts encore ouverts. Sépare le code, le runtime local et l'environnement publié.
2. Exécute les deux diagnostics de `preuves/`, conserve leur sortie. Le diagnostic runtime sort **1** tant que les défauts sont observés. Le diagnostic données imprime les symptômes ; sa sortie 0 ne signifie pas qu'ils sont corrigés.
3. Commence **A01/A02/A03** : sorties de processus, timeout/annulation, reprise et clôture obsolète. Les scénarios négatifs deviennent des régressions ciblées. Livre une PR cohérente.
4. En parallèle si les fichiers sont distincts, traite **A05/A06/A07** : géographie/origines, contrôle complet des sorties selon les droits, vraies comparaisons de versions. Une seule personne possède `src/nautique/engine.js` pour un lot donné.
5. Traite **A04/A08** : chemin HTTP de validation et séparation entre lacune détectée, correction et gain prouvé. Applique **A09** aux statuts de livraison qui servent de preuves.
6. Raccorde ensuite le contrat commun et le parcours P000 selon les dépendances du backlog. Le premier livrable utile doit traverser les objets existants, deux scénarios, une décision, une mission et un reçu.

### Ce qu'une livraison doit contenir

Une livraison expose : problème utilisateur ou contrat cassé ; cause ; changement ciblé ; comportement obtenu ; cas d'échec ; preuve reproductible ; limites restantes ; IDs du backlog ; prochaine dépendance. Elle nomme le commit et l'environnement utilisés. Les tâches concernées des volumes sont rapprochées avec leurs preuves, sans réécrire les sources historiques.

Un fichier ajouté, une capture, un compte de couches, un nombre de skills ou un test vert isolé ne ferme pas à lui seul le résultat attendu. Les critères de chaque note prévalent sur une déclaration narrative de réussite.

### Contraintes de travail

- Réutilise les identités, fusions, graphes, stockage, études et interfaces présents. Propose une migration uniquement pour un blocage mesuré, avec plan de transition.
- Conserve les états observé/déclaré/inféré/simulé/exploratoire, les inconnus et les contradictions. Les fixtures restent identifiées dans les données et dans la sortie.
- Un run ne se valide pas comme résultat métier par sa seule fin de processus. Un gain requiert une mesure avant/après ; une promotion requiert une revue distincte.
- Une absence de données ne devient ni fermeture d'entreprise, ni absence de service, ni zéro, ni confirmation d'une hypothèse.
- Toute branche de code répond à un résultat limité. Évite les lots mêlant refonte générale du front, changement de base, expansion mondiale et correctif métier.
- La PR #32 est à qualifier comme refonte d'interface. Vérifie sa reproductibilité, son périmètre et ses non-régressions ; elle ne remplace aucun correctif de moteur laissé inchangé.
- Prépare les démarches et pièces réversibles déjà mandatées. Un envoi à un tiers, un engagement ou une dépense nécessite l'autorisation qui lui correspond ; réutilise les autorisations déjà accordées. Un manque d'accès n'empêche pas d'achever les autres éléments préparables.

## Organisation du pilotage

| Fonction | Responsabilité |
| --- | --- |
| ChatGPT, direction et intégration | Priorités, interfaces, critères, revue des preuves, décisions de passage |
| Freebuff, exécution | Reproduction, implémentation, documentation utile, tests et dossier de livraison |
| Vérificateur distinct de l'auteur | Rejeu des cas décisifs, lecture des sorties et limites, verdict argumenté |
| Jules, porteur du produit | Finalité, arbitrages métier, autorisations externes et résultat d'usage |

Maximum proposé : deux lots d'implémentation indépendants et une file de revue. Si deux travaux touchent le même moteur, les sérialiser. Les noms de bureaux décrivent des fonctions ; ne leur invente pas une activité ou un responsable humain.

## Format du retour attendu à chaque lot

```text
Lot / IDs existants :
SHA de base / SHA livré :
Résultat visé :
Symptôme avant et commande :
Changement et cause traitée :
Résultat après et pièces :
Cas négatifs et limites :
Environnement réellement observé :
Temps, coût, assistance :
Verdict du vérificateur :
État proposé / prochaine dépendance :
```

Le premier retour doit montrer la reproduction et un correctif engagé. Il ne doit pas se limiter à reformuler cette instruction ou à produire un nouveau catalogue de tâches.

## Règle de clôture

Les états opérationnels sont `ready`, `in_progress`, `in_review`, `accepted`, `blocked`, `deferred`. `accepted` requiert une preuve et un vérificateur. La progression technique G2 ne ferme pas P000 : l'usage assisté et son résultat réel restent à constater selon `01-P000.md`.

La direction se poursuit lors des sessions et des livraisons disponibles. Ce document n'implique ni surveillance permanente ni exécution en arrière-plan non configurée.
