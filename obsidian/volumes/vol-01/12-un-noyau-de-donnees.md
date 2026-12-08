---
volume: 01
section: 12
titre: "Un noyau de données précis"
pages_source: "10-11"
statut: proposition
theme: "Sept objets distincts, métadonnées obligatoires, Overture GERS"
---

# 12 · Un noyau de données précis

Pages source : 10 (identités, début du tableau) et 11 (fin du tableau, distinctions, métadonnées,
GERS).

## Page 10 — Identités distinctes et début du tableau

### Ce que dit la page

- La représentation centrale **distinguerait des objets que les premières versions mélangeaient
  parfois** (p. 10). Cinq identités citées comme **différentes** : une **entreprise**, son
  **établissement**, son **actif**, son **agent logiciel** et son **droit de représenter un autre
  acteur**. Elles peuvent être **reliées sans être fusionnées** (p. 10).
- Début du tableau des objets, trois lignes (p. 10) :

| Objet | Question traitée |
|---|---|
| Entité | Quel acteur, lieu ou actif est concerné ? |
| Capacité | Quelle opération cet acteur peut-il réaliser et sous quelles conditions ? |
| Permission | Qui autorise quelle action, pour quelle durée et dans quelles limites ? |

## Page 11 — Fin du tableau et règles de vérité

### Ce que dit la page

- Suite du tableau, quatre lignes (p. 11) :

| Objet | Question traitée |
|---|---|
| Engagement | Qui promet quoi, à quel prix et selon quelles conditions ? |
| Observation | Quel état a été constaté, par qui et à quelle date ? |
| Preuve | Quel élément permet de vérifier une affirmation ou un résultat ? |
| Mission | Quel objectif organise ces ressources et engagements ? |

Le tableau complet compte donc **sept objets** : entité, capacité, permission, engagement,
observation, preuve, mission. La page 10 nomme en plus **cinq identités** distinctes (entreprise,
établissement, actif, agent logiciel, droit de représenter) qui se relient aux objets sans se
confondre avec eux.

- Quatre distinctions posées comme des interdits (p. 11) :
  - une **capacité annoncée** ne vaut pas **réservation** ;
  - une **permission technique** ne vaut pas **accord commercial** ;
  - un **engagement** ne prouve pas que la prestation a été **réalisée** ;
  - une **preuve de réalisation** ne garantit pas à elle seule que **toutes les permissions**
    étaient valides.
- Métadonnées obligatoires sur « chaque information importante » (p. 11) : **source**, **date de
  validité**, **date d'acquisition**, **portée d'accès**, **statut**. Quatre valeurs de statut :
  **déclarée**, **observée**, **calculée**, **simulée**.
- Les **corrections** conserveraient les liens nécessaires pour comprendre les décisions
  précédentes, avec une **politique de conservation** adaptée aux données (p. 11).
- **Overture GERS** offre des **identifiants** et des **mécanismes de correspondance** pour des
  entités géographiques. ATLAS pourrait les utiliser pour relier certaines données, tout en gardant
  des **identités distinctes** pour les sociétés juridiques et les capacités commerciales. Règle
  posée : « Un identifiant géographique ne remplace pas l'identité légale d'une entreprise »
  (p. 11, renvoi [4]).

### Décidé / proposé

- Sept objets du noyau, avec une question de référence pour chacun (p. 10-11).
- Cinq identités reliées mais non fusionnées (p. 10).
- Cinq métadonnées obligatoires et quatre statuts (p. 11).
- GERS utilisé comme identifiant géographique, jamais comme identité légale (p. 11).

### Ouvert

- Le schéma physique, les clés et les cardinalités ne sont pas donnés (p. 10-11). **Non vérifié**.
- La **politique de conservation** n'est pas décrite : durée, purge, archivage (p. 11). **Non
  vérifié**.
- Aucune règle n'est donnée pour résoudre deux sources contradictoires sur le même objet (p. 11).
  **Non vérifié**.
- Le volume ne dit pas si un objet peut porter plusieurs statuts à la fois (p. 11). **Non vérifié**.

## Engagement créé par la section

Chaque information importante doit porter sa source, ses deux dates, sa portée et son statut. Une
capacité annoncée ne peut pas être affichée comme une réservation (p. 11).
