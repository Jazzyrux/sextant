---
volume: 02
section: 13
titre: "Fiches et manifeste opérationnels"
pages_source: [20, 21]
pages_pdf: "39, 40"
statut: proposition
theme: "Manifeste d'agent proposé, SourceCard, ConnectorCard, contrat commun, mission"
---

# 13 — Fiches et manifeste opérationnels

Pages 20 (à partir du titre « 13 Fiches et manifeste opérationnels ») et 21 (premier paragraphe).

## Page 20 (PDF 39) — manifeste d'agent et champs des fiches

**Idée.** La page donne un manifeste d'agent complet comme schéma proposé, puis les champs obligatoires d'une SourceCard, d'une ConnectorCard et le contrat commun des objets.

**Chiffres et noms.** Manifeste `kind: ATLASAgentProposal`, `version: "0.1"`, `agent_id: ATL-COUNTRY-AU-SCOUT`, `project_id: ATLAS`, `owner_team: ATL-COUNTRY-AU`, `human_owner_ref: role-country-lead`, `max_concurrent_tasks: 1`, `expiry_review_days: 30`. Références de politiques : `discovery-au-daily`, `public-read-catalog-write`, `no-production-secrets`, `approved-discovery-domains`, `discovery-au-monthly`. Contrat commun : sept objets cités, dont SC, CC, DV, LS et M.

**Définitions.** Avertissement : « Le manifeste suivant est un schéma ATLAS proposé. Il n'est pas une configuration OpenClaw ou Starnet prête à installer. Ses références de politiques doivent être résolues et appliquées par des services réels avant toute exécution. » Manifeste intégral :
```
kind: ATLASAgentProposal
version: "0.1"
agent_id: ATL-COUNTRY-AU-SCOUT
project_id: ATLAS
owner_team: ATL-COUNTRY-AU
human_owner_ref: role-country-lead
mandate: discover-sources-for-approved-gaps
memory_namespace: agents/ATL-COUNTRY-AU-SCOUT
session_namespace: sessions/ATL-COUNTRY-AU-SCOUT
inputs: [Mission, SourceCard, LayerSpec]
outputs: [SourceCard, ConnectorCard, DecisionRecord]
trigger_policy_ref: discovery-au-daily
tool_policy_ref: public-read-catalog-write
secret_policy_ref: no-production-secrets
network_policy_ref: approved-discovery-domains
budget_ref: discovery-au-monthly
max_concurrent_tasks: 1
promotion_authority: none
external_write_authority: none
review_owner: ATL-DISCOVERY-SCOUT
expiry_review_days: 30
```
- **SourceCard** : « identifiant, propriétaire, éditeur, URL, version observée, géographie, langue, schéma, fréquence, droits par usage, coût, limites connues et prochaine revue ».
- **ConnectorCard** : ajoute « distribution, transport, version de protocole, permissions, destinations, tests, statut et procédure de retrait ».
- **Règle de preuve** : « Chaque fiche référence les pièces justificatives ; une case cochée sans document ne vaut pas qualification. »
- **Contrat commun** : « SC, CC, DV, LS et M héritent du contrat commun : project_id, owner_agent_id, version, statut, evidence_refs, droits d'usage, périmètre pays et langue, created_at, coût et prochaine revue. Les temps event_time ou valid_time, puis known_at, s'ajoutent lorsqu'ils sont pertinents. » « Ce socle s'applique aussi aux objets échangés avec le laboratoire, ML et STN-VENTURES ; un format abrégé affiché dans le cockpit ne supprime aucun champ requis du registre. »

**Décidé.** Le manifeste proposé pour un agent pays est celui d'ATL-COUNTRY-AU-SCOUT, avec une seule tâche concurrente, aucune autorité de promotion, aucune écriture externe, revue d'expiration à 30 jours. Tout objet partagé hérite du contrat commun.

**Ouvert.** Non vérifié : la conformité de ce manifeste à un format OpenClaw ou Starnet, que le texte refuse explicitement de garantir. Les politiques référencées ne sont pas écrites. Les autres agents n'ont pas de manifeste dans le volume.

**Engagement.** Aucun agent ne s'exécute avant résolution de ses politiques. Une fiche sans pièce justificative n'est pas qualifiée.

## Page 21 (PDF 40) — mission, interfaces, décisions, sources

**Idée.** La page définit l'objet Mission, puis les interfaces avec les volumes 03 à 06, les premières décisions humaines et les conditions d'arrêt. Elle ouvre les sources primaires.

**Chiffres et noms.** Six volumes. Objets échangés : RB, ER (volume 03), MC (volume 04), plus les exigences commerciales du volume 05 ; cellules VEN-XX et STN-CAPITAL pour le volume 06. Quatre issues de clôture : « accepté, partiel, refusé ou annulé ». Sources [1] et [2].

**Définitions.**
- Mission : « Une mission précise objectif, entrées, sorties, critères d'acceptation, mandant, accès, budget, échéance et conditions d'arrêt. Sa clôture indique résultat accepté, partiel, refusé ou annulé. Les événements observés portent event_time ou valid_time, et known_at lorsque la connaissance tardive peut changer l'interprétation. Le système conserve ces distinctions à travers les transformations. »
- Interfaces : la page nomme les objets échangés avec les volumes suivants (RB, ER pour 03 ; MC pour 04 ; exigences commerciales pour 05 ; cellules VEN-XX pour 06). Le détail appartient à la section 14 : voir [[14-interfaces-decisions]].
- Règle inter-activités : « Les traces privées d'une activité ne deviennent pas automatiquement une ressource d'entraînement ou un avantage accordé à une autre. » L'allocation de capital relève « de STN-CAPITAL et du mandat de chaque cellule » ; les échanges internes « sont mesurés pour répartir les coûts, sans être comptés une seconde fois dans le revenu externe consolidé ».

**Décidé.** Cinq décisions humaines sont listées et quatre conditions d'arrêt sont posées ; le détail et les citations exactes figurent dans [[14-interfaces-decisions]], page 21. Point notable pour cette section : les décisions humaines « ne justifient pas d'attendre pour préparer contrats, jeux de recette et architecture ».

**Ouvert.** Les cinq décisions humaines ne sont pas prises dans le document. Aucun montant d'enveloppe n'est donné. Les résultats de l'audit ne sont pas connus.

**Engagement.** Préparer contrats, jeux de recette et architecture sans attendre les décisions humaines, mais ne rien promettre avant elles. Mesurer la progression par « davantage de projets réellement faisables, avec des engagements traçables et une exploitation soutenable ».

## Ce que la section laisse à faire

- Écrire les politiques référencées par le manifeste : trigger, tool, secret, network, budget (p20).
- Résoudre et appliquer les politiques par des services réels avant toute exécution (p20).
- Écrire les manifestes des autres agents sur le même modèle (p20).
- Préparer les jeux de recette et l'architecture sans attendre les décisions humaines (p21).
- Recueillir les cinq décisions humaines : périmètre Starnet, équipe, pays et mission, usages de données, enveloppe (p21).
