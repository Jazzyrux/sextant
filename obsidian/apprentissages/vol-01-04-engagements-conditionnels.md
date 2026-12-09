---
type: note_de_profondeur
note_source: "[[volumes/vol-01/04-les-engagements-conditionnels]]"
volume: 01
section: 4
pages_source: "4-5"
statut: proposition
dossier: "docs/ATLAS-STARNET-DOSSIER.txt"
procedure: "docs/COFFRE-PROFONDEUR.md"
date_redaction: "2026-12-09"
---

# Profondeur — V01 §4, « Les engagements conditionnels » (p. 4-5)

Cette note approfondit [[volumes/vol-01/04-les-engagements-conditionnels|V01 §4]] sans la
remplacer. Les citations sont copiées du dossier `docs/ATLAS-STARNET-DOSSIER.txt`, page par
page ; ce qui n'y figure pas est déclaré absent, pas déduit.

## 1. Idée

La section place la valeur d'ATLAS dans les projets bloqués parce que chaque acteur attend
l'engagement des autres. Le produit proposé n'est donc pas un moteur de réservation, mais un
moteur d'engagements conditionnels : chaque partie déclare ce qu'elle ferait sous conditions et
avant une date, le système cherche un ensemble compatible, puis coordonne les confirmations.
La page 5 retire aussitôt la promesse trop forte : la coordination n'est pas atomique, les
systèmes externes ne savent pas toujours annuler, et le système n'a aucune autorité sur une
ressource du seul fait qu'il la connaît. La section tient donc ensemble deux choses : une
primitive produit (l'engagement conditionnel daté) et une limite d'autorité (le mandat).

## 2. Chiffres

Aucun montant, aucun prix, aucun taux, aucune durée, aucune date n'est donné p. 4-5 pour cette
section. Le seul nombre écrit est celui de deux marinas, dans l'exemple de l'installateur
(p. 4) : c'est une hypothèse d'illustration, pas une mesure. Les cinq états de l'engagement
sont une liste ordonnée, pas une échelle chiffrée. Le schéma de la page 5 porte des libellés,
pas des valeurs : ni coût de compensation, ni délai de confirmation, ni nombre de participants
n'y figurent. Ces absences sont réelles : elles ne sont pas des oublis de lecture.

## 3. Définitions

- **Engagement conditionnel** : déclaration d'un participant de participer si des conditions
  sont réunies avant une date (p. 4). C'est la primitive que la page propose.
- **Ensemble compatible** : la combinaison d'engagements que le moteur recherche et présente
  avec ses dépendances (p. 4).
- **Cinq états** : intérêt déclaré, devis, option temporaire, confirmation, exécution (p. 4).
  La page exige qu'ils restent distincts. Voir [[GLOSSAIRE]], entrée « Mandat », pour l'objet
  qui autorise la confirmation.
- **Compensation** : une annulation avec frais (p. 5) ; elle remplace l'atomicité absente et ne
  supprime pas le coût de l'échec.
- **Autorité** : ce que le système n'a pas du seul fait de connaître une ressource (p. 5).

## 4. Décisions

Aucune décision n'est tranchée dans cette section, et aucune n'est attribuée à Jules Riva. La
page 4-5 formule des exigences de conception, toutes au conditionnel :

1. distinguer cinq états d'engagement, chacun avec échéance et conséquences (p. 4) ;
2. chercher un ensemble compatible avant de coordonner les confirmations (p. 4) ;
3. prévoir l'ordre des engagements, les reconfirmations et les compensations (p. 5) ;
4. montrer qui porte chaque engagement (p. 5) ;
5. refuser d'engager une ressource sans mandat (p. 5).

Le mot « décision » n'apparaît pas dans la section ; ces points sont des règles proposées, pas
des arbitrages rendus.

## 5. Points ouverts

- **Priorité entre ensembles concurrents** : que faire si deux ensembles compatibles
  revendiquent la même ressource ? La page 4 ne donne que la règle de retrait des capacités
  libres, pas d'ordre de priorité. Non traité.
- **Coût et délai d'une compensation** : la page 5 nomme la compensation, sans chiffre ni
  procédure de calcul.
- **Signature et mandat** : la page 5 renvoie à « Confirmer selon les mandats » sans définir le
  mandat, sa durée ni son auteur. Le sujet est traité ailleurs ([[volumes/vol-06/04-enveloppe-reproduction|V06 §4, p. 103]]),
  pas ici.
- **Découverte des mécanismes partenaires** : la page 4 dit que la coordination suit les
  mécanismes réellement proposés par les partenaires, sans dire comment ils sont inventoriés ni
  ce qui se passe quand un partenaire n'en propose aucun.
- **Résolution d'un échec partiel** : le schéma de la page 5 prévoit « Réviser le plan ou
  arrêter », sans critère pour choisir entre les deux.

## 6. Engagements

La section crée trois tests vérifiables :

1. Toute vue d'engagement montre l'état parmi les cinq, l'échéance et le porteur (p. 4-5). Une
   réservation affichée comme une confirmation échoue à ce test.
2. Toute opération engageante est couverte par un mandat écrit ; un simple import de
   disponibilité ne suffit pas (p. 5).
3. Tout plan non atomique nomme la compensation prévue et son coût, ou déclare qu'il n'y en a
   pas (p. 5).

## 7. Page par page

- **Page 4** — fin de la section 3 en haut de page (diagnostic d'échec du compilateur et tableau
  du programme), puis la section 4 entière : le constat des attentes croisées, l'exemple marina /
  exploitants / installateur, la forme déclarative, les cinq états et la règle de retrait des
  capacités libres. Marqueur de pagination du dossier : « 4 / 19 ».
- **Page 5** — schéma d'accord à quatre positions, non-atomicité, compensations, résultat visé
  et limite d'autorité ; la section 5 commence ensuite sur la même page. Marqueur : « 5 / 19 ».

## 8. Citations exactes

- « Une grande partie de la valeur se trouverait dans les projets où chacun attend les autres. » (p. 4)
- « Une marina envisagerait une borne électrique si des exploitants s'engageaient à l'utiliser. » (p. 4)
- « Je participe si ces conditions sont réunies avant cette date. » (p. 4)
- « Le moteur rechercherait un ensemble compatible, présenterait les dépendances, puis coordonnerait les confirmations suivant les mécanismes réellement proposés par les partenaires. » (p. 4)
- « Il faudrait distinguer l'intérêt déclaré, le devis, l'option temporaire, la confirmation et l'exécution. » (p. 4)
- « Une ressource réservée serait retirée des capacités libres dans les calendriers qu'ATLAS contrôle ou synchronise effectivement. » (p. 4)
- « La coordination ne serait pas une transaction atomique universelle. » (p. 5)
- « Une compensation peut être une annulation avec frais ; elle n'efface pas nécessairement le coût de l'échec. » (p. 5)
- « Le résultat visé serait de rendre un accord possible entre plusieurs acteurs tout en montrant qui porte chaque engagement. » (p. 5)
- « Le système n'aurait pas autorité pour engager une ressource simplement parce qu'il connaît son existence. » (p. 5)

## 9. Ce que la page affirme sans le prouver

- **La valeur se trouverait dans les attentes croisées.** Aucune mesure, aucun cas chiffré,
  aucune comparaison avec une transaction classique (p. 4). C'est une thèse de marché, pas un
  résultat.
- **L'exemple marina / exploitants / installateur n'est pas étiqueté fictif.** Le dossier
  étiquette explicitement d'autres exemples (p. 3, p. 5), pas celui-ci. Rien n'indique qu'il
  décrit un accord réel, ni que les conditions seraient acceptées.
- **Les partenaires accepteraient des engagements conditionnels datés.** Aucune preuve, aucun
  entretien cité p. 4.
- **Le retrait des capacités libres serait exact.** La page le limite elle-même aux calendriers
  contrôlés ou synchronisés *effectivement* (p. 4) ; hors de ces calendriers, la règle ne
  s'applique pas et la page ne dit pas comment le produit l'affiche.
- **La compensation suffirait à couvrir l'échec.** La page reconnaît qu'elle n'efface pas le
  coût (p. 5), sans modèle de coût ni règle de répartition entre parties.
- **L'interdiction d'engager sans mandat serait applicable.** Aucun mécanisme de contrôle,
  aucun journal, aucune sanction n'est décrit p. 5.

## 10. Tensions

- **Interne au volume, sur la réservation.** La page 4 promet qu'une ressource réservée sort des
  capacités libres, mais la page 5 constate que « Certains systèmes externes ne permettent ni
  option ni annulation automatique. » (p. 5). Les deux pages décrivent le même mécanisme : l'une
  suppose un calendrier maîtrisé, l'autre un partenaire qui ne sait pas tenir une option. La
  règle de la page 4 n'est donc valable que pour les calendriers qu'ATLAS contrôle ou
  synchronise, ce qu'elle écrit sans dire comment le produit signale l'autre cas.
- **Avec [[volumes/vol-06/04-enveloppe-reproduction|V06 §4, p. 103]] sur l'autorité.** V01 p. 5
  interdit d'engager une ressource sans mandat ; V06 p. 103 décrit un mandat de portefeuille qui
  autorise d'avance : « Dans ce périmètre, il pourrait lancer, adapter ou arrêter les essais sans demander une nouvelle confirmation à chaque étape. » (V06 p. 103). Les deux pages parlent
  de mandat, mais l'un est une autorisation par engagement, l'autre une enveloppe qui couvre une
  série d'engagements. Rien ne dit, dans V01, à quelle maille le mandat de V06 satisferait la
  règle de la page 5.
- **Avec [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]] sur la dépendance d'exécution.**
  V01 p. 4 fait dépendre la coordination des mécanismes réellement proposés par les partenaires ;
  V02 p. 3 écrit qu'« Aucune spécification technique existante de Starnet n'a été retrouvée ; les identifiants et interfaces ci-dessous constituent donc des conventions proposées. » (V02 p. 3).
  L'engagement conditionnel suppose donc un inventaire de mécanismes partenaires que le volume
  suivant déclare non fait.

