---
volume: 04
section: 4
section_titre: "Organiser les données et leurs droits"
pages_source: [65, 66]
pages_internes: "6-7"
statut: proposition
theme: "droits par usage, SourceCard, DatasetVersion, isolement client"
---

# 04 — Organiser les données et leurs droits

> Pages PDF 65 (fin) et 66 (début). Section annoncée page 6 au sommaire.

## PDF 65 (p. 6/18) — SourceCard et présomption interdite

**Ce que dit la page**

- Une **SourceCard**, identifiée **SC**, documente « le fournisseur, la méthode d'accès, les périodes, la couverture, les transformations permises et les droits ».
- Sept usages restent des champs distincts : « Consultation, cache, affichage, enrichissement, redistribution, entraînement et usage commercial ».
- Présomption interdite : « Une donnée visible sur Internet ou lisible par une API ne serait pas présumée exploitable pour l'ensemble de ces usages ».
- Le contrôle s'étend aux « modèles de base, adaptateurs, embeddings, annotations et données synthétiques ». « Une licence autorisant l'exploitation d'un jeu de données ne réglerait pas nécessairement les droits d'un autre composant ».
- Les conditions applicables sont conservées « avec leur date et leur version » ; un changement entraîne « une revue des versions dépendantes ». La phrase se poursuit page 7.

**Chiffres, noms, définitions** : sigle SC ; sept champs d'usage ; six éléments documentés par la SC.

**Décidé / proposé** : une fiche de source par fournisseur, avec droits séparés par usage.

**Ouvert** : aucun inventaire réel de sources n'est fourni (non vérifié).

**Engagement créé** : la visibilité d'une donnée ne vaut pas droit d'exploitation.

## PDF 66 (p. 7/18) — DV, isolement client, retrait, puis section 5

**Ce que dit la page (partie section 4)**

- Une **DatasetVersion**, **DV**, liste « les SC et transformations d'origine, les empreintes des objets, la politique de conservation et les restrictions héritées ». « Les données exclues seraient comptabilisées avec le motif ».
- Renvoi à *Datasheets for Datasets* [8] pour la documentation de la « motivation, composition, collecte et usages ».
- Données privées : elles « resteraient dans son périmètre » (celui du client). « Les index, caches, journaux, évaluations et adaptateurs seraient soumis aux mêmes règles d'isolement ».
- « Une anonymisation supposée ou le retrait d'un nom ne suffirait pas à autoriser un transfert vers un jeu partagé ». La revue de confidentialité examine « les possibilités de réidentification et les informations indirectes ».
- Responsabilité : les responsables humains compétents décident des obligations « relatives aux données personnelles, au RGPD lorsque pertinent, aux contrats et aux transferts entre pays ». Le programme fournit « inventaire, traçabilité et mécanismes techniques » ; « il ne remplacerait pas cette analyse ».
- Retrait d'une source : « le graphe de dépendances identifierait documents, index, jeux d'entraînement, modèles et sorties concernés ». Limite : « Effacer un document d'un index ne prouverait pas son effacement d'un modèle entraîné ».

**Chiffres, noms, définitions** : sigle DV ; référence [8] ; cinq natures de données soumises à l'isolement.

**Décidé / proposé** : comptabiliser les exclusions avec motif ; revue de réidentification avant tout transfert.

**Ouvert** : la politique de conservation réelle n'est pas fixée (non vérifié) ; le régime juridique applicable par pays n'est pas tranché.

**Engagement créé** : les données d'un client restent dans son périmètre, y compris index, caches, journaux, évaluations et adaptateurs.

**À retenir** : droits par usage dans la SC, restrictions héritées dans la DV, isolement client étendu à tous les artefacts.
