---
volume: 01
section: 3
titre: "Un compilateur de projets"
pages_source: "3-4"
statut: proposition
theme: "Demande transformée en programme d'opérations ; langage, contraintes, opérateurs habilités"
---

# 3 · Un compilateur de projets

Pages source : 3 (début de la section) et 4 (fin, y compris six lignes de tableau).

## Page 3 — Le programme d'opérations

### Ce que dit la page

- ATLAS transformerait une demande en un **programme d'opérations réelles**. Chaque opération
  porterait six attributs (p. 3) : entrées, conditions préalables, ressources, responsable, fenêtre
  temporelle, résultat attendu.
- La **composition** établirait les dépendances entre opérations (p. 3).
- Exemple **fictif** : organiser une prestation nautique pour **40 personnes** exige une
  combinaison de capacités confirmées, des départs compatibles, les équipages nécessaires, un accès
  à l'embarquement et une proposition commerciale cohérente. Affirmation de méthode :
  « Additionner des capacités affichées sur des sites ne suffit pas à établir cette faisabilité »
  (p. 3).
- Répartition des rôles entre trois composants (p. 3) :
  - le **modèle de langage** interprète la demande et propose des plans candidats ;
  - un **moteur de contraintes** contrôle budgets, quantités, horaires, distances et
    incompatibilités **formalisées** ;
  - les **opérateurs habilités** confirment les informations métier qui ne peuvent pas être
    établies automatiquement.
- Tableau « Élément du programme » — première partie, trois lignes sur la page 3 (p. 3) :

| Élément du programme | Exemple de contenu |
|---|---|
| Résultat | Prestation de deux heures pour le groupe convenu |
| Contraintes fermes | Date, budget maximal, capacité confirmée, accessibilité demandée |
| Préférences | Même embarcadère, départs rapprochés, service additionnel |

## Page 4 — Fin du tableau et diagnostic d'échec

### Ce que dit la page

- Suite du tableau, quatre lignes (p. 4) :

| Élément du programme | Exemple de contenu |
|---|---|
| Dépendances | Disponibilité du bateau, du personnel et du point d'embarquement |
| Engagement | Offre précise, fournisseur responsable, échéance de confirmation |
| Repli | Ressource substituable ou proposition alternative autorisée |
| Vérification | Confirmation fournisseur et preuve de prestation acceptée |

Le tableau complet compte donc **sept éléments** : résultat, contraintes fermes, préférences,
dépendances, engagement, repli, vérification (p. 3-4).

- Exigence de diagnostic : le compilateur devrait **expliquer pourquoi un plan échoue**. Le texte
  oppose deux messages (p. 4) :
  - « Aucun plan trouvé avec les données disponibles » → signale une **limite de recherche** ;
  - « cette contrainte rend les trois offres reçues incompatibles » → établit une
    **incompatibilité dans un périmètre connu**.
- Limite assumée : la vérification reste **locale aux contraintes effectivement modélisées**. Une
  représentation informatique ne prouve ni la conformité d'une opération ni la fiabilité d'une
  ressource physique (p. 4).

### Décidé / proposé

- Sept éléments par programme ; dépendances calculées par composition (p. 3-4).
- Séparation stricte entre interprétation (modèle de langage), contrôle (règles) et confirmation
  (opérateur habilité) (p. 3).
- Deux classes de messages d'échec, qui ne doivent pas être confondues (p. 4).

### Ouvert

- Le nombre **trois** dans « les trois offres reçues » est un exemple de rédaction, pas un
  paramètre (p. 4).
- Aucune liste des contraintes réellement modélisables n'est donnée. **Non vérifié** : on ne sait
  pas quelles incompatibilités le moteur saurait formaliser.
- Aucun format d'échange entre le modèle de langage, le moteur de contraintes et les opérateurs
  n'est spécifié (p. 3-4).

## Engagement créé par la section

Un plan refusé doit toujours être accompagné de la contrainte ou de la limite qui le refuse. Un
message d'échec générique ne satisfait pas la page 4.
