# Synthèse pour Jules

Ce document répond à ta phrase : « trop d'écrans, trop de menus, front end pas facile, intuitif et cohérent ».
Il s'appuie sur `main` = `b48422ab`, mesuré le 13 décembre 2026.
Il résume quatre documents : l'inventaire (01), le choix Vue ou shadcn (02), le remaniement (03), l'utopie des six volumes (04).
Le plan d'exécution (05) en découle, chantier par chantier.

## 1. Ce qui est cassé

- **La page est lente et lourde.** Peindre le globe coûte 142 requêtes, 7,64 Mo transférés et 1 216 ms. L'écran de chargement est encore là après 9 s.
- **La feuille de style est un mille-feuille.** 94 feuilles, 44 011 lignes, une seule `<link>` bloquante. 2 203 `!important` et 2 312 couleurs écrites en dur.
- **Trois autorités se battent.** `app-grid.css` tient la grille, mais `legacy.css` la réécrit avec 819 `!important`. Personne ne gagne.
- **Du code mort partout.** 33 composants sans point d'entrée, 5 787 lignes. Le plus gros fichier Vue du dépôt, 2 120 lignes, n'est monté par personne.
- **Les tests protègent l'invisible.** Au moins 14 fichiers de test passent au vert sur des composants que l'utilisateur ne peut pas ouvrir.
- **Le téléphone est une autre application.** 10 fonctions sur 35 sont atteignables à 390 px. Le chat d'affaires, l'offre, les réglages et Revit n'y sont pas.
- **Il y a 32 primitives pour 18 besoins.** 7 sans appelant côté Vue, 1 sans importateur côté React. Trois implémentations de bouton cohabitent.

## 2. Ce qu'on garde

- **La coquille Vue.** Une seule page, `index.html`, charge `/src/main.js`. C'est déjà l'autorité de la page.
- **Le globe et Cesium.** C'est la seule chose que le code livre et que le coffre ne nomme pas. On ne la touche pas.
- **Les 163 fichiers de test de `src/ui`.** Ils testent les vrais écrans par leurs hôtes. Ils sont la seule couverture existante.
- **Les huit zones** : `status`, `chat`, `actions`, `left`, `globe`, `right`, `dock`, `sheet`. Une géométrie, un fichier.
- **Le chat d'affaires et le rejeu de mission.** Le chat fonctionne et porte le plus gros composant vivant, 823 lignes. Le rejeu est à moitié câblé : l'overlay est monté, le choix de mission est mort.

## 3. Ce qu'on jette

- **`src/front`** : 202 fichiers, 13 829 lignes de `.tsx`, un second arbre npm de 235 paquets.
- **33 composants Vue** : 5 787 lignes, aucun point d'entrée, dont `AgentOpsPanel`, la radio de rail, le SDR et les boutons du globe.
- **13 feuilles de style** : 8 603 lignes. Neuf ne sont jamais chargées. `cyber.css` écrase le thème que tu demandes.
- **La couche apple/legacy** : `legacy.css`, 1 906 lignes et 819 `!important`, posée pour battre les feuilles héritées.
- **7 primitives mortes** côté Vue et `dialog.tsx` côté React : aucun appelant.

Total : **243 fichiers supprimés, 29 337 lignes**. Les feuilles passent de 94 à 78 après ces suppressions, 8 en cible ; les primitives de 32 à 18.

## 4. Le choix Vue ou shadcn

La réponse : **Vue reste le seul moteur de rendu, React sort du dépôt, et shadcn ne lègue que l'anatomie de ses 18 primitives.**
Le premier chiffre : sortir React coûte **0** fichier de test perdu. Sortir Vue coûte **163** fichiers de test et 15 500 lignes de `.vue` vivantes.
Le second chiffre : la page actuelle transfère **7,64 Mo**, une page React du même dépôt **0,53 Mo**. La peinture, elle, ne se compare pas : la page React ne porte pas le globe.
La limite honnête : ces 1 216 ms mesurent le paquet monolithique d'aujourd'hui, pas Vue. Le choix ne promet pas une page plus rapide. Il promet un seul moteur, un seul arbre npm et 18 primitives au lieu de 29.
Ce que shadcn apporte et qu'on garde : Radix dessous, 12 primitives déjà écrites, un contrat d'accessibilité clavier. Ce contrat se recopie en 18 fichiers, avec un test clavier par fichier.

## 5. Les dix chantiers

| # | Chantier | Ce que tu verras à l'écran | Jours |
|---|---|---|---|
| 1 | Geler et mesurer | Rien ne bouge. Quatre captures de référence par largeur existent. | 2 |
| 2 | La grille unique | Les panneaux cessent de se chevaucher. Huit zones fixes, un seul point de bascule. | 3 |
| 3 | Les jetons | Les couleurs, les espaces et les rayons redeviennent les mêmes partout. | 4 |
| 4 | Les 18 primitives | Un seul bouton, un seul champ, une seule boîte de dialogue, au clavier. | 8 |
| 5 | Le contrat de panneau et les familles | Le rail ouvre huit familles au lieu de soixante-et-un panneaux en vrac. | 5 |
| 6 | La mort du thème apple | L'interface cesse de changer d'apparence selon la feuille qui passe en dernier. | 4 |
| 7 | Le rail et le dock | Huit icônes au plus à gauche, la recherche dans le dock, un panneau ouvert. | 3 |
| 8 | Le 390 px | À 390 px, une feuille à quatre onglets, et 30 fonctions atteignables. | 6 |
| 9 | React sort | 187 fichiers partent. Un seul moteur, un seul `dist/`, un seul arbre npm. | 8 |
| 10 | Les fonctions absentes | Qualification, CKAN, annotation, dessin, multivue, Revit, réglages : un bouton nommé chacune. | 4 |

Total : 47 jours estimés. Aucun chantier ne commence avant que le précédent soit sur `main` et mesuré.
Les six modes du coffre (document 04) ne sont pas un chantier : ils attendent ta décision 2.

## 6. Les trois décisions qui n'appartiennent qu'à toi

**1. Le téléphone : cockpit réduit ou parité complète ?**
Deux réponses : une feuille à quatre onglets qui garde 30 fonctions, ou le cockpit complet à 390 px.
Si tu ne dis rien, le plan fait la feuille à quatre onglets.
Le coût par défaut : 5 fonctions sur 35 restent hors du téléphone, et ton arbitrage les choisit, pas le plan.

**2. Le coffre remplace l'observatoire, ou il vit à côté ?**
Deux réponses : six modes dans la même coquille, ou un produit de missions qui remplace le globe.
Si tu ne dis rien, le plan garde le globe et pose les six modes à côté, dans les huit zones existantes.
Le coût par défaut : la coquille porte deux produits, et le mode se choisit à la main.

**3. Les quatre pages autonomes survivent-elles ?**
Deux réponses : elles passent en Vue et restent, ou elles meurent avec `src/front`.
Si tu ne dis rien, le plan les porte en Vue, en dernier.
Le coût par défaut : le chantier 9 les emporte, et `/sources/` doit d'abord cesser de charger 6,28 Mo de données en statique.

## 7. Si tu ne lis qu'une ligne

On garde Vue, on jette le second moteur et 243 fichiers, on écrit 18 primitives une seule fois, et on tient la grille dans un fichier de 160 lignes.
