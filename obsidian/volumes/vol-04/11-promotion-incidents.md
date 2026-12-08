---
volume: 04
section: 11
section_titre: "Promouvoir les modèles et corriger les incidents"
pages_source: [72, 73]
pages_internes: "13-14"
statut: proposition
theme: "champion/challenger, canari, retour arrière, incidents"
---

# 11 — Promouvoir les modèles et corriger les incidents

> Pages PDF 72 (fin) et 73 (début). Section annoncée page 13 au sommaire.

## PDF 72 (p. 13/18) — Registre, observation, canari

**Ce que dit la page**

- « Le service en place serait le champion ; les nouveaux candidats seraient challengers ». Le registre conserve « versions, liens de filiation, métriques et décisions ».
- MLflow documente les mécanismes de versions, alias et traçabilité pouvant soutenir cette organisation [6]. « L'outil ne fournirait pas à lui seul l'indépendance de validation ni l'autorisation de déploiement ».
- Après validation hors ligne, un challenger passe « en mode observation : il traiterait des requêtes autorisées sans piloter les décisions des utilisateurs ». Les écarts sont examinés.
- Puis « Un canari pourrait ensuite recevoir une fraction limitée du trafic, par exemple 5 %, uniquement dans le périmètre testé ».
- « La montée de charge dépendrait d'un volume suffisant et de critères préétablis, pas seulement d'un nombre de jours ».

**Chiffres, noms, définitions** : 5 % de trafic pour le canari (exemple) ; référence [6] MLflow ; trois états (champion, challenger, canari).

**Décidé / proposé** : progression validation hors ligne → observation → canari → montée conditionnelle.

**Ouvert** : les critères de montée ne sont pas chiffrés au-delà de l'exemple 5 % (non vérifié).

**Engagement créé** : un challenger en observation ne pilote pas les décisions des utilisateurs.

## PDF 73 (p. 14/18) — Retour arrière, incidents, puis sections 12 et 13

**Ce que dit la page (partie section 11)**

- « Le paquet de retour arrière inclurait modèle, adaptateur, routeur, prompts, index compatible et schémas ».
- « Changer uniquement les poids ne suffirait pas si la régression vient d'un extracteur ou d'un connecteur ».
- « Les sorties produites pendant l'incident resteraient identifiables » ; « Les opérations déjà réalisées dans le monde auraient leur propre procédure de correction ; restaurer un modèle ne les annule pas ».
- Classification d'incident : « mauvaise source, identité, fuite temporelle, défaut de récupération, calcul, hallucination, autorisation, latence ou coût ». L'équipe corrige « d'abord la cause ». Une source erronée peut être suspendue et son index reconstruit « sans entraîner de nouveau modèle ». Les clients affectés et responsables compétents sont informés « selon le processus de service convenu ».
- Corrections : elles alimentent « un jeu de régression après contrôle des droits » ; « Elles n'entreraient pas automatiquement dans l'entraînement ». Une post-analyse précise « étendue, cause, remède, versions touchées et mesure de non-récurrence ».
- « Le programme conserverait aussi les candidats refusés afin de ne pas répéter des expériences coûteuses déjà infirmées ».

**Chiffres, noms, définitions** : six composants du paquet de retour arrière ; neuf classes d'incident ; cinq éléments de post-analyse.

**Décidé / proposé** : retour arrière multi-composants ; correction de cause avant tout réentraînement ; conservation des candidats refusés.

**Ouvert** : le processus de service et les délais de notification ne sont pas décrits (non vérifié).

**Engagement créé** : une correction validée n'entre pas automatiquement dans l'entraînement ; restaurer un modèle n'annule pas les opérations faites dans le monde.

**À retenir** : champion/challenger, observation puis canari 5 %, retour arrière complet, neuf classes d'incident.
