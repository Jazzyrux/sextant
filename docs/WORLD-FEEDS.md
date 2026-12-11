# Monde en direct — catalogue worldmonitor repris

ATLAS reprend le **catalogue** du projet open source
[worldmonitor](https://github.com/koala73/worldmonitor) (`koala73/worldmonitor`,
version 2.11.11) : ses listes de couches, ses flux, ses fournisseurs, ses
attributions et les licences de ses sources.

**Aucun code de ce dépôt n'est repris.** Le clone amont n'entre jamais dans le
dépôt : il sert une fois à relever des faits (identifiant de couche, libellé,
adresse de flux, fournisseur, licence), puis il est supprimé. La lecture des
flux, le rendu sur le globe, la route d'API et le panneau sont écrits ici, avec
les modules d'ATLAS.

## Le registre

`src/worldFeeds/catalogue.json` porte les faits, `src/worldFeeds/registry.mjs`
les projette. Chaque entrée porte :

| Champ | Sens |
| --- | --- |
| `id` | identifiant ATLAS, stable |
| `label` / `name` | libellé publié par la source |
| `category` | domaine de la couche ou rubrique du flux |
| `provider` | fournisseur de la donnée |
| `attribution` | mention à afficher avec la donnée |
| `license` | licence déclarée côté source |
| `access` | `live`, `key` ou `static` |
| `reason` | pourquoi l'entrée n'est pas lisible ici (`key`, `static`) |
| `sourceUrl` | adresse publique lue par ATLAS (`live` seulement) |

Trois états, dits une fois :

- **`live`** — l'entrée a un flux public et un lecteur dans
  `src/worldFeeds/readers.mjs`. Elle charge un chiffre réel à la demande.
- **`key`** — la source refuse la lecture sans clé. L'entrée reste listée avec
  la raison observée ; aucun appel réseau n'est fait et aucune couche vide n'est
  créée.
- **`static`** — la source embarque ce jeu de données dans son application, sans
  flux public lisible ici.

## Les routes

| Route | Réponse |
| --- | --- |
| `GET /api/world/catalogue` | le registre complet et ses compteurs, sans réseau |
| `GET /api/world/read?id=<entree>` | une lecture maintenant : `count`, `points`, `readAt`, source, licence |

La route ne joint que les adresses du registre : le navigateur ne choisit jamais
une URL. Un délai de 15 s, un plafond de 8 Mo et un cache court (2 min pour une
couche, 5 min pour un flux) bornent la lecture. Pour les couches d'aéronefs,
six régions sont jointes et fusionnées ; la réponse porte l'échantillon.

Une source qui refuse est rapportée avec son statut observé (`ok:false` et
`reason`), jamais remplacée par un zéro ou une donnée inventée.

## Dans l'application

Le panneau **MONDE EN DIRECT** (`#world-feeds-panel`, rail des couches, onglet
« Couches » sur téléphone) liste les couches et les flux, filtre par nom,
fournisseur ou catégorie, et affiche pour l'entrée choisie : source,
fournisseur, licence, attribution, état, chiffre réel et heure de dernière
lecture.

Choisir une couche `live` active la couche `world-feeds` et dessine ses points.
Choisir un flux lit son compte d'articles. Une entrée `key` ou `static` reste
visible avec sa raison.

## Portée de ce lot

Le registre reprend le catalogue, pas le produit : les 63 types de couches et
1 005 flux sont listés, 6 couches sont lisibles sans clé avec le code d'ATLAS,
4 demandent une clé, 53 sont des jeux embarqués chez la source. Les autres
familles du projet amont (indice pays, maritime, outils MCP, OSINT) viendront
dans les lots suivants, sur les mêmes vues et les mêmes routes.

## Vérifier

```bash
node --test src/worldFeeds/*.test.mjs server/providers/worldFeeds.test.mjs
```
