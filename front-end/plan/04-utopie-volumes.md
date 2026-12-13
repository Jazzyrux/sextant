# 04 — L'utopie du projet selon les six volumes

Base : `main` = `b48422ab`. Source de ce document : `obsidian/volumes/vol-01` à `vol-06`,
`obsidian/CONTEXTE.md`, `obsidian/TACHES-GLOBALES.md`. Côté code : `src/ui/` et `src/front/`.
Zones cibles : celles de `03-remaniement.md`.

## Ce que le coffre demande, et ce qu'il ne demande pas

Le coffre nomme trois modes d'interface, pas six. Le volume 01 demande cinq vues autour d'une
mission (`vol-01/11-une-interface`, p. 10). Le volume 02 demande le cockpit propriétaire des
couches, avec quatre espaces de travail (`vol-02/03-cockpit`, p. 8). Le volume 05 demande le
cockpit de gouvernance, avec sept tableaux de bord (`vol-05/16-cockpit-gouvernance`, p. 92-93).
Les volumes 03, 04 et 06 ne décrivent aucune interface utilisateur : ils décrivent des interfaces
entre programmes et des fiches (`vol-03/19-interfaces-decisions-arret`, p. 58 ;
`vol-04/10-interfaces-livrables`, p. 12 ; `vol-06/16-interfaces-equipes`, p. 111).
Le coffre n'interdit pas les écrans : il ne les donne pas. « Aucune maquette, aucun gabarit
d'écran » (`vol-01/11-une-interface`, p. 9-10). Trente surfaces doivent donc être déduites, pas
recopiées.
Le coffre décrit un produit de coordination de missions et d'engagements. Le code livre un
observatoire géospatial. L'écart est un écart de périmètre, pas un écart d'écran.
Le mot « globe » n'apparaît dans aucune des 17 notes ouvertes. « Carte » y apparaît comme une vue
disponible, pas comme le produit (`vol-01/11-une-interface`, p. 9).

## Volume 01 — ATLAS, infrastructure de coordination du monde réel

**Mode** : cinq vues autour d'une mission, la carte restant disponible sans changer de dossier
(`obsidian/volumes/vol-01/11-une-interface.md`, p. 9-10).

**Fonctions attendues** : les cinq vues et la décision que chacune rend possible, « Objectif —
définir ce qui compte », « Possibilités — choisir un plan ou une enquête », « Engagements —
engager les ressources », « Exécution — continuer ou réorganiser », « Résultats — accepter et
apprendre » (`vol-01/11-une-interface`, p. 10). Le partage se fait « à l'élément », et « publié »
se distingue de « réservé à une mission » (`vol-01/11-une-interface`, p. 10). Une simulation
montre « modèle, hypothèses et domaine de validité » (`vol-01/11-une-interface`, p. 10). Trois
questions restent accessibles : « Qu'est-ce qui bloque ? », « Quelle vérification serait utile ? »,
« Quel changement préserve le plus d'options ? » (`vol-01/11-une-interface`, p. 10).

**Déjà là** : un objet mission existe pour le rejeu seulement — `src/ui/stores/missionReplay.js`,
`src/ui/views/panels/MissionReplayOverlay.vue`, monté par `src/ui/views/SceneSurfaces.vue`. La
palette de commandes existe (`src/ui/views/panels/CommandPalette.vue`).

**Manque** : le sélecteur des cinq vues. `engagement` au sens du coffre : zéro occurrence dans
`src/ui` et `src/front`. La distinction publié / réservé : zéro occurrence. L'affichage modèle +
hypothèses + domaine de validité. `MissionRoster.vue` et `MissionDetail.vue` sont sans point
d'entrée.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| Objectif (résultat, critères, mandat) | `globe` plein | à faire |
| Possibilités (plans, contraintes manquantes) | `globe` plein | à faire |
| Engagements (responsables, échéances) | `right` | à faire |
| Exécution (état réel, incidents) | `globe` plein | à faire |
| Résultats (preuves, coûts, écarts) | `globe` plein | à faire |
| Sélecteur des cinq vues | `status` | à faire |
| Indicateur publié / réservé | `status` | à faire |
| Rejeu de mission | `dock` | existe, à replacer |

## Volume 02 — Conception, équipes permanentes et déploiement mondial

**Mode** : le cockpit propriétaire des couches, avec « quatre espaces de travail »
(`obsidian/volumes/vol-02/03-cockpit.md`, p. 8).

