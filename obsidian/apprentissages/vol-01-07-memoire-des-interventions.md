---
type: note_de_profondeur
note_source: "[[volumes/vol-01/07-conserver-une-memoire]]"
volume: 01
section: 7
pages_source: "7"
statut: proposition
dossier: "docs/ATLAS-STARNET-DOSSIER.txt"
procedure: "docs/COFFRE-PROFONDEUR.md"
date_redaction: "2026-12-09"
---

# Profondeur — V01 §7, « Conserver une mémoire des interventions » (p. 7)

Cette note approfondit [[volumes/vol-01/07-conserver-une-memoire|V01 §7]] sans la remplacer. Le
texte cité vient de `docs/ATLAS-STARNET-DOSSIER.txt`, page 7.

## 1. Idée

La page fait de la mémoire un actif, pas un journal : elle garde les échecs comme les réussites,
fige les prévisions avant l'exécution et sépare la date du fait de la date de l'apprentissage. Son
apport propre est une discipline de preuve — deux dates, prévisions gelées, provenance — appliquée à
des missions que le dossier veut comparables.

## 2. Chiffres

Aucun chiffre donné, aucune date, aucun prix et aucune durée sur la page 7. La page cite un standard
daté dans les références du volume (W3C PROV, 30 avril 2013, p. 19) ; ce n'est pas un chiffre de la
section.

## 3. Définitions

- **Mémoire des interventions** : ce qui a été essayé, dans quel contexte, avec quelles prévisions,
  coûts et résultats, abandons et échecs compris (p. 7). Terme au glossaire : [[GLOSSAIRE]].
- **Double date** : date à laquelle un fait était valable, et date à laquelle ATLAS l'a appris (p. 7).
- **Prévision figée** : prévision enregistrée avant l'exécution, évaluée sur des périodes et des
  situations réservées (p. 7).
- **Bibliothèque de conditions** : ensemble des conditions de réussite et d'échec, réutilisable
  selon les droits convenus (p. 7).
- **Provenance** : représentation de l'origine d'une information et de ses dérivations, au sens du
  standard W3C PROV (p. 7).

## 4. Décisions

Aucune décision n'est tranchée à la page 7 ; tout est au conditionnel. Cinq choix de conception sont
proposés :

1. La mémoire inclut les abandons et les échecs (p. 7).
2. Chaque fait porte deux dates, validité et acquisition (p. 7).
3. Les prévisions sont figées avant l'exécution et évaluées sur des périodes réservées (p. 7).
4. La provenance est représentée avec W3C PROV (p. 7).
5. La bibliothèque de conditions devient un actif produit (p. 7).

La page ne dit ni qui tient la mémoire, ni qui peut la lire, ni combien de temps elle est gardée.

## 5. Points ouverts

- Aucune métrique d'écart n'est définie : la page nomme trois comparaisons — temps de coordination
  prévu et réel, interventions promises et effectuées, économies attendues et coûts observés — sans
  formule, seuil ni unité (p. 7). **Non vérifié**.
- « Des périodes et des situations réservées à cet usage » n'est pas spécifié : ni durée, ni règle de
  répartition (p. 7). **Non vérifié**.
- Les « droits convenus avec les participants » ne sont pas décrits (p. 7). **Non vérifié**.
- La politique de conservation est renvoyée à la page 11, qui ne donne qu'une formule (p. 7, p. 11).
- Qui évalue les prévisions n'est pas dit. La page suppose une évaluation, pas un évaluateur (p. 7).

## 6. Engagements

Trois tests vérifiables :

1. Une décision rejouée ne voit que les informations disponibles à sa date (p. 7). Une évaluation qui
   utilise des données apprises après coup contredit la page.
2. Aucune prévision n'est modifiée après l'exécution : elle est comparée, pas réécrite (p. 7).
3. Aucun apprentissage transférable ne sort d'une mission sans droits écrits (p. 7). Le détail privé
   d'un client n'est ni public ni une donnée d'entraînement partagée.

## 7. Page par page

- **Page 7** — la section tient entièrement sur cette page, entre la fin de la section 6 et le début
  de la section 8. Elle donne l'objet de la mémoire, l'exemple de la tournée de maintenance, la
  double date, les prévisions figées, la règle causale, W3C PROV et la bibliothèque de conditions.
  Marqueur de pagination : « 7 / 19 ». Aucune autre page ne porte la section ; le tableau des
  compromis de la section 8 commence au haut de la page 8.

## 8. Citations exactes

- « Cette mémoire inclurait les abandons et les échecs, car ils renseignent les contraintes que les réussites seules peuvent masquer. » (p. 7)
- « Le dossier d'une décision garderait deux dates distinctes : la date à laquelle un fait était valable et celle à laquelle ATLAS l'a appris. » (p. 7)
- « Rejouer une décision passée utiliserait uniquement les informations disponibles à l'époque. » (p. 7)
- « Les prévisions seraient figées avant l'exécution. » (p. 7)
- « Une hausse des ventes après une intervention ne suffirait pas à lui attribuer un effet causal ; lorsque le contexte le permet, une comparaison entre processus habituel et processus assisté serait plus informative. » (p. 7)
- « Cette provenance facilite la traçabilité ; elle ne garantit pas la vérité des informations. » (p. 7)
- « L'actif à construire serait une bibliothèque de conditions de réussite et d'échec. » (p. 7)
- « Le détail privé d'un client ne deviendrait pas automatiquement une donnée publique ou un élément d'entraînement partagé. » (p. 7)

