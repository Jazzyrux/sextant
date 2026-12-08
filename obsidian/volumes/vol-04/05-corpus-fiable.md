---
volume: 04
section: 5
section_titre: "Préparer un corpus fiable et temporellement correct"
pages_source: [66, 67]
pages_internes: "7-8"
statut: proposition
theme: "temps double, doublons, partitions, empoisonnement"
---

# 05 — Préparer un corpus fiable et temporellement correct

> Pages PDF 66 (fin) et 67 (début). Section annoncée page 7 au sommaire.

## PDF 66 (p. 7/18) — Normalisation, doublons, temps double

**Ce que dit la page**

- La chaîne commence par « la normalisation des unités, langues, fuseaux horaires et identifiants », avec conservation du contenu original lorsque les droits le permettent.
- Elle distingue « société, établissement, actif et personne ». Les rapprochements incertains « seraient réversibles et évalués » ; une erreur d'identité « ne devrait pas contaminer silencieusement toutes les relations ».
- Doublons : exacts par empreinte ; reprises partielles, traductions et copies syndiquées par similarité. Règle : « Dix articles reprenant le même communiqué ne constitueraient pas dix confirmations indépendantes ». Les groupes de doublons « resteraient ensemble lors des séparations entre entraînement et évaluation ».
- Deux temps obligatoires : « event_time ou valid_time, moment auquel le fait s'applique, et known_at, moment auquel ATLAS pouvait en disposer ». Exemple : une fermeture « survenue lundi mais apprise mercredi » ne peut pas servir à une prédiction émise mardi. Les corrections tardives sont gardées « comme de nouvelles versions ».
- Jointures historiques : Feast documente les jointures à un instant donné et le risque de retrouver une correction tardive quand on filtre seulement la date de l'événement [4]. « Quel que soit l'outil choisi, ATLAS testerait explicitement les deux dimensions, y compris après une réimportation d'archives ».
- Limite de M0 : ce filtrage documentaire « n'efface pas des connaissances futures éventuellement présentes dans les poids d'un LLM ». M0 démontre « un rejeu de l'état documentaire et des réponses ancrées dans ses preuves », sans revendiquer « une reproduction parfaite de l'ignorance du modèle à l'époque ».

**Chiffres, noms, définitions** : deux horodatages nommés (event_time/valid_time, known_at) ; quatre types d'entités ; référence [4] Feast.

**Décidé / proposé** : deux temps obligatoires ; corrections tardives conservées comme versions ; groupes de doublons non séparés entre train et test.

**Ouvert** : la date de disponibilité du modèle n'est pas établie (le texte dit qu'elle doit être justifiée) ; non vérifié à ce stade.

**Engagement créé** : une information non connue à la date d'émission ne peut pas servir la prévision.

## PDF 67 (p. 8/18) — Preuve prédictive, partitions, étiquettes, empoisonnement

**Ce que dit la page**

- Preuve prédictive stricte : elle demande « une validation prospective après gel des composants, ou un historique d'entraînement et une date de disponibilité du modèle justifiés ». Si cette date ne peut être établie, « le résultat historique serait présenté avec cette limite ».
- Partitions d'évaluation : elles « combineraient temps, espace, entités et pays ». Des zones voisines partageant le même bâtiment ou des images presque identiques ne sont pas réparties artificiellement entre entraînement et test. Des « fenêtres de séparation adaptées » réduisent la contamination temporelle. Les clients et organisations d'une évaluation de généralisation sont exclus des données d'adaptation correspondantes.
- Étiquettes : cinq natures distinguées — « observation confirmée, annotation humaine, résultat opérationnel, estimation et production synthétique ». Les scénarios contrefactuels d'ATL-LAB et les réponses d'un autre modèle vont « dans un espace séparé » ; « Ils ne deviendraient jamais des faits observés par simple réingestion ».
- Empoisonnement : couvre « les sources modifiées pour influencer le modèle, les faux retours utilisateurs et les instructions insérées dans des documents ». La taxonomie du NIST décrit « l'empoisonnement, l'évasion et les atteintes à la confidentialité » [12].
- Mesures proposées : « qualification des fournisseurs, contrôles d'anomalies, quarantaine, échantillonnage humain et séparation entre contenu externe et instructions d'exécution ».
- Section 6, premier benchmark : il compare « au moins une solution de recherche avec règles, un modèle existant à poids accessibles sous licence compatible et un service de modèle substituable lorsque son usage est autorisé ».
- Critère de choix : « le coût d'une tâche correcte et vérifiable », pas le seul classement général du modèle.

**Chiffres, noms, définitions** : quatre axes de partition ; cinq natures d'étiquette ; trois bras de benchmark ; références [4] et [12].

**Décidé / proposé** : partitions multi-axes ; étiquettes typées ; contrefactuels isolés ; cinq mesures anti-empoisonnement.

**Ouvert** : aucun jeu de données réel n'est nommé (non vérifié).

**Engagement créé** : une production synthétique ne devient pas un fait observé par réingestion.

**À retenir** : event_time et known_at obligatoires, doublons non indépendants, partitions par temps/espace/entité/pays, cinq mesures anti-empoisonnement.
