---
type: note_de_profondeur
note_source: "[[volumes/vol-01/12-un-noyau-de-donnees]]"
volume: 01
section: 12
pages_source: "10-11"
statut: proposition
dossier: "docs/ATLAS-STARNET-DOSSIER.txt"
procedure: "docs/COFFRE-PROFONDEUR.md"
date_redaction: "2026-12-09"
---

# Profondeur — V01 §12, « Un noyau de données précis » (p. 10-11)

Cette note approfondit [[volumes/vol-01/12-un-noyau-de-donnees|V01 §12]] sans la réécrire. Les
citations viennent de `docs/ATLAS-STARNET-DOSSIER.txt`, pages 10 et 11 du volume. La section
fixe un vocabulaire d'objets et quatre interdits de confusion ; elle ne donne ni schéma
physique, ni clé, ni règle de résolution de conflit.

## 1. Idée

La section pose que la représentation centrale doit séparer des choses que les premières
versions confondaient : l'entreprise, son établissement, son actif, son agent logiciel et le
droit de représenter autrui. Elle en tire un tableau de sept objets — entité, capacité,
permission, engagement, observation, preuve, mission — et quatre interdits d'assimilation.
Le noyau n'est donc pas un modèle de données complet : c'est une discipline de distinction,
avec des métadonnées obligatoires et un identifiant géographique externe qui ne remplace
jamais une identité légale.

## 2. Chiffres

Aucun chiffre de volume, de prix ou de performance n'est donné p. 10-11. Les seuls nombres
sont des comptes d'objets et de champs :

- **sept objets** au tableau complet : trois lignes p. 10, quatre lignes p. 11 ;
- **cinq identités** distinctes citées p. 10 ;
- **cinq métadonnées** par information importante et **quatre statuts** p. 11 ;
- **quatre interdits** d'assimilation p. 11.

Aucune date de validité, aucune durée de conservation, aucun volume de données n'est chiffré.
La politique de conservation est nommée sans valeur.

## 3. Définitions

- **Entité** : ce qui répond à la question de l'acteur, du lieu ou de l'actif concerné (p. 10).
- **Capacité** : l'opération qu'un acteur peut réaliser, et ses conditions (p. 10).
- **Permission** : l'autorisation d'une action, sa durée et ses limites (p. 10).
- **Engagement** : la promesse d'une partie, son prix et ses conditions (p. 11).
- **Observation** : un état constaté, avec son auteur et sa date (p. 11).
- **Preuve** : l'élément qui permet de vérifier une affirmation ou un résultat (p. 11).
- **Mission** : l'objectif qui organise ressources et engagements (p. 11).
- **Statut d'une information** : déclarée, observée, calculée ou simulée (p. 11).

Ces termes complètent le glossaire commun [[GLOSSAIRE]], qui porte déjà Mission complète,
SourceCard et DatasetVersion. Les sept objets de cette page ne sont pas les cinq objets de la
chaîne SC → DV → ER → MC → REL : ce sont deux vocabulaires distincts, et le glossaire ne les
a pas encore rapprochés.

## 4. Décisions

La page ne prend aucune décision d'architecture : elle propose. Trois choix sont néanmoins
posés comme des règles de conception :

1. Les cinq identités de la page 10 sont **reliées sans être fusionnées**. C'est un interdit de
   fusion, pas une préférence.
2. Sept objets forment le noyau, chacun avec une question de référence (p. 10-11).
3. Chaque information importante porte cinq métadonnées et un statut parmi quatre (p. 11).
4. Overture GERS sert d'identifiant géographique, jamais d'identité légale (p. 11).

Aucune de ces règles n'est ratifiée : le document est une proposition de conception (p. 1).
Aucune n'indique qui tient le registre des identités, ni dans quel système.

## 5. Points ouverts

- **Schéma physique absent** : ni clé, ni cardinalité, ni index, ni contrainte d'intégrité
  p. 10-11.
- **Politique de conservation non décrite** : la page la nomme sans durée, sans purge, sans
  archivage (p. 11).
- **Conflit entre sources non traité** : aucune règle ne dit quel statut gagne quand une
  information déclarée contredit une information observée (p. 11).
