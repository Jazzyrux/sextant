# Client seul derrière un Worker (déploiement statique)

Sextant est **une seule application Node** : le serveur Vite porte le client *et*
toutes les routes `/api/*` (flux, fournisseurs, géocodage, données business,
StarNet). Ici, seul le client compilé est publié. C'est un déploiement de
démonstration du front, pas une instance du produit.

| Environnement | URL |
| --- | --- |
| production | https://sextant-application-front-9snb1k.freebuff.site |
| preview | https://sextant-application-front-9snb1k-preview.freebuff.site |

Site : `8d1c4f52-3a7b-4c19-9f2e-5b6a70c8d314` (« Sextant — application (front) »).
Le Worker `worker.js` sert `dist/` et répond `/health` ; `deploy.json` le décrit
(assets `../../dist`, `spa: true`).

## `/api/*` répond 503 par conception

Sans serveur, aucune route API n'existe. Le Worker renvoie donc un JSON explicite
au lieu de laisser le repli SPA servir `index.html` (une réponse HTML à un
`fetch` JSON produisait une erreur d'analyse déguisée) :

```json
{ "error": "This deployment serves the client only; /api routes need the Node server.", "code": "NO_SERVER" }
```

Conséquences visibles : le globe, l'imagerie, les styles, les panneaux, la
palette ⌘K et le shell mobile fonctionnent ; les sources live (ADS-B, AIS,
caméras), les panneaux Business/StarNet, la facturation, le géocodage local, les
clés de fournisseurs, le MCP et le temps réel vocal restent indisponibles. La
console affiche une rafale de 503 au démarrage, c'est attendu.

## Republier

```bash
npm ci
NODE_OPTIONS=--max-old-space-size=2048 npm run build   # écrit dist/ (ignoré par Git)
```

Puis déployer le manifeste `deploy/app-static/deploy.json` sur l'environnement
voulu (outil Sites `sites_deploy`, environnement `preview` ou `production`, avec
un `requestId` neuf à chaque changement). `dist/` doit exister avant l'appel :
les assets sont lus depuis le manifeste, jamais commités.

Pour retirer la publication sans rien supprimer : `sites_set_published` avec
`published: false`. Les fichiers, le Worker et l'URL sont conservés.

## Preuves

`proofs/` contient les captures du déploiement en production :
`desktop-1440.png` (globe 3D + HUD), `desktop-panel.png` (panneau DATA LAYERS
ouvert et utilisable) et `mobile-390.png` (shell mobile). Aucune clé, aucun
secret ne circule par ce déploiement : le Worker ne sert que des fichiers
statiques et une réponse JSON fixe.

## Le produit complet

Il demande un hôte qui exécute Node/Docker : voir `deploy/HETZNER.md` et
`deploy/compose.hetzner.yaml` (application sur `127.0.0.1:4173` derrière Caddy
et HTTPS). Ce déploiement statique ne le remplace pas.
