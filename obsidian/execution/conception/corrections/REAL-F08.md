---
id: "REAL-F08"
title: "Une matérialisation atomique n’est pas un historique métier"
type: "correction"
statut: "constat_ou_interpretation_documente"
date_creation: "2026-12-09"
domaine: "fondations"
---

# Une matérialisation atomique n’est pas un historique métier

## Interprétation à corriger

Les snapshots et les dates d’ingestion suffiraient à rejouer ce qui était connu à toute date.

## Formulation étayée

L’ingestion atlasSql reconstruit les tables de points et de couches dans une transaction : elle efface le contenu courant puis le remplace, avec rollback en cas d’échec. Le schéma conserve fetched_at et ingested_at pour la couche, mais ce chemin ne conserve pas à lui seul les versions précédentes ni les intervalles de validité des faits. Des archives externes éventuelles n’ont pas été vérifiées.

## Niveau et périmètre de preuve

observé

## Conséquence sur la construction

Conserver une entrée immuable autorisée et un manifeste de version avant matérialisation. Définir les dates métier et de connaissance, le traitement des corrections et la rétention. Tester un rejeu documentaire avec événement tardif ; ne pas en déduire une validation prédictive indépendante.

## Moment de travail

W1 — provenance et versions ; W2 — rejeu. Le code de vague d’origine décrit un jalon local à cette analyse ; le plan transversal fait foi pour le séquencement proposé.

## Tâches concernées

- [V01-E02-T03-S01](../../volumes/01-vision/taches/V01-E02-T03-S01.md)
- [V01-E05-T03-S03](../../volumes/01-vision/taches/V01-E05-T03-S03.md)
- [V02-E04-T01-S03](../../volumes/02-conception/taches/V02-E04-T01-S03.md)

## Preuves et sources

- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L51-L89) — Schéma du stockage matérialisé et dates de la couche.
- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L117-L134) — Suppression du contenu courant à l’intérieur de la transaction.
- [services/pipeline/atlasSql.mjs](https://github.com/Jazzyrux/sextant/blob/495410860efe49a7823328215f5bdf905ec36b82/services/pipeline/atlasSql.mjs#L192-L207) — Mise à jour du manifeste puis commit ou rollback.
- [PDF p. 7](../../sources/pdf/p007.md), [PDF p. 11](../../sources/pdf/p011.md) — Séparation temps de validité, date de connaissance et historique des interventions.
- [PDF p. 33](../../sources/pdf/p033.md) — DatasetVersion, événements tardifs et retrait des dérivés.

[Registre des corrections](../registre-verite.md)
