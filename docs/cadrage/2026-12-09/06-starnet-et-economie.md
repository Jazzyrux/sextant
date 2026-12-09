# Chantier 06 — Starnet, responsabilités et économie par résultat

**Directive du 9 décembre 2026.** Référence auditée : `a2e47abd984a15f0dc46bf48549992433dce1eb5`. Cette note cadre les livraisons ; elle ne certifie aucune instance distante, activité commerciale ou correction du runtime.

## Mandat et priorité

Starnet doit fournir les travaux nécessaires à **P000 : rendre démontrable un cycle ATLAS complet, de l’observation sourcée à une décision puis à son résultat**. Chaque exécution doit relier un besoin, un responsable, une enveloppe, un résultat et une preuve. La taille du roster ne constitue pas une mesure de production utile.

Le code déclare six bureaux : acquisition, source, quart de nuit, marketing, analyses et commerce. Les trois premiers référencent des modules ; les trois derniers portent `modules: []` et `future: true`. Les six volumes documentaires décrivent d’autres dimensions du programme. Ces organisations doivent être rapprochées explicitement. [Source : bureaux](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/services/starnet/core/offices.js#L23-L97).

Les états de bureau consultent aussi des fichiers runtime. Leur absence du checkout ne démontre pas l’absence d’une instance distante. Afficher marketing, analyses et commerce comme fonctions déclarées vides tant qu’aucune activité vérifiable ne les renseigne ; une fiche ajoutée ne suffit pas à prouver une capacité livrée.

## Livraisons dans l’ordre

### 1. P0 — Relier organisation, exécution et preuve

Produire une table bureau → capacité → module → job → responsable → état observé → preuve. Conserver « non vérifié » lorsqu’un runtime est inaccessible. Séparer rôle permanent, worker, appel de modèle et résultat accepté. Ne pas multiplier les équipes pour faire correspondre artificiellement les six volumes aux six bureaux.

Le contrat cible, à raccorder en P1 avec le runtime, prévoit pour chaque job : objectif, entrées versionnées, résultat attendu, propriétaire, destinataire, budget, durée limite, concurrence autorisée, outils, clé d’idempotence, politique de reprise et critère de fin. Les états terminé, échoué, partiel, annulé et résultat inconnu doivent correspondre aux faits constatés. Une reprise doit interroger l’effet précédent avant de répéter une action engageante.

Les anomalies du runtime qui permettent un faux succès bloquent les recettes concernées. Le chantier d’exécution les corrige ; Starnet apporte un cas de job et une preuve de résultat attendu pour éviter une validation seulement structurelle.

### 2. P1 — Affecter les fonctions au premier cycle

Affecter acquisition/source à la lacune utile au cas ; données/produit aux objets et options ; laboratoire à la comparaison ; vérification à l’acceptation. Utiliser les modules existants et des interfaces communes. Les responsabilités doivent rester compréhensibles même si un seul exécutant porte plusieurs fonctions.

L’organisation révisée prévoit des services partagés et des cellules pays qui justifient leurs ressources. Appliquer cette règle : créer un worker pour une file utile mesurée, avec une limite de coût ; le suspendre lorsque la file disparaît ou que la qualité se dégrade. [Source : organisation](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/organisation-agents.md).

Livrer un passage complet suivi : job déclenché, entrées, décisions, résultat, revue et coût. Réserver les transitions commerciales aux actes effectivement couverts par leur mandat. Le mandat d’implémentation ne constitue pas une commande de prestation auprès d’un tiers.

### 3. P1 — Mesurer l’économie du résultat

Créer un relevé par dossier : temps humain de préparation, vérification, correction et support ; appels modèles ; acquisition de données ; stockage et calcul attribuables ; coûts fournisseurs ; reprises et échecs. Conserver quantité, unité, tarif appliqué et origine. Une valeur inconnue ne devient pas zéro.

Pour les essais techniques, publier le coût d’un résultat vérifié et la charge humaine. Pour un usage réel, distinguer demande, devis, engagement, prestation acceptée, encaissement et revenu reconnu. Séparer activité plateforme, activité d’une cellule et flux internes. Une vente interne ne doit pas doubler le revenu externe consolidé.

Comparer le gain utilisateur et la contribution sur des cas comparables. Mesurer aussi demandes non servies, annulations et coûts des essais échoués. Les scénarios historiques de croissance restent des hypothèses ; aucune multiplication d’agents ne les transforme en demande ou en trésorerie. [Source : économie révisée](https://github.com/Jazzyrux/sextant/blob/a2e47abd984a15f0dc46bf48549992433dce1eb5/obsidian/execution/conception/economie/README.md).

### 4. P2 — Transférer une capacité éprouvée

Après recette, préparer un paquet reproductible : contrats, code, sources autorisées, procédure, coût, incidents connus et limites de transfert. Tester une seconde cellule avec une enveloppe distincte et une demande locale qualifiée. Déterminer les fonctions partagées et celles qui exigent une adaptation.

Une cellule descendante reçoit une part explicite des ressources communes. Conserver sa filiation, ses obligations et les raisons d’arrêt. La suspension bloque les nouvelles opérations ; elle ne fait pas disparaître les engagements en cours.

## Recette et dépendances

La recette suit un job réussi, un échec, une reprise et une suspension. Pour chacun, retrouver propriétaire, données, limite de coût, résultat réel et preuve. Le rapport rapproche les totaux économiques sans compter les flux internes deux fois. Il distingue métriques enregistrées et mesures effectivement produites pendant l’essai.

Dépendances : contrats communs du cadrage P000 ; résultat attendu du chantier produit ; corrections du runtime ; coût d’erreur et comparaison du laboratoire. Le prochain travail est choisi selon le blocage du cycle et la valeur du résultat attendu.

**Backlog :** `V05-E01-T01/T02/T03`, `V05-E02-T01/T02`, `V05-E03-T02/T03`, `V05-E06-T01/T02/T03`, `V06-E01-T01/T02/T03`, `V06-E02-T03`, `V06-E04-T01/T02`, `V06-E05-T01/T02/T03`. Rapprocher les preuves des [volumes 05](../../../obsidian/execution/volumes/05-commercialisation/BACKLOG.md) et [06](../../../obsidian/execution/volumes/06-exploitation/BACKLOG.md). Une tâche se clôt sur son résultat revu, pas sur le nombre d’identités créées.
