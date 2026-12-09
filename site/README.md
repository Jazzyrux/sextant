# Site — état réel de Sextant

Page publique, en lecture seule, en français. Elle montre ce qui est déployé aujourd'hui et rien de plus.

## Architecture choisie, et pourquoi

Le dépôt est privé. Une page publique ne peut donc pas lire `api.github.com` sans jeton.
Deux voies étaient possibles :

1. **fichiers générés au moment du build** — il faut alors un hôte statique, et le site reste
   figé entre deux publications ;
2. **une petite fonction serveur** — le jeton reste côté serveur, la page ne parle qu'à `/api/*`.

C'est la **voie 2** qui est retenue. Raison : GitHub Pages est refusé sur ce dépôt privé
(« Your current plan does not support GitHub Pages for this repository »), et la fonction
serveur permet au site de voir une poussée sans attendre une reconstruction.

- `worker.js` : sert la page et deux routes JSON, `/api/sha` et `/api/etat`.
- `public/` : la page, le style et le script de rafraîchissement. Aucun jeton ici.
- `verifier.mjs` : relit le dépôt et reconstruit l'état, sans réseau. C'est le contrôle de CI.
- `essai.mjs` : essai local du Worker avec une fausse API GitHub.
- `sites.manifest.json` : manifeste de publication.

Le jeton GitHub est un **secret du Worker** (`GITHUB_TOKEN`, lecture seule sur ce dépôt).
Il n'apparaît ni dans le HTML, ni dans le JavaScript, ni dans un fichier du dépôt, ni dans l'URL.

## Rafraîchissement

La page demande `/api/sha` toutes les 30 s et au retour sur l'onglet (`visibilitychange`).
Si le sha change, elle recharge `/api/etat` et met à jour l'écran seule, sans clic, en gardant
la position de lecture. Si un appel échoue, elle garde les dernières données et affiche
l'heure du dernier succès.

## Portée

Le site ne lit que : `services/registers/openapi.json`, `data/sources/layers.json`,
`obsidian/` (lecture seule), `chain/` (lecture seule), et l'API Actions pour l'état des workflows.
Il n'écrit rien dans ces dossiers.
