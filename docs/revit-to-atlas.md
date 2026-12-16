# De Revit à la reconstruction ATLAS

La conversion se fait sur le poste de travail. Les données restent locales. Le convertisseur lit un export IFC, sans ouvrir directement les fichiers RVT.

## Préparer deux états comparables

1. Dans Revit, exporter chaque état au format IFC avec le même repère de projet, la même orientation et les mêmes réglages de visibilité. Conserver les GlobalId IFC des éléments inchangés.
2. Choisir un point proche du bâtiment dans le repère XYZ de l’IFC après application des placements, en mètres même si le projet est coté en millimètres. Utiliser **exactement la même origine** pour tous les états. Une origine proche limite les pertes de précision en flottants 32 bits.
3. Depuis la racine du dépôt, dans un environnement Python équipé d’[IfcOpenShell](https://docs.ifcopenshell.org/ifcopenshell-python/installation.html), convertir les fichiers. Installer la dépendance uniquement si elle manque.

```sh
python3 -m pip install ifcopenshell
python3 tools/revit-to-atlas.py avant.ifc avant.glb --origin 700000 6600000 120
python3 tools/revit-to-atlas.py apres.ifc apres.glb --origin 700000 6600000 120
```

Les valeurs ci-dessus sont un exemple fictif. Pour un modèle déjà proche de zéro, utiliser `--origin 0 0 0`. Le programme refuse d’écraser un fichier existant. Sur une copie de contrôle, vérifier les dimensions sur une distance connue et la superposition d’au moins trois points fixes non alignés des deux états. Le cadrage automatique du visualiseur peut être différent pour chaque état.

## Repère et identifiants

Le convertisseur active [les placements mondiaux d’IfcOpenShell](https://docs.ifcopenshell.org/ifcopenshell/geometry_settings.html#use-world-coords). Il soustrait l’origine en mètres puis passe au repère GLB à axe Y vertical avec `(X-X0, Z-Z0, Y0-Y)`. Le champ `asset.extras.originIFCmetres` conserve les coordonnées fournies. Ce calcul n’applique aucune transformation cartographique IfcMapConversion, rotation vers le nord géographique ou conversion en longitude et latitude.

Chaque nœud porte le GlobalId dans `extras.ifcGuid`. Une primitive est créée par matériau. Le lecteur ATLAS donne le GUID à la première primitive, puis ajoute `#2`, `#3` et ainsi de suite. Pour comparer les éléments, utiliser la partie avant le suffixe. L’ordre des matériaux peut varier d’un export à l’autre.

## Portée du lecteur

- `window.AtlasReconstructionGLB(arrayBuffer)` renvoie les maillages de la scène active avec les transformations de leurs parents. Un GLB statique autonome issu d’un autre exporteur est aussi accepté. Sans GUID explicite, les identifiants dépendent de l’ordre des nœuds et des primitives.
- La conversion traite les IfcElement représentés, hors éléments de soustraction. Un élément sans triangles donne un avertissement. Les propriétés métier, annotations et espaces ne sont pas exportés. Une erreur de triangulation bloque l’écriture.
- Les [couleurs diffuses IFC](https://docs.ifcopenshell.org/ifcopenshell-python/geometry_processing.html) sont interprétées comme sRGB, avec un gris de remplacement si elles manquent. Le lecteur restitue la couleur de base de chaque matériau en hexadécimal. Textures, transparence, couleurs par sommet et éclairage physique ne sont pas reproduits.
- GLB 2.0 uniquement, un tampon intégré, triangles, positions flottantes 32 bits. Exclure animations, squelettes, morphing, compression Draco ou Meshopt et instanciation GPU.
- Plafonds du lecteur par fichier après développement des instances : 64 Mio dont 12 Mio de JSON au maximum, 2 millions de sommets, 2 millions de triangles, 20 000 primitives, 50 000 nœuds et profondeur 128. Découper les grands projets par niveaux ou disciplines avec une origine identique.

## Vérification autonome

```sh
node --test tests/atlas-reconstruction-glb.test.mjs
```

Ce test nécessite Node et Python 3. Il simule la géométrie délivrée par IfcOpenShell puis exécute la commande de conversion et relit son fichier avec le lecteur ATLAS. Il ne valide pas la triangulation d’un export Revit réel.

## Pont local Sextant

Sur le poste Revit, si le pont MCP local est déjà configuré et fournit un outil de lecture de géométrie, vérifier son périmètre puis lancer `node tools/revit-snapshot.mjs phase.json`. Le script reprend le lecteur du dépôt, avec sa limite de lignes. Importer ce JSON comme phase dans **Outils → Reconstruction 3D**. Il contient uniquement les enveloppes alignées sur les axes publiées par le pont, affichées en fil de fer. Les objets sans position sont exclus. Ce format sert au cadrage et au contrôle des encombrements. Utiliser le flux IFC pour obtenir les faces réelles.

La comparaison par identifiant distingue les ajouts et retraits. Elle ne détecte pas un changement de forme à identifiant constant. Le seuil vertical teste les sommets dans le repère du projet. Il ne tient compte ni des obstacles ni de la dynamique de l’eau. Aucune cote historique ne doit être appliquée à un projet sans raccordement des références verticales.
