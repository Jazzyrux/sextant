---
id: "NOTE-V03-03"
title: "Provenance, temporalité et prévention des fuites"
type: "note_operationnelle"
statut: "proposition"
date_creation: "2026-12-09"
volume: "V03"
pages_pdf: [47, 49, 54]
---

# Provenance, temporalité et prévention des fuites

## Deux temporalités
La date d'un événement et la date à laquelle l'information était accessible doivent rester distinctes. Une correction publiée après une décision passée ne peut alimenter une prévision prétendant avoir été émise avant cette publication. Les versions de données et leurs droits seraient figés pour chaque étude, avec event_time ou valid_time et known_at lorsque pertinents.

## Chaîne de preuve
La provenance relierait source, nettoyage, agrégation, analyse et représentation finale. Les empreintes et transformations permettent de reconstruire un parcours ; elles ne garantissent pas que la source est véridique. Le registre doit donc conserver contradictions, limites de collecte et données exclues avec leur motif.

## Partitions adaptées
Les observations d'une même entreprise, flotte, conversation, installation ou zone dépendante doivent être regroupées selon la question. Les fenêtres temporelles qui se recouvrent demandent un intervalle, une purge ou une autre séparation motivée. Normalisation, imputation et choix de variables doivent être ajustés uniquement sur la partie autorisée. Les cartes de partitions et contrôles d'identités communes constituent des livrables prévus.

Le choix du pays de test, de la zone tampon ou des exclusions sera arrêté avant lecture du résultat concerné. Un test consulté devient une information connue et ne conserve pas indéfiniment son indépendance. Pour les backtests, l'historique des instruments et les variations essayées devront également être conservés afin d'éviter une confirmation construite après sélection des seuls gagnants.

## Sources

[PDF p. 47](../../../sources/pdf/p047.md), [PDF p. 49](../../../sources/pdf/p049.md), [PDF p. 54](../../../sources/pdf/p054.md)

## Navigation

[Accueil de l’exécution](../../../README.md) · [V03](../README.md)
