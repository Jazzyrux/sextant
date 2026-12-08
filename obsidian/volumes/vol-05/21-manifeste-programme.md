---
volume: "05"
section: "21 — Un manifeste de programme à raccorder"
pages_source: "96"
statut: proposition
theme: "schéma YAML, gouvernance, cibles financières, mandat, fiches Opportunity et DecisionRecord"
---

# 21 — Un manifeste de programme à raccorder

> PDF p. 96 · document p. 19/20. Statut : proposition.

## Ce que dit la page

Le manifeste est « une proposition de schéma ATLAS ». Ce n'est pas « une configuration directement exécutable d'OpenClaw ou d'un autre produit ». Les identités, budgets et politiques doivent être reliés aux systèmes réels pendant l'intégration.

## Détail page par page

### p. 96 — Manifeste YAML et fiches

- **Idée directrice.** Le programme a un schéma de référence lisible, mais rien n'est encore raccordé.
- **Manifeste recopié tel quel.**
  ```yaml
  project_id: STN.ATLAS
  version: 0.1-proposal
  status: design
  governance:
    sponsor: Jules_Riva
    program_owner: ATL-PMO
    product_owner: ATL-COCKPIT
    commercial_owner: ATL-GTM
  interfaces:
    research: ATL-LAB
    models: ATL-ML
    venture_network: STN-VENTURES
    capital: STN-CAPITAL
  financial_targets:
    currency: USD
    platform_external_annual_revenue: 100000000
    venture_external_annual_revenue: 100000000
    eliminate_internal_sales: true
  execution:
    mandate_required: true
    budget_policy_ref: to_be_assigned
    identity_adapter_ref: to_be_verified
    unknown_external_outcome: reconcile_before_retry
  ```
- **Champs à raccorder.** `budget_policy_ref` vaut `to_be_assigned` ; `identity_adapter_ref` vaut `to_be_verified`. Ces deux valeurs disent explicitement que la politique budgétaire et l'adaptateur d'identité ne sont pas prêts.
- **Fiche Opportunity.** Identifiant, segment, problème, preuve, capacité actuelle, capacité manquante, valeur pour le client, coût d'essai, responsable, expiration, prochain événement.
- **Fiche DecisionRecord.** Option retenue, données utilisées, critères de révision.
- **But des fiches.** Empêcher que « les idées, hypothèses et décisions se confondent ». Une opportunité peut être prometteuse sans être validée. Une étude peut être terminée sans que son résultat justifie une publication ou un investissement.
- **Ce qui reste ouvert.** Les identités, budgets et politiques réels ne sont pas raccordés. Le manifeste n'est pas exécutable.
- **Engagement créé.** Raccorder la politique budgétaire et l'adaptateur d'identité avant toute exécution réelle.

## Ce qui reste ouvert

- Valeur réelle de `budget_policy_ref` (p. 96).
- Adaptateur d'identité et intégration réelle (p. 96).
- Aucune configuration exécutable n'est fournie (p. 96).

## Engagements créés

- Traiter le manifeste comme un schéma de conception, pas comme une configuration exécutable (p. 96).
- Raccorder la politique budgétaire et l'adaptateur d'identité avant exécution (p. 96).
- Remplir une fiche Opportunity avec ses onze champs (p. 96).
- Remplir un DecisionRecord avec l'option, les données et les critères de révision (p. 96).
- Ne pas confondre idée, hypothèse et décision (p. 96).
