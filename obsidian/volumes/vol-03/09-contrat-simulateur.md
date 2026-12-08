---
volume: "03"
section: "9 — Le contrat d'un simulateur"
pages_source: "51"
statut: proposition
theme: "contrat de simulation, manifeste d'exécution, acceptation, états du paquet"
---

# 9 — Le contrat d'un simulateur

> PDF p. 51 · document p. 10/18. Statut : proposition.

## Ce que dit la page

« Un simulateur accepté possède un contrat versionné. » Le contrat cadre la question, les résolutions, les unités, les entrées, les sorties, les paramètres et le domaine d'usage. Chaque exécution laisse un manifeste. L'acceptation combine vérification technique et examen sectoriel. Le paquet a des états nommés.

## Détail page par page

### p. 51 — Contrat, manifeste, acceptation, cycle d'états

- **Idée.** Un simulateur n'est utilisable que dans un domaine déclaré et avec une reproductibilité définie.
- **Contenu du contrat.** Question ; résolution temporelle et spatiale ; unités ; entrées obligatoires ; sorties ; paramètres calibrés ; domaine d'utilisation. Il déclare « les phénomènes représentés et ceux qui restent hors modèle ». Il identifie sources des paramètres, distributions, dépendances et données de validation réservées. Il donne les contraintes invariantes : conservation d'une quantité, absence de capacité négative, impossibilité d'utiliser simultanément une ressource indivisible. Il spécifie les tolérances numériques « selon les unités et les indicateurs ».
- **Manifeste d'ER.** Pour chaque ER, il conserve version du code et des dépendances, empreintes des DV, paramètres, graines, configuration matérielle pertinente, temps d'exécution, coût et statut de sortie.
- **Nuance sur les graines.** « Une graine identique ne garantit pas une identité numérique sur tous les environnements parallèles ; le contrat indique ce qui doit être identique et ce qui doit rester dans une tolérance définie. »
- **Acceptation.** Elle vérifie les cas limites, la cohérence des unités, une comparaison avec une solution simple et la reproduction des indicateurs décisifs. Pour un modèle stochastique, elle inclut « une étude de convergence et des réplications indépendantes ». Un expert sectoriel examine la pertinence des mécanismes, « distinctement de la vérification du code ».
- **Paquet livré.** Rapport, contrat, ER, références et limites.
- **États proposés (verbatim).** « brouillon, vérifié techniquement, évalué, revu, transmissible, puis déprécié si nécessaire ».
- **Limite de statut.** « Ce statut scientifique ne remplace pas le cycle de qualification d'un connecteur ni l'autorisation de mise en production. »
- **Chiffres et identifiants.** Aucun chiffre ; identifiants ER, DV ; six états nommés.
- **Ce qui reste ouvert.** Aucune tolérance numérique n'est fixée d'avance ; aucune procédure de dépréciation n'est décrite.
- **Engagement créé.** Ne livrer qu'un simulateur avec contrat versionné et manifeste d'exécution ; séparer vérification du code et validation sectorielle.

## Ce qui reste ouvert

- Valeurs des tolérances par unité et par indicateur (p. 51).
- Procédure de dépréciation d'un simulateur (p. 51).
- Lien avec la qualification des connecteurs, mentionné mais non traité (p. 51).

## Engagements créés

- Écrire et versionner le contrat avant acceptation (p. 51).
- Conserver un manifeste complet par ER (p. 51).
- Tester cas limites, unités, solution simple et indicateurs décisifs (p. 51).
- Faire examiner les mécanismes par un expert sectoriel (p. 51).
- Ne pas confondre statut scientifique et autorisation de production (p. 51).
