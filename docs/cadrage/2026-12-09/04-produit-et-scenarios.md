# Chantier 04 — Produit, relations, scénarios et missions

**Directive du 9 décembre 2026.** Référence auditée : `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Cette note prescrit les livraisons à exécuter ; elle ne corrige ni ne valide les fonctionnalités existantes.

## Résultat attendu et priorité

**P000 : rendre démontrable un cycle ATLAS complet, de l’observation sourcée à une décision puis à son résultat, sur le socle Sextant.** Ce chantier porte le parcours utilisateur de ce cycle. Le premier cas sert à éprouver des objets réutilisables ; il ne réduit pas ATLAS au nautisme.

La cible conserve exploration du monde, relations entre entités, temporalité, possibilités, simulations, missions et amélioration continue. Le volume 01 demande une mesure du travail humain, des dépendances résolues, des engagements obtenus et du résultat livré. La conception révisée relie ces dimensions dans un poste de décision. [Sources : vision](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/volumes/vol-01/01-la-frontiere-concurrentielle.md#L32-L48), [expérience cible](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/experience-cible.md).

W01/W02 apportent des fiches de preuve et des distinctions utiles. Le parcours livré traite surtout des épaves, avec des liens vers des sociétés fictives ; il ne démontre pas la composition d’une prestation. Le registre de mission reste une proposition avec engagements et preuves vides. Réutiliser ces composants en précisant leur portée. [Sources : livraison W01](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/vagues/W01-livraison.md#L63-L76), [mission](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/data/atlas/missions.json).

## Livraisons dans l’ordre

### 1. P0 — Donner un sens stable aux assertions

Relier chaque conclusion à son entité, sa relation, ses pièces, sa date de validité, sa date de connaissance, ses droits et son mode de production. Montrer les désaccords et les informations manquantes. Une capacité annoncée, une disponibilité confirmée, un engagement accepté et une prestation réalisée doivent avoir des états différents.

En P0, corriger les affirmations et transitions déjà présentes. Un bouton ne peut pas produire un état « confirmé » sans la transition et la pièce correspondantes. La fiche de capacité et le dossier de mission navigable sont des livrables P1 : ils permettent de comprendre ce qui est connu, supposé, calculé ou simulé, puis d’ouvrir la preuve.

### 2. P1 — Faire traverser le cycle par deux scénarios

Construire une **fixture intégralement fictive** : demande de 20 personnes pendant deux heures ; moyens A de 16 places, B de 12 places et C de 24 places. Comparer A+B et C. Les identités, prix, équipages, horaires et disponibilités sont des données de test explicitement marquées ; aucune disponibilité réelle n’en découle.

Les deux compositions satisfont la seule quantité si le groupe peut être réparti. Une contrainte « groupe indivisible » exclut A+B. Ajouter ensuite des fenêtres horaires, équipages requis, budget, point de départ et marge entre opérations. Le moteur détermine la compatibilité des contraintes modélisées et explique chaque rejet. Il distingue « incompatible dans ce jeu » de « impossible dans le monde ».

Livrer une comparaison déterministe : mêmes versions et paramètres, mêmes sorties. Afficher séparément coût, délai, ressources, inconnues et confirmations nécessaires. Identifier la prochaine information qui pourrait changer la décision. Le scénario reste une hypothèse tant que ses données ne sont pas confirmées.

### 3. P1 — Relier décision, engagements et résultat

Enregistrer le scénario retenu, son auteur, ses versions et sa justification. Conserver les transitions proposition, demande de confirmation, confirmation reçue, engagement accepté, exécution et résultat, avec exceptions et annulations. Pour un engagement réel, exiger l’acteur habilité, la portée, les conditions, l’échéance et la pièce d’acceptation réelle.

Une nouvelle disponibilité ou une correction doit désigner les plans affectés. L’ancienne décision reste relisible avec ses connaissances contemporaines. Une reprise ne doit ni dupliquer une action ni conclure à un succès lorsque son résultat est inconnu.

### 4. P1 puis P2 — Observer l’utilité et transférer

Comparer un usage autorisé au processus habituel : minutes humaines, erreurs, dépendances résolues et résultat. La fixture valide le comportement technique ; elle ne valide pas ce gain utilisateur. Présenter séparément démonstrateur contrôlé, usage assisté observé et résultat réel.

Après recette, porter les mêmes contrats sur un second contexte. Documenter ce qui se transfère et ce qui exige une nouvelle source, une nouvelle règle ou une validation locale.

## Recette et dépendances

Un vérificateur distinct rejoue le cas nominal et les cas groupe indivisible, budget dépassé, disponibilité inconnue, contradiction, annulation et correction tardive. Il ouvre les preuves, contrôle les deux scénarios et retrouve la décision après redémarrage. Chaque échec attendu produit une explication utile. Le rapport lie entrées, versions, commandes, sorties et limites.

Dépendances : contrats du chantier données/preuve ; exactitude des états du runtime ; protocole de mesure du laboratoire. Développer l’interface sur ces contrats, puis raccorder les composants existants avant de créer des équivalents.

**Backlog à rapprocher :** `V01-E01-T02/T03`, `V01-E02-T01/T02/T03`, `V01-E03-T01/T02/T03`, `V01-E04-T01/T02/T03`, `V01-E05-T01/T03`, `V01-E06-T01/T02` et `V03-E04-T01`. Les IDs désignent les tâches existantes des [volumes 01](../../../obsidian/execution/volumes/01-vision/BACKLOG.md) et [03](../../../obsidian/execution/volumes/03-laboratoire/BACKLOG.md). Les clôturer seulement avec une preuve à la version livrée.
