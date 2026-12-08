---
volume: 02
section: 11
titre: "Coûts capacité et métriques"
pages_source: [18, 19]
pages_pdf: "37, 38"
statut: proposition
theme: "Unités de coût, formule proposée, coût pays, tableau de bord, budgets bornés"
---

# 11 — Coûts capacité et métriques

Pages 18 (à partir du titre « 11 Coûts capacité et métriques ») et 19 (deux premiers paragraphes).

## Page 18 (PDF 37) — unités, formule, coût d'un pays, tableau de bord

**Idée.** La page pose une méthode de calcul du coût, sans aucun prix supposé. Elle distingue le coût d'un agent, d'un pays et d'un client, et définit ce que le tableau de bord doit mesurer.

**Chiffres et noms.** Unités consommées : « missions, tokens entrants et sortants, appels d'outils, volume stocké, transferts, traitement, observations achetées et temps humain ». Deux paramètres de capacité : « cinq rôles par pays », « vingt pays représentent cent identités pays ». Six mesures de tableau de bord. Seuil d'alerte : « Une estimation à 80 % de l'enveloppe peut déclencher une revue ».

**Définitions.**
- Base de calcul : « Le coût mensuel est calculé à partir des unités consommées ». « Les tarifs proviennent des contrats et factures réellement retenus. Aucun prix de marché n'est présumé dans cette feuille de route. »
- Formule : « Coût agents = somme des missions de chaque classe × coût moyen mesuré d'une mission de cette classe. » Le coût moyen comprend « tokens entrants × tarif entrant, tokens sortants × tarif sortant, outils, traitement et reprise ». Le coût total ajoute « abonnements fournisseurs, stockage, réseau, exploitation, contrôle humain et réserve d'incident ». « Les dépenses de laboratoire sont isolées de celles nécessaires à servir un client. »
- Coût d'un pays : « sa veille, ses particularités d'identité, ses licences et son support, puis sa part justifiée des capacités communes ». « Avec cinq rôles par pays, vingt pays représentent cent identités pays ; cela ne signifie ni cent modèles actifs ni cent tâches simultanées. » « La concurrence est limitée par quotas, mémoire, réseau, budgets et capacité de revue. Les tâches de veille peuvent être regroupées et les événements inchangés filtrés avant appel d'un modèle. »
- Tableau de bord : « coût par mission acceptée, coût par entité utile mise à jour, délai d'intégration, heures humaines, couverture et erreurs ». « Le dénominateur des missions réussies inclut abandons et reprises significatives. Une sortie produite n'est pas nécessairement un résultat accepté. Les scores de qualité restent séparés ; aucune moyenne ne doit masquer un échec de droits ou d'accès. »

**Décidé.** Le coût se mesure par mission acceptée, jamais par volume produit. Les dépenses de laboratoire sont séparées de celles du service client. Les identités pays ne sont pas des modèles actifs.

**Ouvert.** Aucun montant n'est donné : ni coût de mission, ni budget de pays, ni tarif. Le coût moyen par classe de mission reste « mesuré », donc à produire. La méthode de « part justifiée » des capacités communes n'est pas détaillée.

**Engagement.** Aucune prévision de coût sans facture ou contrat qui la fonde. Aucun succès affiché sans distinguer sortie produite et résultat accepté.

## Page 19 (PDF 38) — budgets bornés et priorités

**Idée.** La page ferme la section des coûts sur la règle de budget, puis ouvre le backlog et les jalons.

**Chiffres et noms.** Trois bornes : « plafond de mission, enveloppe quotidienne de veille et limite d'essais par candidat ». Un seuil : « 80 % de l'enveloppe ». Priorités P0, P1, P2 (suite en page 20 pour P3 et P4).

**Définitions.** « Les budgets sont prévisibles et bornés ». Le seuil de 80 % « est une proposition réglable ». « La suspension cible d'abord les enrichissements optionnels. Les obligations déjà prises doivent disposer de ressources réservées et d'un plan de continuité. »

**Décidé.** Trois plafonds de budget au moins. La revue se déclenche à 80 % de l'enveloppe. La réduction frappe d'abord les enrichissements optionnels, jamais les obligations déjà prises.

**Ouvert.** Les valeurs des plafonds ne sont pas fixées. Le texte ne dit pas qui prononce la suspension.

**Engagement.** Toute obligation acceptée doit avoir des ressources réservées et un plan de continuité avant l'engagement.

## Ce que la section laisse à faire

- Mesurer le coût moyen par classe de mission à partir des factures réelles (p18).
- Fixer les trois plafonds : mission, veille quotidienne, essais par candidat (p19).
- Construire le tableau de bord avec les six mesures et le dénominateur incluant abandons (p18).
- Nommer l'autorité qui suspend une file ou une tâche optionnelle (p19).
