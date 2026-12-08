---
volume: 01
section: 4
titre: "Les engagements conditionnels"
pages_source: "4-5"
statut: proposition
theme: "Accords entre acteurs qui attendent les autres ; états d'engagement ; compensation"
---

# 4 · Les engagements conditionnels

Pages source : 4 (début de la section) et 5 (schéma, limites, résultat visé).

## Page 4 — Le mécanisme conditionnel

### Ce que dit la page

- Constat économique de départ : « Une grande partie de la valeur se trouverait dans les projets
  où chacun attend les autres » (p. 4).
- Exemple **fictif** à trois acteurs (p. 4) : une marina envisagerait une **borne électrique** si
  des exploitants s'engageaient à l'utiliser ; les exploitants convertiraient des bateaux si la
  borne existait ; l'installateur proposerait une meilleure configuration si **deux marinas**
  coordonnaient leurs commandes.
- Forme déclarative proposée, citée : « Je participe si ces conditions sont réunies avant cette
  date » (p. 4). Le moteur rechercherait un **ensemble compatible**, présenterait les dépendances,
  puis coordonnerait les confirmations **suivant les mécanismes réellement proposés par les
  partenaires**.
- Cinq états à distinguer (p. 4), chacun avec une échéance et des conséquences explicites :
  1. intérêt déclaré ;
  2. devis ;
  3. option temporaire ;
  4. confirmation ;
  5. exécution.
- Règle de disponibilité : une ressource réservée serait **retirée des capacités libres** dans les
  calendriers qu'ATLAS contrôle ou synchronise **effectivement**. Les autres disponibilités seraient
  **reconfirmées auprès du fournisseur** avant engagement (p. 4).

## Page 5 — Schéma, non-atomicité, autorité

### Ce que dit la page

- Schéma conceptuel à quatre nœuds (p. 5), légendé « Schéma conceptuel d'un accord entre plusieurs
  acteurs » :
  - Marina — « Infrastructure sous conditions » ;
  - Exploitants — « Usage sous conditions » ;
  - Installateur — « Offre sous conditions » ;
  - Accord compatible — « Échéances et dépendances vérifiées ».
- Deux sorties du schéma : « Conditions réunies → Confirmer selon les mandats » et « Condition
  manquante → Réviser le plan ou arrêter » (p. 5).
- Limite majeure : « La coordination ne serait pas une transaction atomique universelle » (p. 5).
  Certains systèmes externes ne permettent **ni option ni annulation automatique**. ATLAS devrait
  prévoir l'**ordre des engagements**, les **confirmations à revérifier** et les **compensations
  disponibles**.
- Définition donnée : une compensation peut être une **annulation avec frais** ; elle n'efface pas
  nécessairement le coût de l'échec (p. 5).
- Résultat visé : rendre un accord possible entre plusieurs acteurs **tout en montrant qui porte
  chaque engagement**. Limite d'autorité, formulée comme un interdit : le système n'aurait pas
  autorité pour engager une ressource simplement parce qu'il connaît son existence (p. 5).

### Décidé / proposé

- Engagements conditionnels avec date limite, comme primitive produit (p. 4).
- Cinq états d'engagement, séparés et horodatés (p. 4).
- Recherche d'un ensemble compatible, puis coordination des confirmations (p. 4).
- Compensation explicite à la place de l'atomicité (p. 5).

### Ouvert

- Le nombre **deux marinas** de l'exemple est illustratif (p. 4).
- Aucun mécanisme de mandat ni de signature n'est décrit dans cette section ; la page 5 renvoie
  seulement à « Confirmer selon les mandats ». Les mandats sont traités plus loin (p. 12, 17) mais
  sans spécification. **Non vérifié**.
- Aucune règle de priorité entre engagements concurrents sur la même ressource n'est donnée, sinon
  la règle de retrait des capacités libres (p. 4). **Non vérifié** : que se passe-t-il si deux
  ensembles compatibles se disputent la même ressource ?
- Le coût et le délai d'une compensation ne sont pas chiffrés.

## Engagement créé par la section

Le produit doit distinguer cinq états d'engagement et afficher qui porte chaque engagement. Une
réservation ne peut pas être traitée comme une confirmation, ni une confirmation comme une
exécution (p. 4-5).