## 11. Conséquences produit et exploitation

- **Données** : cinq états horodatés par engagement, chacun avec échéance, conséquences et
  porteur. Un champ « statut » unique ne suffit pas : le produit doit interdire de passer d'un
  intérêt déclaré à une exécution sans les états intermédiaires.
- **Écran** : graphe des dépendances et liste des engagements, avec pour chaque ligne qui porte
  l'engagement et ce qui expire quand. Une vue qui montre un accord comme signé alors que l'état
  est « option temporaire » contredit la page 4.
- **Exploitation** : une tâche récurrente reconfirme les disponibilités avant tout engagement
  (p. 4) ; sans elle, le produit engage sur une donnée périmée.
- **Exploitation** : registre des compensations, avec coût estimé et partie qui le supporte
  (p. 5). Un incident sans compensation écrite devient un litige.
- **Support** : quand un partenaire ne sait ni option ni annulation, le dossier de mission doit
  l'afficher comme une limite connue avant l'engagement, pas après l'échec.
- **Commercial** : ne pas vendre une réservation atomique. Le contrat doit dire que l'accord est
  un ensemble de confirmations, avec compensation éventuelle.

## 12. Questions à trancher par Jules Riva

1. Quel ordre de priorité applique-t-on quand deux ensembles compatibles demandent la même
   ressource (p. 4) ?
