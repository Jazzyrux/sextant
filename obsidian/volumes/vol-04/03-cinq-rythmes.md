---
volume: 04
section: 3
section_titre: "Distinguer les cinq rythmes de mise à jour"
pages_source: [65]
pages_internes: "6"
statut: proposition
theme: "rythmes de mise à jour et oubli catastrophique"
---

# 03 — Distinguer les cinq rythmes de mise à jour

> Page PDF 65 (page 6 du volume). Section annoncée page 6 au sommaire ; elle tient sur une page.

## PDF 65 (p. 6/18) — Les cinq opérations

**Ce que dit la page**

- Règle générale : « Le programme séparerait cinq opérations souvent confondues ».
- **Ingestion continue** : reçoit documents, observations et événements ; vérifie « schéma, source, droits, fraîcheur, doublons et anomalies » ; les arrivées suspectes « vont en quarantaine ». « Une arrivée ne vaut ni validation ni accès immédiat pour tous les utilisateurs ».
- **Rafraîchissement des index** : rend consultables les données qualifiées ; peut être fréquent pour des disponibilités et plus lent pour des archives ; invalide les éléments périmés et garde les versions « nécessaires au rejeu ». « Modifier un index ne modifie pas les poids du LLM ».
- **Apprentissage incrémental borné** : réservé aux modèles statistiques conçus pour cela ; exige « une variable cible connue, des limites de variation, une fenêtre de contrôle et une possibilité de gel ». Candidats possibles : correction de calibration ou modèle de demande simple, « après expérience ». Les changements de coefficients « seraient journalisés et évalués » avant toute extension à un nouveau cas.
- **Réentraînement par lots** : produit un candidat « à partir d'une version de données figée » ; peut adapter un extracteur, un classement de résultats ou un prévisionniste. LoRA est « une option pour un modèle de langage » : adaptation d'un sous-ensemble paramétrique avec poids de base gelés ; « son intérêt doit être mesuré sur le cas ATLAS » [2].
- **Préentraînement complémentaire ou depuis zéro** : « une décision de recherche et d'investissement ». Il n'est déclenché « ni par un volume brut de documents ni par une volonté de posséder un modèle » ; il demande « une preuve de lacune, un corpus autorisé, une cible mesurable et un budget complet ».
- Oubli catastrophique : les modèles neuronaux entraînés successivement « peuvent perdre des capacités antérieures » [9]. ATLAS conserve donc « des tests de rétention après toute adaptation ». Interdit posé : « Aucun flux de conversations ou de pages découvertes ne modifierait librement les poids du service productif ».

**Chiffres, noms, définitions**

- Cinq opérations nommées : ingestion continue, rafraîchissement des index, apprentissage incrémental borné, réentraînement par lots, préentraînement complémentaire ou depuis zéro.
- Six contrôles d'ingestion : schéma, source, droits, fraîcheur, doublons, anomalies.
- Quatre conditions de l'incrémental : variable cible connue, limites de variation, fenêtre de contrôle, possibilité de gel.
- Références [2] (PEFT/LoRA) et [9] (oubli catastrophique).

**Décidé / proposé** : séparer les cinq rythmes ; borner l'incrémental à des cas explicitement conçus ; garder des tests de rétention.

**Ouvert** : aucun cas ATLAS n'est encore autorisé à l'incrémental (le texte dit « après expérience ») ; aucune cadence chiffrée n'est donnée ici (non vérifié).

**Engagement créé** : aucun flux de conversations ou de pages découvertes ne modifie librement les poids du service productif.

**À retenir** : cinq rythmes séparés, incrémental borné et gelable, tests de rétention obligatoires après adaptation.
