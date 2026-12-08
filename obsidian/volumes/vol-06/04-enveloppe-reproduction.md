---
volume: 06
section: 4
titre: "Autoriser une reproduction autonome dans une enveloppe explicite"
pages_source: "103"
pages_internes: "6 / 17"
statut: proposition
theme: "mandat de portefeuille, budgets réservés et limites de copie"
---

# §4 — Autoriser une reproduction autonome dans une enveloppe explicite

## Ce que dit la section

Créer une cellule est « une opération prévue dans le système », pas une initiative improvisée. STN-VENTURES reçoit un **mandat de portefeuille** qui définit six choses : pays, familles d'activités, budget d'expérimentation, nombre de cellules simultanées, types d'engagement, conditions de suspension. Dans ce périmètre, il peut « lancer, adapter ou arrêter les essais sans demander une nouvelle confirmation à chaque étape ».

Trois règles de budget :

- une cellule fille hérite d'une **fraction** du budget disponible ;
- cette fraction est **réservée dans un registre commun avant sa création** ;
- le budget du parent n'est pas dupliqué, et le contrôle s'applique à **tous les descendants** pour qu'une succession de créations ne contourne pas les limites.

Trois règles de copie : le modèle copie procédures, code, schémas, tests et documentation approuvés ; il ne copie **pas** les secrets, sessions, moyens de paiement, données privées, ni les modèles entraînés sur des données non transférables. Les accès sont attribués par un gestionnaire de permissions selon le mandat. Les comptes commerciaux correspondent à « des activités et identités réelles, conformément aux conditions des services utilisés ».

La section donne enfin une politique de pilote complète, présentée comme « entièrement proposé et non activé ».

## Détail page par page

### Page 103 of 114 — page 6 / 17

Toute la page. Elle contient :

1. le mandat de portefeuille et ses six paramètres ;
2. les règles de fraction réservée et de contrôle des descendants ;
3. la liste de ce qui est copié et de ce qui ne l'est pas ;
4. le bloc de politique `STN-VENTURES-PILOT-01` ;
5. la réserve : « Ces valeurs illustrent la structure du mandat ; elles ne constituent pas un budget approuvé par Jules. » ;
6. le renvoi à Open Policy Agent **[9]** pour la séparation entre évaluation des règles et application, et pour les journaux de décisions ;
7. l'exigence de « contrôles effectifs côté paiement, infrastructure et outils ».

## Politique citée (p. 103, valeurs reproduites telles quelles)

```yaml
policy_id: STN-VENTURES-PILOT-01
status: proposed
scope:
  countries: [first_country_to_select]
  activities: [business_automation, specialist_commerce]
portfolio:
  active_pilots_max: 3
  concurrent_workers_max: 12
  experiment_budget_usd: 15000
cell:
  initial_budget_usd_max: 3000
  child_cells_max: 2
  external_commitments: mandate_required
replication:
  budget_reserved_before_spawn: true
  copy_secrets: false
  copy_private_customer_data: false
  require_validated_template: true
stop:
  on_budget_exhaustion: suspend_new_commitments
  on_access_incident: isolate_affected_scope
```

Lecture stricte de ces valeurs :

- **15 000 USD** = budget d'expérimentation du portefeuille (valeur d'exemple) ;
- **3 000 USD** = budget initial maximal d'une cellule (valeur d'exemple) ;
- **3** pilotes actifs au maximum, **12** workers simultanés au maximum, **2** cellules filles au maximum ;
- le pays reste une valeur de substitution : `first_country_to_select`.

Aucun de ces montants n'est approuvé. Le texte ne calcule pas 3 × 3 000 USD, et cette multiplication n'a pas été ajoutée ici.

## Ce qui est décidé (au titre de la conception)

- L'autonomie de création est **déléguée dans une enveloppe**, pas accordée sans limite.
- Un budget se réserve **avant** la création, dans un registre commun, et se contrôle sur toute la descendance.
- La reproduction copie le savoir-faire approuvé, jamais les secrets ni les données privées.
- Une politique de règles devrait être évaluée hors du LLM, avec journal des décisions.

## Ce qui reste ouvert

- Le pays pilote n'est pas choisi (`first_country_to_select`).
- Les valeurs 15 000 / 3 000 USD ne sont ni approuvées, ni ventilées, ni reliées au budget réel.
- Les « contrôles effectifs côté paiement, infrastructure et outils » sont exigés, pas décrits : **non vérifié**.
- Le mécanisme de réservation (qui écrit, quand, avec quel verrou) n'est pas spécifié ; le §14 en pose l'exigence de cohérence sous concurrence ([[14-infrastructure-isolee]]).
- Le lien entre `child_cells_max: 2` et la cible de 85 cellules n'est pas expliqué : la croissance du portefeuille suppose des créations successives, non décrites ici.
- Open Policy Agent est cité comme documentation, pas comme composant installé.

## Engagement créé

- Toute création de cellule doit être précédée d'une réservation de budget visible dans le registre commun.
- Aucun modèle de cellule contenant un secret ou une donnée client ne peut être cloné.
- Une suspension pour budget épuisé arrête les **nouveaux engagements**, pas les engagements déjà pris (voir [[06-criteres-activation-arret]]).

## Voir aussi

- [[03-equipe-permanente-cellule]] — ce que contient une cellule
- [[13-allocation-capital]] — qui attribue les enveloppes
- [[14-infrastructure-isolee]] — quotas, idempotence, isolation des secrets
- [[18-backlog-trajectoire]] — le premier livrable du backlog est ce mandat