- **Statuts cumulables ?** La page ne dit pas si un objet porte un seul statut ou plusieurs
  (p. 11).
- **Identité légale non sourcée** : la page pose que GERS ne remplace pas l'identité légale,
  sans dire quel registre fournit cette identité (p. 11).
- **Lien avec les objets des autres volumes** : SC, DV, ER, MC et REL ne sont pas rapprochés
  des sept objets (p. 11 ; [[volumes/vol-04/10-interfaces-livrables|V04 §10]]).

## 6. Engagements

- Toute information importante affichée doit porter sa source, ses deux dates, sa portée et
  son statut ; une information sans ces champs ne peut pas être présentée comme un fait
  (p. 11).
- Une capacité annoncée ne peut jamais être affichée comme une réservation (p. 11).
- Une preuve de réalisation ne peut pas être présentée comme la preuve que toutes les
  permissions étaient valides (p. 11).
- Un identifiant géographique ne peut pas servir de clé d'entreprise dans un contrat (p. 11).

Ces engagements sont testables sur un écran et sur un schéma de base : chaque champ est
présent ou absent, chaque étiquette de statut est juste ou fausse.

## 7. Page par page

- **Page 10** — la page ouvre sur la fin de la section 11 : tableau des cinq vues, partage
  partiel d'un projet, règle qui interdit de transformer « 90 % des scénarios testés » en
  probabilité de réussite. La section 12 commence ensuite : les cinq identités distinctes,
  puis les trois premières lignes du tableau des objets (Entité, Capacité, Permission). Le
  marqueur de pagination du dossier est « 10 / 19 ».
- **Page 11** — fin du tableau (Engagement, Observation, Preuve, Mission), les quatre
  interdits d'assimilation, les cinq métadonnées et les quatre statuts, la politique de
  conservation, puis Overture GERS et la règle sur l'identité légale. La section 13 commence
  en bas de page avec A2A, UCP et AP2. Le marqueur est « 11 / 19 ».

## 8. Citations exactes

- « La représentation centrale distinguerait des objets que les premières versions mélangeaient parfois. » (p. 10)
- « Une entreprise, son établissement, son actif, son agent logiciel et son droit de représenter un autre acteur sont des identités différentes. » (p. 10)
- « Elles peuvent être reliées sans être fusionnées. » (p. 10)
- « Une capacité annoncée ne vaut pas réservation. » (p. 11)
- « Une permission technique ne vaut pas accord commercial. » (p. 11)
- « Un engagement ne prouve pas que la prestation a été réalisée. » (p. 11)
- « Une preuve de réalisation ne garantit pas à elle seule que toutes les permissions étaient valides. » (p. 11)
- « Chaque information importante porterait une source, une date de validité, une date d'acquisition, une portée d'accès et un statut : déclarée, observée, calculée ou simulée. » (p. 11)
- « Les corrections conserveraient les liens nécessaires pour comprendre les décisions précédentes, avec une politique de conservation adaptée aux données. » (p. 11)
- « Overture GERS offre des identifiants et des mécanismes de correspondance pour des entités géographiques. » (p. 11)
- « Un identifiant géographique ne remplace pas l'identité légale d'une entreprise. » (p. 11)

## 9. Ce que la page affirme sans le prouver

- **La séparation des sept objets suffirait à la coordination.** La page pose la distinction,
  elle ne montre pas qu'un jeu de sept objets rend un accord exécutable. Aucun exemple de
  mission n'est déroulé sur ce schéma p. 10-11 ; la démonstration de la page 13 le fait, mais
  avec cinq objets seulement.
- **Les quatre statuts seraient tenables.** Rien n'indique comment un statut « calculée » est
  recalculé quand sa source change, ni comment il vieillit.
- **GERS suffirait pour la partie géographique.** La page cite un mécanisme de correspondance
  sans montrer une correspondance réelle entre une entité ATLAS et un identifiant GERS.
- **Les métadonnées seraient renseignées.** La page exige cinq champs ; elle ne dit ni qui les
  remplit, ni ce qui arrive quand une source n'en fournit aucun.
- **La politique de conservation serait « adaptée aux données ».** C'est une intention, pas une
  règle : aucune durée, aucun responsable, aucun test.

