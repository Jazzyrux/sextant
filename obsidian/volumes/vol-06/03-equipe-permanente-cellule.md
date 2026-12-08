---
volume: 06
section: 3
titre: "Une équipe permanente dans chaque cellule"
pages_source: "102"
pages_internes: "5 / 17"
statut: proposition
theme: "organisation interne d'une cellule et identités d'agents"
---

# §3 — Une équipe permanente dans chaque cellule

## Ce que dit la section

Chaque cellule disposerait de **huit rôles permanents**, avec « identité, mandat, mémoire, sessions et permissions distinctes ». Ces agents peuvent lancer des tâches de calcul temporaires. Une nuance est écrite noir sur blanc : « Une identité persistante ne signifie pas qu'un modèle coûteux raisonne sans interruption. »

Trois garde-fous complètent la table :

- le **responsable humain** de l'activité est distinct des identités logicielles ;
- « les responsabilités comptables, contractuelles ou métier ne seraient pas créées par l'agent qui s'attribue un titre » ;
- certaines décisions sont couvertes par un mandat durable ; les situations hors mandat sont préparées pour arbitrage.

Les équipes transversales de Starnet (infrastructure, sécurité, modèles, juridique, finances, expertise pays) fournissent des moyens mais « ne remplaceraient pas la responsabilité de livraison de la cellule ». Le contrôle qualité d'une prestation complexe peut mobiliser une personne qualifiée, « son coût serait inclus dans l'économie de l'activité ».

Ordre de grandeur : « À **85 cellules**, huit rôles représenteraient **680 identités d'agents** », plus les fonctions communes. Cela ne demande « pas 680 appels simultanés ni 680 serveurs dédiés » : le planificateur attribue les workers selon les échéances, les budgets et les ressources disponibles.

## Détail page par page

### Page 102 of 114 — page 5 / 17

La page commence par la fin du §2 (demande multi-cellules, élimination des échanges internes — voir [[02-familles-activites]]), puis contient tout le §3 :

- la règle des huit rôles permanents et la mise en garde sur l'identité persistante ;
- la table des huit rôles avec responsabilité et sortie vérifiable ;
- la séparation d'avec le responsable humain ;
- le rôle des équipes transversales et le coût du contrôle humain ;
- le calcul 85 × 8 = **680 identités**, et le refus de le lire comme 680 appels simultanés ou 680 serveurs.

## Table du §3 (transcrite ligne par ligne, p. 102)

| Agent de cellule | Responsabilité | Sortie vérifiable |
|---|---|---|
| Directeur d'activité | Objectifs, arbitrages et plan hebdomadaire | Décisions DR et budget engagé |
| Scout | Besoins, clients et partenaires potentiels | Opportunités OPP documentées |
| Recherche | Marché, contraintes et comparaison des offres | Dossiers RB et hypothèses à tester |
| Construction | Produits, intégrations et supports | Versions REL et tests de fonctionnement |
| Commerce | Acquisition, propositions et suivi autorisé | Contrats, commandes et consentements utiles |
| Opérations | Livraison, incidents et satisfaction | Preuves de réalisation et délais |
| Finance | Facturation, coûts et trésorerie | Comptes de cellule réconciliés |
| Qualité | Acceptation, droits et contrôles indépendants | Rapports, refus et corrections |

## Ce qui est décidé (au titre de la conception)

- Huit rôles permanents par cellule, avec des droits et des mémoires séparés.
- Chaque rôle a une sortie vérifiable nommée (DR, OPP, RB, REL, contrats, preuves, comptes, rapports).
- Un agent ne peut pas se créer une responsabilité en s'attribuant un titre.
- Le planificateur, et non le nombre d'identités, détermine la charge réelle.

## Ce qui reste ouvert

- Aucun coût par identité, aucun coût de calcul, aucun effectif humain n'est chiffré.
- Le rôle « Recherche » de la cellule et l'équipe « recherche » de la branche quantitative (§10) ne sont pas reliés explicitement : **non vérifié**.
- La procédure d'arbitrage hors mandat n'est pas décrite (qui arbitre, sous quel délai).
- Le texte ne dit pas ce qui arrive à la mémoire d'une cellule arrêtée : voir [[15-apprentissage-sans-melange]] pour les traces, rien sur les identités.
- « Plusieurs clients servis avec le même socle » (§7) n'est pas relié ici à la taille de l'équipe.

## Engagement créé

- Toute cellule doit avoir un responsable humain distinct de ses agents, et ce responsable doit être nommé dans la fiche (voir [[19-fiche-operationnelle]]).
- Le coût du contrôle qualité humain entre dans l'économie de l'activité, pas dans un budget central invisible.
- Une équipe transversale ne peut pas être rendue responsable d'une livraison qu'elle n'exécute pas.

## Voir aussi

- [[04-enveloppe-reproduction]] — ce qu'une cellule fille copie, et ce qu'elle ne copie pas
- [[16-interfaces-equipes]] — qui produit OPP, RB, REL
- [[19-fiche-operationnelle]] — où sont écrits le directeur agent et le responsable humain
