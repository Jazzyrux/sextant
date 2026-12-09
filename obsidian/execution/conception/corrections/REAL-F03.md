---
id: "REAL-F03"
title: "Une inscription au roster ne prouve pas une capacité accomplie"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Une inscription au roster ne prouve pas une capacité accomplie

## Interprétation à corriger

Le nombre d’agents et de modèles affiché serait une mesure du travail autonome réussi et des ressources mobilisables.

## Formulation étayée

Le cockpit compte les entrées du roster et les regroupe par fournisseur et modèle. Il précise lui-même qu’un agent inscrit n’est pas un agent ayant réussi un run. Ces métriques décrivent des déclarations ; elles ne prouvent ni disponibilité actuelle, ni mandat, ni succès d’exécution, ni capacité commerciale d’un opérateur externe.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Relier une capacité affichée à un type de tâche, une portée, un mandat daté, un dernier résultat vérifié et un état de disponibilité. Garder les compteurs de roster séparés des runs réussis, des agents réellement actifs et des engagements externes.

## Moment de travail

W1 — preuves et contrats de capacités. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V01-E02-T01-S02](../../volumes/01-vision/taches/V01-E02-T01-S02.md)
- [V01-E02-T02-S01](../../volumes/01-vision/taches/V01-E02-T02-S01.md)
- [V02-E01-T02-S02](../../volumes/02-conception/taches/V02-E01-T02-S02.md)

## Preuves et sources

- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L113-L139) — Lecture du roster et comptage de ses fournisseurs et modèles.
- [services/starnet/core/atlasCockpit.js](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/starnet/core/atlasCockpit.js#L233-L249) — Avertissement explicite sur capacité déclarée et succès de run.
- [PDF p. 10](../../sources/pdf/p010.md), [PDF p. 11](../../sources/pdf/p011.md) — Le noyau distingue acteur, ressource, capacité, permission, engagement et preuve.
- [PDF p. 24](../../sources/pdf/p024.md), [PDF p. 25](../../sources/pdf/p025.md), [PDF p. 26](../../sources/pdf/p026.md) — Rôles, mandats, métriques et contrôle des actions restent à contractualiser.

[Registre des corrections](../registre-verite.md)
