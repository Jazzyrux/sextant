---
type: note_de_profondeur
note_source: "[[volumes/vol-01/13-les-fondations-techniques]]"
volume: 01
section: 13
pages_source: "11-12"
statut: proposition
dossier: "docs/ATLAS-STARNET-DOSSIER.txt"
procedure: "docs/COFFRE-PROFONDEUR.md"
date_redaction: "2026-12-09"
---

# Profondeur — V01 §13, « Les fondations techniques existantes » (p. 11-12)

Cette note approfondit [[volumes/vol-01/13-les-fondations-techniques|V01 §13]] sans la
réécrire. Les citations viennent de `docs/ATLAS-STARNET-DOSSIER.txt`, pages 11 et 12 du
volume. La section ne décrit pas un système construit : elle nomme trois protocoles existants,
propose une première architecture et fixe quatre règles de robustesse.

## 1. Idée

La section relie la vision à des briques qui existent déjà — A2A pour les agents, UCP pour les
capacités commerciales, AP2 pour les paiements sous mandat — et en tire une architecture en
cinq blocs : interprétation par un modèle de langage, vérification par des règles structurées,
moteur durable de missions, systèmes des partenaires, résultats et provenance. Le point de la
page n'est pas la liste des outils : c'est la séparation des responsabilités et quatre règles
de sécurité — le contenu externe n'est jamais une permission, les secrets sont séparés par
client et par rôle, les opérations engageantes sont idempotentes, une action interrompue est
rapprochée avant relance.

## 2. Chiffres

Aucun chiffre de coût, de charge ou de latence n'est donné p. 11-12. Les nombres présents sont
des comptes de blocs et de rôles :

- **cinq blocs** d'architecture, plus une sortie « Résultats et provenance » (p. 12) ;
- **quatre responsabilités** réparties entre modèle, règles, moteur et partenaires (p. 12) ;
- **trois protocoles** nommés — A2A, UCP, AP2 — sans numéro de version (p. 11) ;
- **quatre règles** de robustesse : entrée non exécutable, secrets séparés, idempotence,
  rapprochement après interruption (p. 12).

Aucune version de protocole, aucune taille de base, aucun débit, aucun coût d'hébergement. Le
volume ne chiffre pas l'infrastructure, et la page ne le promet pas.

## 3. Définitions

- **A2A** : protocole qui décrit la découverte des agents, leurs capacités et le cycle de vie
  des tâches (p. 11).
- **UCP** : protocole de profils d'entreprise qui publient des capacités commerciales et
  plusieurs modes d'interaction (p. 11).
- **AP2** : protocole d'autorisation de paiement sous contraintes, avec un mode autonome sous
  mandat préalable (p. 11).
- **Moteur durable de missions** : composant qui gère les échéances, les reprises et les
  actions autorisées (p. 12).
- **Idempotence** : propriété qui évite qu'une même demande soit exécutée plusieurs fois, au
  moyen d'identifiants de requête stables (p. 12).
- **Rapprochement** : vérification de l'état externe avant relance, quand le résultat d'une
  action est inconnu (p. 12).

Ces termes ne figurent pas encore dans le glossaire [[GLOSSAIRE]] ; seuls Agent permanent et
Mandat y sont, avec leurs pages du volume 02 et du volume 05.

## 4. Décisions

Aucune décision n'est ratifiée : le document est une proposition (p. 1), et la page parle à la
première personne — « je proposerais ». Quatre choix sont néanmoins écrits comme des règles :

1. Le contenu d'une page externe ou d'un email fournisseur est une donnée à examiner, jamais
   une permission (p. 12).
2. Les secrets et accès sont séparés par client et par rôle (p. 12).
3. Les opérations engageantes utilisent des identifiants stables et l'idempotence, lorsque les
   partenaires le permettent (p. 12).
4. Un graphe spécialisé, un moteur analytique ou du streaming ne s'ajoutent qu'en réponse à un
   besoin mesuré (p. 12).

PostgreSQL avec PostGIS reste un **candidat**, pas un choix : la page 11 le dit et renvoie la
décision au prototype.

## 5. Points ouverts

- **Choix de base non tranché** : PostgreSQL/PostGIS est candidat, dépendant du prototype et de
  l'exploitation (p. 11).
- **Versions absentes** : A2A, UCP et AP2 sont nommés sans version, donc sans garantie de
  compatibilité (p. 11).
- **Connecteurs non énumérés** : « quelques connecteurs » n'est pas une liste (p. 11).
- **Idempotence non garantie** : elle vaut « lorsque les partenaires le permettent » ; la page
  ne dit pas comment traiter un partenaire qui ne le permet pas (p. 12).
- **Aucune exploitation** : ni hébergement, ni supervision, ni sauvegarde, ni coût
  d'infrastructure p. 11-12.
