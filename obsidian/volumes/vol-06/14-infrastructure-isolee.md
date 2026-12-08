---
volume: 06
section: 14
titre: "Exploiter une infrastructure fiable et isolée"
pages_source: "110"
pages_internes: "13 / 17"
statut: proposition
theme: "infrastructure, isolation, idempotence, quotas et prospection"
---

# §14 — Exploiter une infrastructure fiable et isolée

## Ce que dit la section

**Isolation.** Chaque cellule aurait un espace de travail, un stockage, des journaux et une identité de service. Les données de clients, contrats et moyens de paiement seraient accessibles **selon les rôles**. Les secrets seraient fournis par un gestionnaire dédié, « sans apparaître dans les prompts ou les modèles de cellules ».

**Fiabilité.** Le moteur de tâches conserverait l'état des missions, les confirmations et les identifiants externes. Les reprises après panne utiliseraient « des clés d'idempotence ou une vérification de l'état distant pour éviter une commande ou une facture en double ». Temporal documente la conservation de progression et les politiques de reprise **[8]**. « Les erreurs permanentes seraient distinguées des indisponibilités temporaires ; une relance infinie n'est pas une stratégie d'exploitation. »

**Quotas.** Ils couvriraient : workers simultanés, appels modèles, outils, stockage, publicité, commandes et **fonds engagés**. « Le contrôle d'une dépense devrait réserver le montant de façon cohérente même lorsque plusieurs agents agissent simultanément. » Limite explicite : « Les droits de création de descendants ne permettraient pas de créer un nouveau portefeuille financier indépendant. »

**Prospection.** Les activités commerciales utiliseraient les canaux autorisés, les consentements et les règles d'opposition applicables. « Une liste de contacts découverte ne vaudrait pas mandat d'envoi universel. » Les campagnes seraient conçues pour des destinataires pertinents, avec identité commerciale réelle, suivi des refus et limites de fréquence. « Le programme exclurait la multiplication d'identités destinée à contourner des limites ou à exploiter artificiellement des parrainages. »

## Détail page par page

### Page 110 of 114 — page 13 / 17

La page commence par la fin du §13 (voir [[13-allocation-capital]]), puis contient tout le §14 dans l'ordre : isolation par cellule, gestion des secrets, moteur de tâches et idempotence avec **[8]**, distinction erreur permanente / indisponibilité, liste des sept quotas, réservation cohérente des dépenses sous concurrence, interdiction du portefeuille financier séparé, règles de prospection, exclusion des identités multiples.

La page ouvre ensuite le §15 (apprentissage sans mélange) — voir [[15-apprentissage-sans-melange]].

## Ce qui est décidé (au titre de la conception)

- Une identité de service, un espace et des journaux par cellule.
- Les secrets ne passent jamais par les prompts ni par les modèles de cellules.
- Une reprise après panne ne doit pas doubler une commande ou une facture.
- Sept familles de quotas, dont les fonds engagés.
- Une liste de contacts n'est pas un mandat d'envoi.
- Pas de multiplication d'identités pour contourner une limite ou fabriquer un parrainage.

## Ce qui reste ouvert

- Aucune valeur de quota, aucun plafond, aucune taille de stockage.
- Aucune liste des « règles d'opposition applicables » par pays.
- Le gestionnaire de secrets n'est pas nommé ; le mécanisme de réservation concurrente n'est pas décrit.
- Le temps de reprise visé (objectif de continuité) n'est pas donné.
- Temporal est cité comme documentation, pas comme composant installé : **non vérifié**.
- Le lien avec les interfaces du volume 04 pour les traces n'est pas détaillé ici (voir §15).

## Engagement créé

- Toute dépense doit être réservée de façon cohérente même quand plusieurs agents agissent en même temps.
- Un incident d'accès isole le périmètre touché (voir la politique du §4, [[04-enveloppe-reproduction]]).
- Les droits de création de descendants ne créent jamais un portefeuille financier séparé.

## Voir aussi

- [[04-enveloppe-reproduction]] — la politique de suspension et d'isolation
- [[15-apprentissage-sans-melange]] — usage des traces et isolation des données
- [[18-backlog-trajectoire]] — le « modèle de cellule isolée » comme livrable prioritaire
- [[19-fiche-operationnelle]] — la partie continuité de la fiche VEN
