# Déployer ATLAS sur un hébergeur Docker

Le dépôt contient quatre images. Chacune construit seule, écoute sur la variable
`PORT` que l'hébergeur injecte, et rend `GET /health` avec `ok`, la version du
paquet (`package.json`) et la date de build écrite dans l'image
(`build-info.json`).

| Service | Image | Rôle | Port local | Sonde |
| --- | --- | --- | --- | --- |
| `socle` | `Dockerfile.prod` | le globe construit (`dist/`), ses proxys `/api`, `/health` | 4173 | `/health` |
| `starnet` | `Dockerfile.starnet` | bureaux, armées, intel, registre de plateforme | 4180 | `/health` |
| `pipeline` | `Dockerfile.pipeline` | crawl, journal de lecture, **MCP maison sur `/mcp`** | 4190 | `/health` |
| `registers` | `Dockerfile.registers` | API des registres (11 routes, lecture seule) | 4310 | `/health` |

`registers` est un service à part parce que l'API des registres doit répondre en
ligne : elle ne dépend d'aucun autre service et n'installe aucune dépendance
npm. Le globe fonctionne sans elle.

## Railway, une fois, service par service

Le plan Hobby (5 $/mois) et le déploiement par image Docker suffisent. Un clic
par service, puis les variables.

1. **Projet** — New Project → Deploy from GitHub repo → `Jazzyrux/sextant`,
   branche `main`.
2. **Un service par image** — quatre services dans le même projet. Pour chacun,
   une variable suffit : `RAILWAY_DOCKERFILE_PATH`, avec `Dockerfile.prod`
   (socle), `Dockerfile.starnet`, `Dockerfile.pipeline` ou
   `Dockerfile.registers`. Même valeur dans Settings → Build → Dockerfile Path si
   vous préférez le tableau de bord.
3. **Racine du build** — la racine du dépôt pour les quatre : chaque image a
   besoin des fichiers de la racine (`package.json`, `services/`, `chain/`).
4. **`PORT`** — Railway l'injecte. Ne le posez que là où un autre service doit
   joindre celui-ci par une adresse fixe : `4180` (starnet), `4190` (pipeline),
   `4310` (registers). Chaque image lit `PORT` avant son numéro par défaut.
5. **Sonde** — Settings → Deploy → **Healthcheck Path** : `/health`.
6. **Adresses** — publiez un domaine pour `socle` et pour `pipeline` (le MCP se
   consomme à distance). `starnet` et `registers` peuvent rester privés, joignables
   par le réseau interne : `http://<service>.railway.internal:<PORT>`.

`deploy/railway/` porte un fichier par service : constructeur `DOCKERFILE`, bon
`dockerfilePath`, sonde `/health`, cinq redémarrages. La documentation Railway de
décembre 2026 déprécie la configuration en fichier pour les services neufs ; le
chemin qui marche aujourd'hui est la variable `RAILWAY_DOCKERFILE_PATH` du point
2, et les fichiers JSON disent exactement ce que le tableau de bord demande. Voir
`deploy/railway/README.md`.

## Variables d'environnement exactes

Aucune valeur secrète n'est écrite dans le dépôt : ces noms vivent dans
`.env.example` pour le développement local et dans les variables du service pour
un déploiement.

La référence de nommage est double : **`.env.example`**, le modèle versionné, et
**`SECURITY.md`**, qui dit la portée de chaque clé. Les `process.env.*` du code
tranchent en dernier. Un plan de clés peut vivre hors du dépôt ; il n'est pas la
référence d'ici.

### Clés déjà obtenues

Quatre comptes sont ouverts. Leurs noms exacts sont ci-dessous. Aucune valeur
n'est écrite dans le dépôt, seulement les noms.

| Nom exact | État | Nom lu par le code aujourd'hui |
| --- | --- | --- |
| `NASA_FIRMS_MAP_KEY` | obtenue | `FIRMS_MAP_KEY` (`server/providers/firms.js`) : recopiez la valeur sous ce nom |
| `OPENAQ_API_KEY` | obtenue | aucun : le code ne lit pas encore cette clé |
| `AISSTREAM_API_KEY` | obtenue ; le service ferme le 31 décembre 2026 | `AISSTREAM_API_KEY` |
| `GFW_ACCOUNT_EMAIL` | obtenue | aucun : c'est un compte, pas un secret d'API |

### Toujours

| Variable | Service | Rôle |
| --- | --- | --- |
| `PORT` | les quatre | port d'écoute ; l'hébergeur l'injecte, une valeur fixe le rend prévisible |
| `GEV_STARNET_URL` | `socle`, `pipeline` | adresse de `starnet`, par exemple `http://starnet.railway.internal:4180` |
| `GEV_PIPELINE_URL` | `socle` | adresse de `pipeline` |
| `GEV_HUB_URL` | `socle` | adresse de `registers` (sonde `/health` et `/etat`) ; facultatif |
| `GEV_ALLOWED_HOSTS` | `socle` | le domaine public du socle, sinon l'application refuse l'en-tête `Host` inconnu. À défaut, `PUBLIC_HOSTNAME` fait le même travail (`services/web/config.mjs`) |

### Pour le MCP en ligne

