---
volume: 01
section: 13
titre: "Les fondations techniques existantes"
pages_source: "11-12"
statut: proposition
theme: "A2A, UCP, AP2, architecture du moteur de missions, idempotence, séparation des secrets"
---

# 13 · Les fondations techniques existantes

Pages source : 11 (protocoles, choix de base de données) et 12 (schéma d'architecture, rôles,
sécurité, reprise).

## Page 11 — Protocoles et première architecture

### Ce que dit la page

- **A2A** décrit la **découverte des agents**, leurs **capacités** et le **cycle de vie des
  tâches**. **UCP** prévoit des **profils d'entreprise** publiant des **capacités commerciales** et
  plusieurs **modes d'interaction**. Limite posée : ces protocoles facilitent
  l'**interopérabilité** ; ils **ne certifient pas** la qualité d'un fournisseur (p. 11, renvois
  [5] et [6]).
- **AP2** décrit des **autorisations de paiement sous contraintes**, dont un **mode autonome avec
  mandat préalable**. La documentation de **checkout UCP** exige une **finalisation manuelle dans une
  interface de confiance**, **sauf** prise en charge de l'extension **AP2 Mandates**. Conclusion
  posée : « L'achat autonome dépend donc du support et des autorisations effectivement disponibles »
  (p. 11, renvois [7] et [8]).
- Première architecture proposée, à la première personne (« je proposerais ») (p. 11) : une **base
  principale** pour les données et relations, un **stockage de documents**, un **moteur durable de
  missions**, quelques **connecteurs** et un **moteur de contraintes**.
- **PostgreSQL avec PostGIS** serait un **candidat** pour la partie géographique ; le **choix final
  dépendrait du prototype** et des besoins d'exploitation (p. 11). Aucun choix n'est arrêté.

## Page 12 — Architecture et robustesse

### Ce que dit la page

- Schéma d'architecture, cinq blocs légendés (p. 12) :
  - **Objectif et mandat** — « Résultat attendu et limites » ;
  - **Interprétation et propositions** — « Modèle de langage » ;
  - **Vérification des contraintes** — « Règles et calculs structurés » ;
  - **Moteur durable de missions** — « États, échéances et engagements » ;
  - **Systèmes des partenaires** — « Disponibilités et confirmations ».
  Le schéma se ferme par **Résultats et provenance** — « Preuves, coûts et écarts ».
- Répartition des responsabilités, en quatre phrases (p. 12) :
  - le **modèle de langage** interprète, propose et explique ;
  - les **règles structurées** contrôlent ce qui peut être vérifié ;
  - le **moteur de missions** gère les **échéances**, les **reprises** et les **actions
    autorisées** ;
  - les **systèmes des partenaires** établissent si une réservation, un paiement ou une opération a
    **effectivement été accepté**.
- **Sécurité des entrées** : une **page externe** ou un **email fournisseur** serait traité comme
  **une donnée à examiner**. Son contenu **ne pourrait pas modifier les permissions d'un agent**.
  Les **secrets** et **accès** seraient **séparés par client et par rôle** (p. 12).
- **Idempotence** : les opérations engageantes utiliseraient, **lorsque les partenaires le
  permettent**, des **identifiants de requête stables** et des mécanismes d'idempotence pour éviter
  qu'une même demande soit exécutée **plusieurs fois** (p. 12).
- **Après une interruption**, le moteur **vérifierait l'état externe avant toute relance**. Si le
  résultat demeure **inconnu**, il **suspendrait l'action pour rapprochement**, sans supposer ni
  l'échec ni la réussite (p. 12).
- **Tâches longues** : leur état serait conservé **hors du contexte du modèle**. Cette séparation
  permet de **changer de modèle** ou de **reprendre une mission** sans perdre les engagements déjà
  enregistrés. Un **graphe spécialisé**, un **moteur analytique séparé** ou une **infrastructure de
  streaming** ne seraient ajoutés **qu'en réponse à un besoin mesuré** (p. 12).

### Décidé / proposé

- Cinq composants et une sortie « résultats et provenance » (p. 11-12).
- Séparation interprétation / règles / exécution / systèmes partenaires (p. 12).
- Le contenu externe est une donnée, jamais une permission (p. 12).
- Idempotence et vérification de l'état externe avant relance (p. 12).
- État des tâches longues hors du contexte du modèle (p. 12).
- Aucune brique supplémentaire sans besoin mesuré (p. 12).

### Ouvert

- **PostgreSQL/PostGIS est un candidat, pas une décision** (p. 11). **Non vérifié** : le choix
  final.
- Aucune version de protocole n'est citée : A2A, UCP et AP2 sont nommés sans numéro de version
  (p. 11). **Non vérifié**.
- Les connecteurs ne sont pas énumérés (p. 11). **Non vérifié**.
- La condition « lorsque les partenaires le permettent » laisse l'idempotence **non garantie** chez
  tous les partenaires (p. 12). Le texte ne dit pas comment traiter un partenaire sans idempotence.
- Aucun hébergement, aucune infrastructure d'exploitation, aucun coût d'infrastructure (p. 11-12).
  **Non vérifié**.

## Engagement créé par la section

Un contenu externe ne doit jamais modifier une permission. Une action interrompue doit être
rapprochée avant relance, jamais supposée réussie ou échouée (p. 12).