## 9. Ce que la page affirme sans le prouver

- **L'utilité de la mémoire des échecs est affirmée, pas mesurée.** La page dit que les échecs
  renseignent des contraintes que les réussites masquent ; aucun cas ne le montre.
- **La comparaison assisté / habituel est présentée comme « plus informative », sans dispositif.** Ni
  taille d'échantillon, ni affectation, ni période ne sont donnés.
- **W3C PROV est cité comme base, pas comme mise en œuvre.** La page reconnaît que la provenance ne
  garantit pas la vérité, mais ne dit pas ce qui est enregistré en pratique.
- **La réutilisation des apprentissages est supposée possible.** Rien n'indique qu'un client
  acceptera qu'un apprentissage tiré de sa mission serve à une autre.
- **La mémoire n'a ni propriétaire ni régime d'accès.** Une mémoire sans lecteur défini ne produit
  aucune conséquence vérifiable.

## 10. Tensions

- **Interne au volume, sur l'évaluation des prévisions.** La page 7 exige des prévisions figées et
  une évaluation sur des périodes réservées. La page 14 organise un pilote de 90 jours et prévient :
  « Un petit échantillon donne surtout une estimation et des explications d'échec ; il ne suffit pas à
  prouver une performance universelle. » (p. 14). Avec quelques missions, il n'existe ni période
  réservée suffisante ni groupe de comparaison : la discipline de la p. 7 est posée avant le volume
  de missions qui la rendrait applicable.
- **Avec l'apprentissage continu, sur l'évaluateur.** La page 7 donne à ATLAS la mémoire et
  l'évaluation de ses propres prévisions. Le volume 04 nomme le risque : « L’auto-validation est un
  risque organisationnel : le même agent peut produire et relire un résultat, mais cette relecture ne
  doit pas être présentée comme indépendante. » ([[volumes/vol-04/16-risques-arret|V04 §16, p. 17]]).
  La page 7 ne nomme aucun évaluateur séparé ; lue seule, elle autorise exactement ce que le volume 04
  interdit de présenter comme indépendant.
- **Avec les droits sur les données.** La page 7 accepte la réutilisation « selon les droits convenus
  avec les participants ». Le volume 02 range les données, permissions, engagements et preuves dans
  des objets distincts ([[volumes/vol-02/01-mandat-et-decisions|V02 §1, p. 3]]). La mémoire de la
  p. 7 mélange ces objets dans un même dossier de décision sans dire lequel porte le droit.

## 11. Conséquences produit et exploitation

- **Produit** : chaque mission close écrit un dossier de mémoire avec contexte, prévisions, coûts,
  résultats, abandons et événements externes (p. 7). Un dossier sans prévision figée ne peut pas être
  évalué.
- **Produit** : deux dates visibles sur chaque fait, et un mode « rejouer » qui n'affiche que les
  informations disponibles à la date choisie (p. 7). Un rejeu qui voit le futur est un défaut
  bloquant.
- **Produit** : la bibliothèque de conditions est une vue cherchable, avec les droits de chaque
  apprentissage (p. 7).
- **Exploitation** : la comparaison prévu / réel devient une tâche de clôture de mission, avec les
  trois écarts de la page 7 (p. 7). Sans elle, aucune amélioration n'est démontrable.
- **Exploitation** : un apprentissage transférable sans droits écrits est retenu, pas publié (p. 7).
  C'est une règle de confidentialité, donc un contrôle d'accès, pas une note de rédaction.
- **Ce qui bloquerait** : sans évaluateur distinct, la mémoire produit des conclusions que le volume
  04 refusera comme auto-validées.

## 12. Questions à trancher par Jules Riva

1. Qui évalue les prévisions figées : l'équipe qui les a produites, ou un évaluateur séparé nommé
   (p. 7) ?
2. Quelle durée et quelle règle de répartition pour les périodes réservées à l'évaluation (p. 7) ?
3. La mémoire des échecs est-elle visible des clients et des partenaires, ou réservée à
   l'exploitation (p. 7) ?
4. Quels droits écrits autorisent la réutilisation d'un apprentissage d'une mission à l'autre
   (p. 7) ?
5. La bibliothèque de conditions est-elle un produit vendu, ou un actif interne (p. 7) ?

## Renvois

- Note de volume : [[volumes/vol-01/07-conserver-une-memoire|V01 §7]].
- Section précédente : [[volumes/vol-01/06-investir-dans-les-informations|V01 §6, p. 6-7]].
- Pilote et petit échantillon : [[volumes/vol-01/15-un-pilote-de-quatre-etapes|V01 §15, p. 14-15]].
- Risques et auto-validation : [[volumes/vol-04/16-risques-arret|V04 §16, p. 17]].
- Termes : [[GLOSSAIRE]].
- Contrôle : `node mcp/sextant-3d/profondeur.mjs obsidian/apprentissages/vol-01-07-memoire-des-interventions.md`.
