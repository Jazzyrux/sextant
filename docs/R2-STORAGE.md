# Archiver les téléchargements sur Cloudflare R2

Sextant est obligé de télécharger des registres entiers : Companies House, CNPJ,
BRREG, etc. Ils pèsent des centaines de mégaoctets, les portails limitent le
débit, et `.gev/directories/<id>/` ne fait que grossir. Ce document décrit
l’archive S3-compatible qui les sort du disque local : **Cloudflare R2**, choisi
parce que l’egress est gratuit, qu’il n’y a ni durée minimale ni frais de
suppression, et que l’API est S3 + Signature v4 (le signeur existe déjà dans
`services/starnet/agents/adapters/s3.js`).

## Ce qui se passe au téléchargement

```
scripts/directories.mjs download <id>
  → fetch HTTPS, écriture `.part`, renommage
  → manifeste local + import
  → archive R2 : PUT (multipart au-delà de 64 Mio) + manifeste d’objet
  → seulement après confirmation : la copie locale est supprimée
```

L’ordre est fixe : **l’upload d’abord, la suppression ensuite**. Si le bucket
est absent, injoignable, ou si l’upload échoue, le fichier reste sur le disque et
la commande le dit (`archivage impossible — …`). Aucune clé n’est journalisée :
une erreur ne porte que le statut et le code S3.

Un registre déjà archivé est restitué automatiquement avant d’être réutilisé
(`restoreIfArchived`), et à la demande :

```bash
node scripts/directories.mjs restore companieshouse
node scripts/directories.mjs status   # « distant » + clé d’archive
```

Ce que l’archive enregistre dans `.gev/directories/manifest.json` :

```json
{
  "archive": {
    "key": "directories/companieshouse/BasicCompanyData.csv.gz",
    "bucket": "sextant-archives",
    "sha256": "…",
    "bytes": 512000000,
    "parts": 8,
    "uploadedAt": "2026-12-02T…",
    "publicUrl": null
  },
  "local": false,
  "evictedAt": "2026-12-02T…"
}
```

Chaque objet porte aussi une méta S3 `<clé>.manifest.json` (taille, SHA-256,
nombre de parties) : une restitution dont l’empreinte diffère est refusée.

## Créer le bucket et le jeton

1. **Activer R2** sur le compte Cloudflare : tableau de bord → _Storage &
   databases_ → **R2** → _Overview_ → suivre le tunnel de souscription
   (« Add R2 subscription to my account »). La souscription est gratuite à
   l’activation ; la facturation suit l’usage (10 Go et 1 M d’opérations
   classe A inclus par mois).
2. **Créer un bucket privé**, par exemple `sextant-archives`. Ne pas activer
   l’accès public : la restitution passe par une URL signée.
3. **Générer un jeton** : R2 → _Manage API tokens_ → _Create API token_ →
   permission **Object Read & Write**, limitée à ce bucket. Noter l’_Access Key
   ID_ et le _Secret Access Key_ (affiché une seule fois).
4. **Relever l’Account ID** : colonne de droite de la page R2 (32 caractères).

## Variables d’environnement

| Variable               | Rôle                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `R2_ACCOUNT_ID`        | compte Cloudflare ; l’endpoint devient `https://<id>.r2.cloudflarestorage.com`             |
| `R2_ACCESS_KEY_ID`     | _Access Key ID_ du jeton R2                                                                |
| `R2_SECRET_ACCESS_KEY` | _Secret Access Key_ du jeton R2                                                            |
| `R2_BUCKET`            | nom du bucket privé                                                                        |
| `R2_PUBLIC_BASE_URL`   | facultatif ; domaine public d’un bucket ouvert, utilisé seulement pour `archive.publicUrl` |
| `R2_LOCAL_ONLY`        | `1` désactive l’archive même quand les clés existent                                       |
| `R2_KEEP_LOCAL`        | `1` archive sans supprimer la copie locale                                                 |
| `R2_ARCHIVE_PREFIX`    | préfixe d’objet, `directories` par défaut                                                  |

La région SigV4 est `auto` et l’endpoint est construit depuis `R2_ACCOUNT_ID` :
rien d’autre à saisir. Les anciens noms `CLOUDFLARE_R2_*` restent lus en repli.

Deux façons de les poser :

- **ADMIN · CONNEXIONS → Cloudflare R2** : coffre chiffré (AES-256-GCM), valeurs
  write-only, bouton **TESTER** qui fait un `HEAD` de bucket. C’est la voie
  recommandée ; le connecteur est décrit dans
  [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md).
- **`.env`** pour une installation headless (noms ci-dessus, jamais commités).

## Repli local

Sans les quatre variables, ou avec `R2_LOCAL_ONLY=1`, rien ne change : les
registres restent dans `.gev/directories/` et le pipeline fonctionne comme avant.
C’est le comportement par défaut de toute installation existante.

## Archive manuelle et inventaire

Le même client sert hors du pipeline, sans dupliquer de code :

```bash
npm run cloud:archive -- push .gev/directories --prefix directories
npm run cloud:archive -- ls --prefix directories
npm run cloud:archive -- du
npm run cloud:archive -- pull --key directories/companieshouse/BasicCompanyData.csv.gz \
  --out .gev/directories/companieshouse/BasicCompanyData.csv.gz
```

`push` envoie en multipart, écrit le manifeste d’objet et n’écrase pas une
archive identique (HEAD + SHA-256). `pull` vérifie l’empreinte. Les identifiants
viennent du coffre (`--provider cloudflare-r2`, `backblaze-b2` ou `amazon-s3`),
jamais d’un argument.

## Coût

- Stockage : **0,015 $/Go-mois** (0,01 $/Go-mois en _Infrequent Access_, avec
  30 jours minimum). 10 Go gratuits chaque mois.
- **Egress : gratuit**, y compris pour relire un registre ou le servir.
- Opérations : 4,50 $/M classe A (écritures), 0,36 $/M classe B (lectures),
  avec 1 M et 10 M inclus.

Ordre de grandeur : 1 To de registres archivés ≈ **15 $/mois**, sans facture de
sortie ; 500 Go ≈ 7,50 $/mois. Une restitution complète de 1 To coûte 0 $ de
bande passante.

## Vérifier

```bash
node --test \
  services/starnet/agents/adapters/s3.test.mjs \
  services/starnet/agents/adapters/s3-archive.test.mjs \
  services/starnet/agents/downloadArchive.test.mjs
npm run cloud:archive -- --help
```

Les tests couvrent la signature SigV4 (vecteur AWS documenté), l’URL présignée,
l’aller-retour upload → download avec vérification d’empreinte, la déduplication
par HEAD, la suppression locale uniquement après confirmation et le repli local.
