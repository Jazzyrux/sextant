# Panneaux du front : inventaire et doublons

Relevé fait sur la tête `676096db`, en lisant les fichiers, pas en supposant.
Famille D fusionnée et revérifiée à l'écran sur `63dc6d8f`.
Un panneau est un composant monté qui occupe une surface du front.

## 1. Ce qui existe

### Front React (iles montées dans la page du globe)

| Panneau | Fichier | Monté par | Ce qu'il montre | Logique qu'il porte |
| --- | --- | --- | --- | --- |
| Recherche de couches | `src/front/organisms/recherche/recherche-couches.tsx` | `coquille-scene.tsx` | champ de recherche, résultats, fiche de la couche (mesure, couverture, période, cadence, licence, fraîcheur, données, rendus) | `layerSearch`, `planLayerLaunch`, `renderChoices` |
| Barre de titre | `molecules/coquille/barre-titre.tsx` | idem | titre, fps | aucun calcul |
| Indicateur de style | `molecules/coquille/indicateur-style.tsx` | idem | style de rendu courant | lecture du magasin |
| Actions globe | `molecules/coquille/actions-globe.tsx` | idem | boutons de la scène | délègue |
| Puces de statut | `molecules/coquille/puce-sync.tsx` | idem | chargement, trafic, CCTV | lecture du magasin |
| Toast, pastille d'orbite, cadre d'enregistrement | `molecules/coquille/*` | idem | un état chacun | lecture du magasin |
| Console intel | `organisms/chat/console-intel.tsx` | vue cockpit | console d'agents | son propre état |
| Console plateforme | `organisms/chat/console-plateforme.tsx` | vue plateforme | console plateforme | son propre état |
| Dock de commandes | `organisms/dock/dock-commandes.tsx` | `CommandDockView.vue` | commandes | délègue |
| Contrôle voix | `organisms/dock/controle-voix.tsx` | idem | micro, transcription | son propre état |

### Panneaux Vue du globe

`src/ui/views/panels/` en contient une cinquantaine. Les panneaux montés dans la
colonne de gauche sont : data layers, sources (`SourcesLinkPanel`, qui mène à
`/sources/`), catalogue des flux (`WorldFeedsPanel`), utilitaires, StarNet,
factions, offre, CCTV, street level, scène. Les autres sont des cartes ou des overlays
(`CelestialRing`, `WorldTimeline`, `WindInspectionMarker`…).

### Pages React séparées

`src/front/pages/{cctv,chat,context,dock,geo-import,offre,statut,street-level,world-feeds}`
montent des panneaux React (`organisms/rails/panneaux/*`, `organisms/statut/*`).
Ce sont **des pages**, pas des panneaux du globe : elles ne sont pas montées
deux fois avec les panneaux Vue, elles les remplacent sur leur route.

## 2. Doublons constatés

### A. Fiche de couche ↔ surface du champ (fusionné)

- Fiche : `recherche-couches.tsx`, liste `<ol class="rc-rendus">` avec `mode`,
  `ajoute`, `trahit`, plus la ligne « Données ».
- Surface : `surface-champ.tsx`, boutons de rendu, intervalle, échelle,
  provenance, ligne `trahit`.

Pour une même couche, les deux montraient les mêmes rendus et la même phrase
`trahit`. Fusion faite : la section de champ vit **dans** la fiche, la liste
`rc-rendus` ne s'affiche que pour une couche sans champ (aucun doublon ne
subsiste alors), et `surface-champ.tsx` + `surface-champ.css` sont supprimés.

### B. Feuille de style des commandes de rendu (supprimée)

`recherche-couches.css` gardait `.rc-variables`, `.rc-variable-bouton`,
`.rc-rendus-choix`, `.rc-rendu-bouton`, `.rc-rendu-trahit`, `.rc-champ-reglages`,
`.rc-intervalle*`, `.rc-echelle` : le style des boutons partis dans la surface.
La fusion les a rendus morts ; ils sont supprimés, pas déplacés.

### C. Sources live ↔ catalogue des flux (fusionné)

- `LiveSourcesPanel.vue` (supprimé) : sources live et couches live, avec
  comptes, fiche de source, légende de chaleur, carte globe.
- Catalogue des flux : `WorldFeedsPanel.vue`, corps dans
  `organisms/rails/panneaux/world-feeds.tsx`.

Les deux listaient des couches et des flux avec un compteur. **Fusion faite** sur
la règle d'autorité retenue : **le registre des flux est la liste qui fait
autorité, et l'état live devient une colonne, pas un panneau.**

