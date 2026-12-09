---
id: "REAL-F11"
title: "Des requêtes filtrées par compte ne suffisent pas à un service public multicomptes"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Des requêtes filtrées par compte ne suffisent pas à un service public multicomptes

## Interprétation à corriger

La présence de account dans les tables et d’un écran de connexion prouverait une authentification multi-utilisateur complète.

## Formulation étayée

Le store micro-agents filtre bien plusieurs requêtes par account. Le résolveur courant tire cependant le compte de l’instance de facturation, avec un contrôle local owner. Le middleware public se décrit explicitement comme une protection pour un opérateur unique ; il propose une session propriétaire. Ces briques constituent une base utile, mais ne démontrent pas une identité utilisateur et une isolation tenant complètes de bout en bout pour plusieurs clients publics.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Préserver les filtres account, puis éprouver la chaîne identité authentifiée → compte → ressource → action → audit. Définir la cible mono-opérateur ou SaaS avant d’ajouter une gestion d’utilisateurs ; tester explicitement deux comptes, les ressources devinées et les rôles de service.

## Moment de travail

W1 — frontières d’accès ; W3 — ouverture multicomptes conditionnelle. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V02-E01-T01-S02](../../volumes/02-conception/taches/V02-E01-T01-S02.md)
- [V02-E01-T03-S01](../../volumes/02-conception/taches/V02-E01-T03-S01.md)
- [V02-E03-T03-S03](../../volumes/02-conception/taches/V02-E03-T03-S03.md)
- [V01-E05-T01-S02](../../volumes/01-vision/taches/V01-E05-T01-S02.md)

## Preuves et sources

- [services/starnet/agents/micro.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/agents/micro.js#L294-L319) — Lectures et suppressions bornées par account.
- [services/starnet/providers/businesses.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/providers/businesses.js#L563-L579) — Résolution du compte et du propriétaire.
- [services/starnet/providers/businesses.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/providers/businesses.js#L586-L598) — Façade de lecture du carnet pour les micro-agents.
- [server/security/publicAccess.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L10-L21) — Le contrôle public se déclare mono-opérateur.
- [server/security/publicAccess.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/server/security/publicAccess.js#L370-L377) — Formulaire et mention d’une session propriétaire.
- [PDF p. 26](../../sources/pdf/p026.md), [PDF p. 32](../../sources/pdf/p032.md), [PDF p. 35](../../sources/pdf/p035.md) — L’isolation des comptes, permissions et environnements doit être vérifiée sur les frontières réelles.

[Registre des corrections](../registre-verite.md)