- **Aucune règle de changement de modèle** : la page dit que l'état hors contexte permet de
  changer de modèle, sans procédure d'essai ni de retour arrière (p. 12).

## 6. Engagements

- Un email fournisseur ou une page web ne peut pas modifier les permissions d'un agent. Test :
  injecter une instruction dans un document externe et vérifier qu'aucun droit ne change
  (p. 12).
- Une action interrompue n'est ni supposée réussie ni supposée échouée : elle est suspendue
  pour rapprochement. Test : couper le moteur entre l'envoi et la réponse, puis vérifier que
  l'état externe est relu avant toute relance (p. 12).
- Une même demande engageante ne s'exécute pas deux fois. Test : rejouer la requête avec le
  même identifiant et compter les effets chez le partenaire (p. 12).
- Aucune brique supplémentaire ne s'ajoute sans besoin mesuré. Test : chaque ajout
  d'infrastructure porte la mesure qui le justifie (p. 12).

## 7. Page par page

- **Page 11** — la page commence par la fin de la section 12 : suite du tableau des objets,
  quatre interdits d'assimilation, métadonnées et statuts, Overture GERS. La section 13
  commence ensuite : A2A, UCP, AP2, la limite des protocoles, puis la première architecture et
  le candidat PostgreSQL/PostGIS. Le marqueur de pagination du dossier est « 11 / 19 ».
- **Page 12** — la page ne contient que la section 13 : schéma des cinq blocs, répartition des
  responsabilités, entrée externe non exécutable, secrets par client et par rôle, idempotence,
  rapprochement après interruption, état des tâches longues hors du contexte du modèle, et
  règle du besoin mesuré. Le marqueur est « 12 / 19 ».

## 8. Citations exactes

- « A2A décrit la découverte des agents, leurs capacités et le cycle de vie des tâches. » (p. 11)
- « UCP prévoit des profils d'entreprise publiant des capacités commerciales et plusieurs modes d'interaction. » (p. 11)
- « Ces protocoles facilitent l'interopérabilité ; ils ne certifient pas la qualité d'un fournisseur. » (p. 11)
- « AP2 décrit des autorisations de paiement sous contraintes, dont un mode autonome avec mandat préalable. » (p. 11)
- « La documentation de checkout UCP exige une finalisation manuelle dans une interface de confiance, sauf prise en charge de l'extension AP2 Mandates. » (p. 11)
- « L'achat autonome dépend donc du support et des autorisations effectivement disponibles. » (p. 11)
- « Dans une première architecture, je proposerais une base principale pour les données et relations, un stockage de documents, un moteur durable de missions, quelques connecteurs et un moteur de contraintes. » (p. 11)
- « PostgreSQL avec PostGIS serait un candidat pour la partie géographique ; le choix final dépendrait du prototype et des besoins d'exploitation. » (p. 11)
- « Le modèle de langage interprète, propose et explique. » (p. 12)
- « Une page externe ou un email fournisseur serait traité comme une donnée à examiner. » (p. 12)
- « Son contenu ne pourrait pas modifier les permissions d'un agent. » (p. 12)
- « Les secrets et accès seraient séparés par client et par rôle. » (p. 12)
- « Les opérations engageantes utiliseraient, lorsque les partenaires le permettent, des identifiants de requête stables et des mécanismes d'idempotence pour éviter qu'une même demande soit exécutée plusieurs fois. » (p. 12)
- « Après une interruption, le moteur vérifierait l'état externe avant toute relance. » (p. 12)
- « Si le résultat demeure inconnu, il suspendrait l'action pour rapprochement, sans supposer ni l'échec ni la réussite. » (p. 12)
- « Les tâches longues conserveraient leur état hors du contexte du modèle. » (p. 12)
- « Cette séparation permet de changer de modèle ou de reprendre une mission sans perdre les engagements déjà enregistrés. » (p. 12)
- « Un graphe spécialisé, un moteur analytique séparé ou une infrastructure de streaming ne seraient ajoutés qu'en réponse à un besoin mesuré. » (p. 12)

## 9. Ce que la page affirme sans le prouver

- **Les protocoles suffiraient à l'interopérabilité.** La page nomme A2A, UCP et AP2 sans
  montrer une seule interaction réelle entre deux partenaires. Une existence documentée n'est
  pas une intégration testée.
- **L'architecture en cinq blocs serait implémentable en l'état.** Aucun prototype, aucune
  mesure sur un prototype, aucune version de composant. Le document ne constate aucun déploiement
  (p. 1).
- **PostgreSQL/PostGIS conviendrait.** La page le propose comme candidat et renvoie la preuve
  au prototype : c'est une hypothèse, pas un résultat.
