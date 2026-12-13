# Railway — un fichier par service

Un dépôt, quatre images. Railway construit **une** image par service, et chaque
service doit donc savoir quel Dockerfile prendre. Les quatre fichiers de ce
dossier portent cette différence ; le reste (constructeur `DOCKERFILE`, sonde
`/health`, redémarrage sur échec) est commun.

| Fichier | Image | Variable à poser sur le service |
| --- | --- | --- |
| `socle.json` | `Dockerfile.prod` | `RAILWAY_DOCKERFILE_PATH=Dockerfile.prod` |
| `starnet.json` | `Dockerfile.starnet` | `RAILWAY_DOCKERFILE_PATH=Dockerfile.starnet` |
| `pipeline.json` | `Dockerfile.pipeline` | `RAILWAY_DOCKERFILE_PATH=Dockerfile.pipeline` |
| `registers.json` | `Dockerfile.registers` | `RAILWAY_DOCKERFILE_PATH=Dockerfile.registers` |

## Comment Railway les lit

La documentation Railway de décembre 2026 dit deux choses :

- le fichier `railway.json` posé à la racine d'un service est encore lu, mais la
  configuration en fichier est **dépréciée** et fermée aux services neufs
  (fin 2027 pour les services existants) ;
- le chemin d'un Dockerfile non standard se donne par la variable de service
  `RAILWAY_DOCKERFILE_PATH`, et par Settings → Build → Dockerfile Path dans le
  tableau de bord.

Le chemin qui marche aujourd'hui pour un projet neuf est donc la variable
`RAILWAY_DOCKERFILE_PATH` (colonne de droite du tableau). Les fichiers JSON de ce
dossier restent la description exacte de ce qu'un service doit avoir si vous
utilisez la configuration en fichier : constructeur `DOCKERFILE`, sonde
`/health`, cinq redémarrages. Ils ne mentent sur rien : chaque valeur y est celle
que le tableau de bord demande.

Aucun de ces fichiers ne contient de secret. Les clés sont des variables de
service, décrites dans [docs/DEPLOIEMENT.md](../../docs/DEPLOIEMENT.md).
