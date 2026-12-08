---
volume: 04
section: 15
section_titre: "Modèles de fiches opérationnelles"
pages_source: [75, 76]
pages_internes: "16-17"
statut: proposition
theme: "fiches DV, MC, ER, REL"
---

# 15 — Modèles de fiches opérationnelles

> Pages PDF 75 (fin) et 76 (début). Section annoncée page 16 au sommaire.

## PDF 75 (p. 16/18) — Fiche DV et fiche MC

**Ce que dit la page**

- **Fiche de jeu de données DV** : identifiant, propriétaire, objectif, unités d'observation, pays, langues, période et sources SC. Elle détaille « collecte, règles d'inclusion, exclusions, doublons, annotations, données personnelles et droits par usage ». Elle précise « event_time, known_at, partitions, fenêtres de séparation et empreintes des manifestes ».
- Partie qualité : « distribution des labels, erreurs connues, couverture manquante, contrôles humains et accords entre annotateurs ». Partie exploitation : « conservation, retrait, fréquence de revue, dépendances et procédure de correction ».
- « Une rubrique distinguerait données réelles, synthétiques et simulées ». « Les champs inconnus seraient renseignés comme tels et associés à une action ».
- **Fiche de candidat MC** : « tâche, version de base, licence, adaptateur, DV, ER, modalités, limites de contexte et matériel ». Elle précise « utilisateurs visés, pays validés, usages exclus, seuils d'abstention et dépendances de recherche ».
- La démarche s'appuie sur les Model Cards, « qui proposent une documentation des usages et performances dans différentes conditions » [7].
- Résultats de la MC : « référence comparée, test indépendant, sous-groupes pertinents, calibration, rétention, coût, latence et incidents connus ».
- Décision de promotion : « évaluateurs, responsable humain, conditions, expiration éventuelle et référence REL ». « Une amélioration non statistiquement concluante serait décrite comme telle ».

**Chiffres, noms, définitions** : fiche DV en trois parties (identité, qualité, exploitation) ; fiche MC en trois blocs (description, résultats, décision) ; référence [7] Model Cards.

**Décidé / proposé** : quatre fiches normalisées (DV, MC, ER, REL) dont deux décrites ici.

**Ouvert** : les valeurs à remplir ne sont pas données (non vérifié).

**Engagement créé** : un champ inconnu est déclaré inconnu et associé à une action ; une amélioration non concluante est décrite comme telle.

## PDF 76 (p. 17/18) — Fiche ER et fiche REL, puis sections 16 et 17

**Ce que dit la page (partie section 15)**

- **Fiche d'expérience ER** : « question, hypothèse, métrique primaire, métriques de protection, référence, budget, durée maximale et condition d'arrêt ». Elle liste « versions de données et code, environnement, paramètres, graines, journal de calcul et artefacts ».
- « La conclusion distinguerait résultats observés, interprétations et prochaines expériences ». « Une expérience négative conserverait une conclusion exploitable ».
- **Fiche de version REL** : elle associe « versions compatibles de modèles, prompts, outils, index, code et règles d'autorisation ». Elle indique « périmètre, quotas, métriques surveillées, conditions du canari, responsables d'astreinte et procédure de restauration ».
- « Son approbation ne vaudrait que pour ce périmètre ». « Une extension de pays ou un changement de source majeur déclencherait une nouvelle validation ».

**Chiffres, noms, définitions** : huit champs d'ER ; douze champs de REL ; aucun chiffre numérique sur la page.

**Décidé / proposé** : contenu minimal des fiches ER et REL.

**Ouvert** : format de stockage des fiches non défini (non vérifié).

**Engagement créé** : une approbation REL ne vaut que pour son périmètre.

**À retenir** : quatre fiches normalisées ; une REL approuvée ne couvre que son périmètre.
