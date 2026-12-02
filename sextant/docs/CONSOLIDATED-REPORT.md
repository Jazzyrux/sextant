# Rapport consolidé

L’onglet **RAPPORT CONSOLIDÉ** de la console admin, ou
`?admin=report`, présente quatre mesures qui ne doivent jamais être additionnées.
Il est réservé au propriétaire et ne fait aucun appel réseau : tous les chiffres
viennent du manifeste bulk local, de l’état de l’armée, du livre d’entreprises et
du store Intel.

L’API correspondante est `GET /api/businesses/report`. Elle renvoie le même
objet, avec `sections: ['bulk', 'census', 'coverage', 'studies']`.

## Les quatre sections

| Section     | Source                                       | Ce qu’elle mesure                                                                   |
| ----------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Import bulk | `.gev/directories/manifest.json` + catalogue | Fichiers réellement téléchargés, leur taille et leur présence sur disque            |
| Recensement | `countryArmyStatus()`                        | Unités pays, pays visités, pays avec un livre, passages et unités à échéance        |
| Couverture  | table `companies`, lignes `demo = 0`         | Taux quantitatif (effectif/revenu) et qualitatif (description, produits, services…) |
| Études      | `.gev/intel.sqlite` via `businessIntel()`    | Études dédiées, compteurs quantitatif/qualitatif et graphes historiques             |

### Import bulk

Le catalogue (`BULK_DIRECTORIES`) et les fichiers téléchargés sont deux choses
différentes. Un fichier présent dans le manifeste n’est pas une fiche importée
dans le livre : l’import reste une opération séparée. Le rapport expose donc
`bulk.imported: null` plutôt que d’inventer un compteur d’import.

Un fichier déclaré mais supprimé du disque est marqué `present: false` et
compté dans `missing`. Le chemin local n’est jamais renvoyé au navigateur.

### Recensement par agents

Les chiffres viennent de l’état de l’armée par pays. Une unité peut exister sans
avoir été visitée ; le rapport ne la transforme pas en pays couvert. Les
compteurs `withQuantitative` et `withQualitative` de l’armée restent distincts
des taux calculés sur le livre réel.

### Couverture quantitative et qualitative

La couverture est calculée uniquement sur les lignes réelles (`demo = 0`). Les
démonstrations sont comptées dans `demo`, jamais dans les taux.

- **Quantitatif** : effectif ou revenu renseigné, puis chaque champ séparément.
- **Qualitatif** : description, produits, services, dirigeant, contact ou site.
- Les coordonnées, le pays et le secteur ont leurs propres taux.
- Un champ vide (`''`) vaut absent, comme `NULL`.

### Études réelles

Le rapport lit les études dédiées du store Intel (`studies` et
`study_counters`). Les graphes historiques sont comptés séparément : un graphe
n’est pas présenté comme une étude dédiée. Le rapport ne génère aucune étude
pour remplir la page. Les sources déclarées et leurs métriques sont affichées
séparément.

Les études quantitatives et qualitatives sont créées par
`POST /api/intel/studies` ; leurs compteurs sont disponibles sur
`GET /api/intel/studies/counters`. Voir [INTELLIGENCE.md](INTELLIGENCE.md).

## Variables et limites

- `GEV_DIRECTORIES_DIR` peut pointer le manifeste bulk vers un autre répertoire
  que `.gev/directories`.
- L’onglet est en lecture seule : aucun téléchargement, import, lancement
  d’agent ou création d’étude n’est déclenché par son ouverture.
- Les quatre sections ont leurs propres unités et leur propre dénominateur. Un
  total global n’est volontairement pas calculé.
- En mode public, le gate Basic/TLS reste nécessaire, comme pour le reste de la
  console admin.