| Variable | Service | Rôle |
| --- | --- | --- |
| `GEV_PIPELINE_SECRET` | `pipeline` | le secret de l'en-tête `x-sextant-secret`. Absent : `POST /mcp` répond `503`. Présent : `401` sans le bon en-tête |

La génération se fait sur votre machine, jamais dans le dépôt :

```sh
openssl rand -hex 32
```

Le même serveur reste joignable en local par `node mcp/sextant-3d/server.mjs`
(stdio), sans secret et sans réseau.

### Facultatives

Les clés de fournisseurs sont toutes facultatives : sans elles, le panneau
concerne nomme la clé manquante au lieu d'inventer une donnée. Noms et portée
dans `.env.example`.

| Variable | Portée |
| --- | --- |
| `GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN`, `MAPILLARY_CLIENT_TOKEN` | **exposées au navigateur** : elles entrent dans `dist/`. Restreignez-les par référent |
| `OPENAI_API_KEY`, `GEMINI_API_KEY` | serveur seulement (voix, chat) |
| `FIRMS_MAP_KEY`, `AISSTREAM_API_KEY`, `TOMTOM_API_KEY`, `LIVEUAMAP_API_KEY`, `WORLDNEWSAPI_KEY` | serveur seulement |
| `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | serveur seulement |
| `GEV_DATA_KEY` ou `GEV_DATA_KEY_FILE` | clé AES-256-GCM des bases locales, jamais commitée |

## Stockage

Le volume de Railway fait **5 Go**. Il ne porte **que le code et les index**,
jamais les données.

| Étage | Volume | Où il vit |
| --- | --- | --- |
| index et vectoriel dérivé, monde | ~10 To | stockage objet, hors hébergeur |
| caches d'imagerie | ~100 To | stockage objet, hors hébergeur |
| haute fidélité (LiDAR brut, ortho pleine résolution) | au pétaoctet | ni hébergeur ni volume : à la source |

Ce que porte le volume de 5 Go :

- le code déployé et les fichiers qu'il lit au démarrage (`chain/`,
  `data/qualification/`, `public/data/layers/`) ;
- les index et les relevés légers, ceux qui tiennent dans quelques gigaoctets ;
- `.gev/` : l'état des agents et le journal de lecture.

Ce qu'il ne porte jamais :

- **les données lourdes** — archives de sources, bases consolidées, exports. Elles
  vont dans un stockage objet hors hébergeur, et le code les lit par URL. Il ne
  les embarque pas dans son conteneur.
- **l'imagerie** — orthophotographies et LiDAR se lisent **à la volée sur les flux
  IGN**. Une pyramide d'ortho ne tient pas dans 5 Go, et une copie locale
  périmerait plus vite qu'elle ne servirait.

La règle qui suit : un service lit un index, puis la source. Il ne télécharge
jamais un jeu complet dans son conteneur.

## Vérifier en ligne

```sh
curl -sS https://<socle>/health
curl -sS https://<starnet>/health
curl -sS https://<pipeline>/health
curl -sS https://<registers>/health
```

Chaque réponse porte `"ok": true`, `"version"` (la version du paquet) et
`"build": { "builtAt": ..., "commit": ... }`. Un `builtAt` à `null` veut dire que
l'image n'a pas été construite par les Dockerfiles de ce dépôt.

Puis un appel réel par service :

```sh
# un registre
curl -sS "https://<registers>/v1/jurisdictions/AO" | head -20

# une route du pipeline
curl -sS "https://<pipeline>/api/pipeline/status" | head -20

# le MCP maison : la page de description, puis un outil
curl -sS "https://<pipeline>/mcp"
curl -sS "https://<pipeline>/mcp" \
  -H "x-sextant-secret: $GEV_PIPELINE_SECRET" \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"coffre_contexte","arguments":{}}}'
```

## En local, avec Docker

```sh
docker build -f Dockerfile.prod      -t sextant-socle     .
docker build -f Dockerfile.starnet   -t sextant-starnet   .
docker build -f Dockerfile.pipeline  -t sextant-pipeline .
docker build -f Dockerfile.registers -t sextant-registers .

docker run --rm -p 4173:4173 sextant-socle
docker run --rm -p 4180:4180 sextant-starnet
docker run --rm -p 4190:4190 -e GEV_PIPELINE_SECRET=... sextant-pipeline
docker run --rm -p 4310:4310 sextant-registers
```

Sans Docker, les mêmes images se lancent par Node, sur le port attendu :

```sh
PORT=4173 node services/web/server.mjs     # après npm ci et npm run build
PORT=4180 node services/starnet/server.mjs
PORT=4190 GEV_PIPELINE_SECRET=... node services/pipeline/server.mjs
PORT=4310 node services/registers/server.mjs
```

## Ce qui reste à faire

- Le déploiement lui-même demande un compte Railway et un clic par service : il
  n'est pas fait ici.
- `socle` construit le front (`npm ci`, `vite build`) : comptez plusieurs minutes
  au premier build.
- `starnet` et `pipeline` gardent leur état sous `.gev/`. Sur un hébergeur sans
  volume, chaque redéploiement repart d'un état vide. Attachez le volume au
  service et n'y mettez que du code, des index et `.gev/` : voir `## Stockage`.