2. Le mandat qui autorise une confirmation est-il donné par engagement ou par enveloppe de
   portefeuille, et à quelle maille (p. 5 ; [[volumes/vol-06/04-enveloppe-reproduction|V06 §4, p. 103]]) ?
3. Qui paie la compensation quand un partenaire ne peut pas annuler, et le coût est-il plafonné
   avant l'engagement (p. 5) ?
4. Accepte-t-on de vendre un accord non atomique, ou le produit doit-il refuser les partenaires
   sans option ni annulation (p. 5) ?
5. Qui inventorie les mécanismes réels des partenaires, et à quelle date cet inventaire est-il
   une condition de lancement (p. 4) ?

## Renvois

- Note de volume : [[volumes/vol-01/04-les-engagements-conditionnels|V01 §4]].
- Mémoire des engagements exécutés : [[volumes/vol-01/07-conserver-une-memoire|V01 §7]].
- Enveloppe et mandat de reproduction : [[volumes/vol-06/04-enveloppe-reproduction|V06 §4, p. 103]].
- Conventions techniques proposées : [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]].
- Procédure et interdictions : `docs/COFFRE-PROFONDEUR.md`.
- Termes : [[GLOSSAIRE]].
- Contrôle de cette note : `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/vol-01-04-engagements-conditionnels.md`.
