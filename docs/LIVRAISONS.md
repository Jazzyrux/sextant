# Livraisons de données

Le pipeline découvre un ou plusieurs dossiers de livraison et publie leurs mesures sur la carte
ATLAS comme une couche unique et ordinaire (`deliveries`), dans le même registre que les couches,
les directs et les sources (`public/atlas/map-registry.js`).

Rien n'est spécifique à un producteur dans le code : un dossier de livraison est un dossier de
livraison parmi les autres sources.

## Où le pipeline lit

`GEV_DELIVERIES_DIR` : une liste de dossiers séparés par le séparateur de chemins, ou par défaut
`data/deliveries`. Le module parcourt récursivement chaque dossier et lit les fichiers `*.json`.

En production, `deploy/compose.yaml` monte le volume de données de la ville (`atlas_donnees`) en
lecture seule dans le service `pipeline`, et règle `GEV_DELIVERIES_DIR` sur son dossier
`atlas/idle-it`.

## Format `atlas-delivery/1`

Un fichier porte une mesure :

```json
{
  "schema": "atlas-delivery/1",
  "id": "idle-analyses-pharmacies-it-18-20261216",
  "theme": "sante",
  "zone": { "country": "IT", "region": "18", "label": "Calabria" },
  "value": 772,
  "unit": "pharmacies",
  "measuredAt": "2026-12-16T15:06:34.863Z",
  "writtenAt": "2026-12-26T12:00:00.000Z",
  "source": { "name": "Idle City", "dataset": "Ministero della Salute · ISTAT", "licence": "IODL 2.0" },
  "bureau": { "id": "analyses", "label": "Bureau des analyses et des cartes" },
  "agent": { "id": "hubu", "name": "Hubu", "role": "Ministère des données" },
  "task": { "id": 4, "titre": "Produire les données de la ville pour ATLAS." }
}
```

Une livraison invalide est ignorée et comptée dans `errors` ; elle n'est jamais publiée.
Pour un même `id`, la livraison la plus récente (`writtenAt`) gagne.

## Géocodage

La zone est géocodée dans cet ordre : coordonnées `zone.lat` / `zone.lon`, puis `zone.geometry`
(point, ligne, polygone : centroïde), puis le centre du pays `zone.country` (`countryCentre`).
Une zone non géocodable n'invente pas de point : elle reste comptée dans `unlocated`.

## Routes

| Route | Réponse |
| --- | --- |
| `GET /api/pipeline/deliveries` | livraisons lues, non géocodées, erreurs |
| `GET /api/pipeline/deliveries/catalog` | entrée de catalogue de la couche (source, fraîcheur, agent producteur, URL) |
| `GET /api/pipeline/deliveries/layer?id=deliveries` | couche `layer-point/1` : points, valeurs, zones, sources, agents |

Le site ATLAS lit le catalogue et la couche à travers ces routes (`/api/pipeline/...`) ; le
registre de carte affiche la couche avec sa source, sa fraîcheur (`measuredAt`) et l'agent
producteur.