- Une seule liste : `lignesDe(catalogue, LIVE_SOURCES)` dans
  `src/front/mechanics/sources/lignes.mjs` — les couches et les flux du
  catalogue, puis les sources du registre live, dans la même table, jamais dans
  un second onglet.
- Chaque ligne porte la source, la fraîcheur de la dernière mesure et un état
  lisible (`live`, `muet`, `jamais lu`, `fermée`) avec sa raison. L'état se
  calcule sur l'accès et le dernier relevé mesuré : une source sans relevé est
  « jamais lu », jamais « live ».
- Les filtres de l'ancien panneau (par état, par famille) sont des filtres de la
  table ; le titre `SOURCES LIVE` disparaît, la notion de flux live survit dans
  la colonne, le filtre « Sources live » et les comptes d'en-tête.
- La fiche d'une ligne reprend licence, attribution, unité, échantillon, relevé
  (HTTP, octets, échec), sources citées, protocole, cadence, rendu, pistes,
  région, authentification et documentation : rien des deux panneaux n'est
  perdu.
- Le panneau du globe devient `SourcesLinkPanel.vue` : il garde la place et le
  titre `Sources`, affiche les comptes et mène à `/sources/`.

Les actions du panneau live sont revenues, par l'interface que le globe lit
déjà : son lien de partage `#v=2&lat=…&lon=…&alt=…&l=<jeton>`.

- « Voler vers » ouvre le globe sur le point publié de la source, couche
  allumée (12 712 sources du registre portent `lat`/`lon`).
- « Basculer la couche » l'allume sans déplacer la caméra (13 846 sources ont
  un jeton dans `LAYER_STATE_REGISTRY`).
- `src/front/mechanics/sources/globe.mjs` construit le lien, sans rien appeler
  dans la page du globe : son build et son style ne bougent pas.
- La légende de chaleur vit sous la table (`molecules/sources/legende-chaleur`),
  et le rendu d'une couche se lit dans la colonne « Rendu » de sa fiche.

Limite déclarée : la mini-carte du panneau (`CarteGlobeLive`), qui montrait la
légende sur un globe réduit, n'a pas d'équivalent. Elle exigeait d'être montée
dans la page du globe, donc le build Tailwind du globe, qui appartient à un autre
chat. La feuille `src/ui/styles/live-sources.css` et la bibliothèque Vue qu'elle
habillait restent en place, sans panneau monté, pour la même raison.

### D. Pays servis ↔ plafonds par pays, sur `/statut/` (fusionné)

- `organisms/statut/api-section.tsx`, onglet « Pays servis » : ISO, Pays, état
  atteint, plafond.
- `organisms/statut/sources-section.tsx`, onglet « Plafonds par pays » : ISO,
  Pays, Autorité, plafond.

Les deux onglets rendaient la même liste `paysServis(etat)`, avec une colonne
utile chacun. Fusion faite : `organisms/statut/pays-section.tsx` monte **une**
table — ISO, Pays, Autorité, état atteint, plafond — dans une seule section
« Pays servis et plafonds ». Les deux onglets sont retirés, et `paysServis`
porte désormais `autorite` : la colonne de la section Sources ne se perd pas.

## 3. État après fusion

| Information | Autorité unique | Où |
| --- | --- | --- |
| Variables du champ | `fieldSurface.js` | section de champ, dans la fiche |
| Rendus possibles et rendu courant | `fieldSurface.js` | idem |
| Intervalle et échelle | `fieldSurface.js` | idem |
| Mesure chiffrée (primitives, ms) | `fieldSurface.js` | idem |
| `ajoute` et `trahit` d'un rendu de champ | `fieldSurface.js` (fiche de qualification) | idem |
| Provenance du champ (source, résolution, cycle, validité) | `fieldSurface.js` | idem |
| Licence, couverture, période, cadence, fraîcheur, points | fiche de couche | fiche |
| `ajoute` et `trahit` d'une couche sans champ | fiche de couche | fiche |
| Pays servis, autorité, état atteint et plafond | `paysServis` + `pays-section` | section « Pays servis et plafonds » de `/statut/` |
| Couches et flux du catalogue, leurs licences et relevés | `worldFeeds/catalogue.json` | liste unique de `/sources/` |
| Sources du registre live (famille, protocole, cadence, rendu, pistes) | `live/registry.mjs` | mêmes lignes, détail de la fiche |
| État live, sa raison et la fraîcheur | `mechanics/sources/lignes.mjs` | colonne « État » et « Fraîcheur » de `/sources/` |
| Voir une source sur le globe, couche allumée | `mechanics/sources/globe.mjs` + lien du globe | colonne « Globe » et fiche |
| Légende de chaleur | `molecules/sources/legende-chaleur` | sous la table de `/sources/` |