## 10. Tensions

- **Avec [[volumes/vol-01/01-la-frontiere-concurrentielle|V01 §1, p. 2]] sur la mission comme
  unité de mesure.** La page 2 fait de la mission complète le critère de différenciation :
  « La différenciation proposée pour ATLAS serait mesurable sur une mission complète : combien de travail humain reste nécessaire, quelles dépendances sont effectivement résolues, quels engagements sont obtenus et quel résultat est livré. » (p. 2)
  Or l'objet Mission de la page 11 ne porte aucune de ces quatre mesures : il répond seulement
  à la question de l'objectif qui organise ressources et engagements. Le critère de la page 2
  n'a donc pas de champ dans le noyau de la page 11.
- **Avec [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]] sur le nombre d'objets.**
  Le volume 02 fixe quatre objets distincts : « Troisièmement, les données, les permissions, les engagements et les preuves d'exécution restent des objets différents. » (V02 p. 3).
  Le volume 01 en compte sept et n'a pas d'objet « données » : les données y sont des Sources
  et des versions portées par la section 13, pas un objet du noyau. Les deux textes ne se
  contredisent pas, mais le vocabulaire commun n'est pas fixé : quatre objets d'un côté, sept
  de l'autre, sans table de correspondance.
- **Interne au volume 01, sur la preuve.** La page 11 écrit qu'« Une preuve de réalisation ne garantit pas à elle seule que toutes les permissions étaient valides. » (p. 11).
  La démonstration de la page 13 clôt pourtant la mission sur « Acceptation et pièces
  associées » et présente cette clôture comme l'épreuve des objets. Une acceptation n'est donc
  pas, à elle seule, la vérification des permissions : la page 13 ne dit pas où cette
  vérification se fait.

## 11. Conséquences produit et exploitation

- **Produit** : chaque fiche d'acteur affiche séparément entreprise, établissement, actif,
  agent logiciel et mandataire. Un écran qui fond l'établissement dans l'entreprise contredit
  la page 10, et le même acteur apparaît deux fois dès qu'il a deux établissements.
- **Produit** : chaque valeur affichée porte son statut visible — déclarée, observée, calculée
  ou simulée. Une capacité sans statut ne peut pas être montrée comme disponible.
- **Produit** : un bouton « réserver » ne s'active pas sur une capacité annoncée ; il exige une
  permission et une confirmation de partenaire (p. 11).
- **Données** : toute écriture d'information importante exige cinq champs non nuls. Une
  ingestion sans date de validité est rejetée ou marquée incomplète, jamais complétée par
  défaut.
- **Exploitation** : la correction d'une information conserve le lien vers la décision qui
  l'utilisait. Sans ce lien, un incident se diagnostique sur un état faux.
- **Exploitation** : la politique de conservation manquante est un risque de conformité et de
  coût de stockage. Tant qu'elle n'est pas écrite, la durée de rétention ne peut pas être
  promise à un client.

## 12. Questions à trancher par Jules Riva

1. Le noyau de données est-il celui des sept objets de la page 11, ou celui des quatre objets
   du volume 02, et lequel sert de schéma de référence (p. 11 ; V02 p. 3) ?
2. Ajoute-t-on les quatre mesures de la mission du p. 2 comme champs obligatoires de l'objet
   Mission, ou reste-t-il un simple objectif (p. 2 et p. 11) ?
3. Quelle durée de conservation est retenue par type d'information, et qui la valide (p. 11) ?
4. Quel registre fournit l'identité légale d'une entreprise, puisque GERS ne la fournit pas
   (p. 11) ?
5. Quand une information déclarée contredit une information observée, laquelle gagne et avec
   quelle trace (p. 11) ?

## Renvois

- Note de volume : [[volumes/vol-01/12-un-noyau-de-donnees|V01 §12]].
- Même décision sur les objets séparés : [[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]].
- Chaîne d'objets du laboratoire : [[volumes/vol-04/10-interfaces-livrables|V04 §10]].
- Termes : [[GLOSSAIRE]].
- Procédure : `docs/COFFRE-PROFONDEUR.md`.
- Contrôle : `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/vol-01-12-noyau-de-donnees.md`.