- **L'état hors du contexte du modèle suffirait à changer de modèle.** Rien ne prouve qu'une
  mission reprenne sans perte après un changement de modèle ; la page l'affirme comme une
  conséquence de la séparation.
- **L'idempotence protégerait les engagements.** Elle dépend d'un identifiant accepté par le
  partenaire ; la page reconnaît la condition mais ne mesure pas combien de partenaires la
  remplissent.

## 10. Tensions

- **Avec [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]] sur le socle d'exécution.**
  Le volume 01 propose une base principale, un moteur durable et des connecteurs (p. 11). Le
  volume 02 écrit : « Aucune spécification technique existante de Starnet n'a été retrouvée ; les identifiants et interfaces ci-dessous constituent donc des conventions proposées. » (V02 p. 3).
  Il retient aussi OpenClaw comme simple candidat d'orchestration, sous réserve d'un audit de
  l'installation réelle. Deux socles sont donc proposés — un moteur de missions propre au
  volume 01, un orchestrateur candidat au volume 02 — sans que l'un soit choisi ni que l'autre
  soit audité.
- **Avec [[volumes/vol-05/04-agents-permanents-mandats|V05 §4, p. 83]] sur la source de
  l'autorité.** La page 12 sépare technique et permission : « Une permission technique ne vaut pas accord commercial. » (p. 11)
  Le volume 05 place l'autorité dans un mandat écrit : « Un mandat définit les ressources accessibles, le périmètre d'action, les plafonds, la durée, les conditions d'arrêt et les actes qui demandent une décision distincte. » (V05 p. 83).
  Le volume 01 ne dit pas où ce mandat est stocké ni comment le moteur de missions le lit : la
  séparation est posée, le lien entre mandat et permission technique ne l'est pas.
- **Interne au volume 01, sur la reprise après incident.** La page 12 veut que le moteur
  vérifie l'état externe avant toute relance. La section 4 prévoit déjà l'ordre des engagements
  et les compensations : « ATLAS devrait prévoir l'ordre des engagements, les confirmations à revérifier et les compensations disponibles. » (p. 5).
  Or l'idempotence n'est acquise que « lorsque les partenaires le permettent » (p. 12) : pour un
  partenaire qui ne la permet pas, la reprise repose entièrement sur une revérification
  manuelle, et la compensation peut avoir un coût que la page 5 dit non effaçable.

## 11. Conséquences produit et exploitation

- **Produit** : chaque action engageante affiche son état — proposée, confirmée, exécutée,
  inconnue, rapprochée. Un écran qui montre « envoyé » sans preuve de partenaire contredit la
  page 12.
- **Produit** : un document externe joint à une mission est affiché comme donnée, avec sa
  provenance, et ne peut pas créer de bouton d'action. Toute tentative d'instruction dans un
  fichier est visible, pas exécutée.
- **Exploitation** : chaque client a ses secrets et ses rôles séparés. Une fuite entre clients
  est un incident de premier niveau, pas une anomalie de configuration.
- **Exploitation** : un redémarrage du moteur laisse des actions en état « inconnu » visibles
  dans une file de rapprochement. Sans cette file, un doublon de paiement est possible.
- **Exploitation** : les tâches longues survivent au redémarrage et au changement de modèle ;
  une reprise ne rejoue pas les engagements déjà enregistrés.
- **Coût** : aucune estimation d'infrastructure n'existe dans le volume ; un budget
  d'exploitation ne peut donc pas être présenté comme calculé à partir de cette page.

## 12. Questions à trancher par Jules Riva

1. Le socle d'exécution est-il le moteur de missions décrit p. 11-12, ou l'orchestrateur
   candidat du volume 02, et qui audite le choix (p. 11 ; V02 p. 3) ?
2. PostgreSQL/PostGIS devient-il le choix de la première version, ou reste-t-il candidat
   jusqu'à quel prototype (p. 11) ?
3. Que fait le moteur quand un partenaire n'accepte ni identifiant de requête stable ni
   idempotence (p. 12) ?
4. Quel composant lit le mandat du volume 05 et le traduit en permissions techniques
   (p. 11-12 ; V05 p. 83) ?
5. Qui porte la file de rapprochement des actions inconnues, et avec quel délai de traitement
   (p. 12) ?

## Renvois

- Note de volume : [[volumes/vol-01/13-les-fondations-techniques|V01 §13]].
- Socle et mandats : [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]] et
  [[volumes/vol-05/04-agents-permanents-mandats|V05 §4, p. 83]].
- Objets et interfaces : [[volumes/vol-04/10-interfaces-livrables|V04 §10]].
- Termes : [[GLOSSAIRE]].
- Procédure : `docs/COFFRE-PROFONDEUR.md`.
- Contrôle : `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/vol-01-13-fondations-techniques.md`.