**Fonctions attendues** : « la carte des observations, le portefeuille des capacités
actionnables, l'atelier des projets et le suivi des engagements » (`vol-02/03-cockpit`, p. 8). La
même entité peut apparaître dans plusieurs espaces avec des droits différents (`p. 8`). La fiche
de couche, la **LS**, porte identifiant, propriétaire, question servie, géographie, schéma, unités,
provenance par champ, droits, limites, fraîcheur, seuils d'alerte, légende, filtres, texte
d'incertitude, accessibilité, budget de performance (`p. 8`). Quatre temps à montrer : observation,
validité, connaissance par ATLAS, publication (`p. 8`). Un croisement garde « les versions exactes
des couches utilisées » (`p. 9`). Deux vues temporelles : courante et « connue au moment de la
décision » (`p. 9`). `SourceCard` et `ConnectorCard` portent treize champs obligatoires
(`vol-02/13-fiches-manifeste`, p. 20). Règle d'écran : « une case cochée sans document ne vaut pas
qualification » (`p. 20).

**Déjà là** : les couches, très développées — `src/layers/` (30+ entrées d'export) et
`src/ui/views/LayerPanelsView.vue`. Les sources déclarées — `src/live/sources.json`. Le globe et
la palette.

**Manque** : la LS comme objet nommé (`layerspec` : zéro résultat dans le front). Les quatre
espaces de travail (`src/ui/cockpit.js` fait 2 lignes et ne réexporte que deux classes). `SourceCard`
n'existe que dans `src/ui/bibliotheque/`, code mort. Le document justificatif d'une qualification.
Le contrat de couche : seuils, incertitude, accessibilité, budget de performance.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| Carte des observations | `globe` plein | existe (globe), à qualifier |
| Portefeuille des capacités | `right` | à faire |
| Atelier des projets | `globe` plein | à faire |
| Suivi des engagements | `right` | à faire |
| Fiche LS (contrat de couche) | `right` | à faire |
| Comparaison de deux versions de couche | `right` | à faire |
| Fiche source et fiche connecteur | `right` | mort, à réécrire |
| Panneau de couches | `left` | existe |

## Volume 03 — Laboratoire, études, recherches et simulations

**Mode** : aucun mode utilitaire nommé. Le volume décrit des interfaces entre programmes
(`obsidian/volumes/vol-03/19-interfaces-decisions-arret.md`, p. 58).

**Fonctions attendues** : une question par étude, un protocole préenregistré, une revue
indépendante (`vol-03/00-index`, p. 44). Deux objets d'écran : **ResearchBrief** (décision,
options, population, horizon, coût d'une erreur) et **ExperimentRun**
(`TACHES-GLOBALES.md`, E1 et E2). Six conditions d'arrêt lisibles : donnée inaccessible, droits
incompatibles, fuite non résolue, mécanisme non identifiable, modèle contredit, coût supérieur à
l'utilité (`vol-03/19-interfaces-decisions-arret`, p. 58). Une étude arrêtée « livre ce qu'elle a
appris et la condition précise qui permettrait de la reprendre » (`p. 58`). Deux registres :
conclusions corrigées, hypothèses rejetées, avec historique (`p. 59`).

**Déjà là** : rien de nommé. Aucun `ResearchBrief`, aucun `ExperimentRun` dans `src/ui` ni
`src/front`. Une bibliothèque de laboratoire existe mais elle est morte : `src/ui/bibliotheque/`
(9 feuilles jamais chargées).

**Manque** : le dossier d'étude, l'état d'arrêt avec sa condition de reprise, le journal
d'expériences, le registre des hypothèses rejetées.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| ResearchBrief (dossier d'étude) | `globe` plein | à faire |
| Journal d'expériences (ExperimentRun) | `right` | à faire |
| État d'arrêt et condition de reprise | `right` | à faire |
| Registre des hypothèses rejetées | `left` | à faire |

## Volume 04 — Intelligence du monde et apprentissage continu

**Mode** : aucun mode nommé. Le volume exige des interfaces et des livrables entre programmes
(`obsidian/volumes/vol-04/10-interfaces-livrables.md`, p. 12-13).

**Fonctions attendues** : la chaîne « SC -> DV -> ER -> MC -> REL » navigable (`p. 12`). Onze
champs communs par objet, dont version, statut, références de preuves, droits, coût, prochaine
revue (`p. 12`). Quatre critères opposables à l'écran : aucun DV sans manifeste, aucun ER sans
configuration reproductible, aucun MC sans comparaison à une référence, aucune REL sans contrôle
des droits et test indépendant (`p. 13`). Un objet à interface invalide passe « en quarantaine
avec un motif exploitable » (`p. 13`). Cinq rythmes de mise à jour à distinguer (`vol-04/00-index`,
p. 6). Promotion à montrer : champion/challenger, observation, canari à 5 %, retour arrière
multi-composants (`vol-04/00-index`, p. 13-14).

**Déjà là** : la provenance est une fonction vivante — `src/annotations/index.js`,
`src/data/contextStore.js`, `src/share/viewCodec.js`.

**Manque** : les cinq sigles comme navigation (aucun dans `src/ui/views` ni `src/front/pages`).
L'état de quarantaine : zéro occurrence dans le front. Le comparatif champion/challenger. La fiche
de canari.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| Chaîne SC → DV → ER → MC → REL | `left` | à faire |
| Fiche d'objet (11 champs, version, preuves) | `right` | à faire |
| État de quarantaine motivé | `right` | à faire |
| Champion / challenger, canari 5 % | `globe` plein | à faire |

## Volume 05 — Starnet et commercialisation

**Mode** : le cockpit de gouvernance, « sept tableaux de bord »
(`obsidian/volumes/vol-05/16-cockpit-gouvernance.md`, p. 92-93).

**Fonctions attendues** : sept tableaux de bord — valeur client, connaissance, produit, science et
ML, économie plateforme, portefeuille exploitation, ressources (`p. 92-93`). Règle dure : « Les
vues affichent les dénominateurs » (`p. 93`). Un taux de réussite paraît avec le nombre de missions
éligibles, rejetées et assistées (`p. 93`). Une couverture pays distingue fond cartographique,
données fiables, capacités engageables (`p. 93`). Quatre revues : quotidienne, hebdomadaire,
mensuelle, trimestrielle (`p. 93`). Le cockpit « ne remplace ni le registre détaillé des
expériences ni le système financier » : c'est un écran de lecture (`p. 92`). Trois mesures à ne
jamais confondre : revenu reconnu, ARR, encaissements (`vol-05/00-index`, p. 88).

**Déjà là** : des chiffres d'exploitation côté serveur — `src/statut/`, `src/rendus/`,
`services/hub/`, et les scripts `offre:snapshot`, `business:snapshot`, `atlas:cockpit`
(`package.json`). Deux surfaces proches d'un tableau de bord : `src/front/pages/statut-page.tsx` et
`src/front/pages/offre/`.

**Manque** : les sept tableaux de bord et leurs responsables nommés (aucun tableau de bord de gouvernance n'existe ; `dashboard` n'apparaît que dans 7 fichiers de `src`, aucun n'est un tableau de bord à sept vues). La règle des dénominateurs : chaque taux affiché est nu. L'échelle en trois niveaux
de couverture pays.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| Valeur client | `globe` plein | à faire |
| Connaissance (couverture, fraîcheur, lacunes) | `globe` plein | à faire |
| Produit (adoption, erreurs, coût) | `globe` plein | à faire |
| Science et ML (calibration, limites) | `globe` plein | à faire |
| Économie plateforme | `globe` plein | à faire |
| Portefeuille exploitation | `globe` plein | à faire |
| Ressources (agents, files, dépenses) | `globe` plein | à faire |
| Sélecteur des sept tableaux et des 4 revues | `actions` | à faire |
| Offre commerciale | hors shell (`/offre`) | existe |

## Volume 06 — Réseau indépendant d'exploitation autonome

**Mode** : aucun mode nommé. Le volume exige des interfaces entre équipes et une fiche
opérationnelle de cellule (`obsidian/volumes/vol-06/16-interfaces-equipes.md`, p. 111).

**Fonctions attendues** : trois objets d'écran — **OPP** (opportunité), fiche opérationnelle de
cellule, contrat de service ATLAS avec capacités, latence, limites, coût interne, continuité
(`p. 111`). Trois verrous visibles : une OPP adoptée n'est pas un revenu, un ER positif n'est pas un
accès de paiement, chaque passage s'enregistre dans un **DR** reliant décision, mandat et preuves
(`p. 111`). La facturation interne « ne compterait pas comme vente externe » (`p. 111`). Six seuils
avant test et quatre motifs de suspension par cellule (`TACHES-GLOBALES.md`, I2, V06 p. 104-105).

**Déjà là** : une page de statut et un dossier `statut/`. Rien de nommé cellule, enveloppe ou
opportunité.

**Manque** : `OPP`, `DR` (`decisionRecord` : zéro occurrence dans le front), le contrat de service
de cellule, la fiche opérationnelle, le tableau des enveloppes.

| Écran ou panneau | Zone cible | Statut |
|---|---|---|
| Fiche opérationnelle de cellule | `right` | à faire |
| OPP (opportunité) | `left` | à faire |
| Journal des passages (DR) | `right` | à faire |
| Contrat de service par cellule | `right` | à faire |
| Tableau des enveloppes et des seuils | `globe` plein | à faire |

## L'utopie, en une page

Une seule coquille porte les six modes. Les huit zones de `03-remaniement.md` ne bougent pas
d'un mode à l'autre : `status` 40 px, `chat` 56 px, `actions` 56 px, `left` 360 px,
`globe` le reste, `right` 320 px, `dock` 64 px, `sheet` sous 767 px (720 aujourd'hui).

Le mode se choisit dans `status` et se lit comme un nom de dossier : Mission, Couches, Laboratoire,
Connaissance, Gouvernance, Cellules. Changer de mode ne recharge pas la page et ne perd pas la
carte.

En mode Mission, l'utilisateur parcourt les cinq vues d'une même mission sans quitter le dossier.
Il lit les critères et le mandat. Il choisit un plan ou ouvre une enquête. Il engage une ressource
et voit qui a confirmé. Il constate l'état réel et réorganise. Il accepte un résultat avec ses
preuves et ses écarts. Il marque un élément publié ou réservé.

En mode Couches, il ouvre une LS, lit les quatre temps de la couche et sa provenance par champ. Il
compare deux versions et voit exactement ce qui a changé. Il distingue une couche de laboratoire
d'une capacité engageable. Rien n'entre dans un classement commercial sans mission dépendante.

En mode Laboratoire, il ouvre un dossier d'étude et lit la question, le protocole et le coût d'une
erreur. Une étude arrêtée montre sa condition de reprise, pas un échec.

En mode Connaissance, il remonte la chaîne SC → DV → ER → MC → REL depuis n'importe quelle fiche.
Un objet invalide apparaît en quarantaine avec son motif.

En mode Gouvernance, il lit sept tableaux de bord, chacun avec son dénominateur et son
responsable nommé. Aucun taux n'est nu. Le mode ne remplace aucun registre : il renvoie au détail.

En mode Cellules, il lit une fiche de cellule, son contrat de service et ses seuils. Il suit les
passages dans un DR. Une OPP adoptée ne s'affiche jamais comme un revenu.

Rien de ceci n'est dessiné par le coffre. Les trente surfaces sont déduites de ses exigences, et
chacune réutilise une primitive de `src/ui/kit/`. Le globe reste visible dans les six modes : c'est
la seule fonction du code que le coffre ne nomme pas et que l'utopie garde.

## Ordre de priorité

Le coffre donne son ordre une seule fois : « P0 (inventaire, benchmark M0, contrats d'objets) puis
P1 avant toute extension » (`TACHES-GLOBALES.md`, J3, source V02 §12 p. 19, V04 p. 15, V06 p. 112).
Aucun volume ne demande un écran avant les objets. Les cases sans dépendance qui ouvrent sont A5,
B1, H2 et J6. `CONTEXTE.md` ne contredit pas cet ordre.

L'ordre d'interface qui en découle :

1. Objectif — un mode, un dossier. *Raison : sans mode, rien ne se range.*
2. LS et Mission — les deux contrats d'objets que trois volumes réutilisent.
   *Raison : trente surfaces en dépendent.*
3. Fiche de couche — la LS à l'écran. *Raison : V02 est le seul cockpit daté.*
4. Cockpit des couches — les quatre espaces. *Raison : capacité actionnable avant commerce.*
5. Cinq vues de mission — le produit nommé. *Raison : V01 est le premier produit.*
6. Gouvernance — sept tableaux, dénominateurs d'abord. *Raison : un taux nu est un mensonge.*
7. Laboratoire — dossier d'étude et arrêt. *Raison : la preuve avant la vente.*
8. Cellules — fiche, OPP, DR. *Raison : le réseau vient en dernier.*

Cet ordre est celui des objets, pas celui de l'esthétique. Les chantiers de `05-execution-agents.md`
le suivent ; aucun ne commence avant que le précédent soit sur `main` et mesuré.
