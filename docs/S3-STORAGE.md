# Archiver les téléchargements sur un S3 (Backblaze B2 par défaut)

Sextant est obligé de télécharger des registres entiers : Companies House, CNPJ,
BRREG, etc. Ils pèsent des centaines de mégaoctets, les portails limitent le
débit, et `.gev/directories/<id>/` ne fait que grossir. Ce document décrit
l’archive S3-compatible qui les sort du disque local. Le backend retenu est
**Backblaze B2** ; Cloudflare R2 et tout endpoint S3 (MinIO, AWS) restent
utilisables avec le même code : la signature est dans
`services/starnet/agents/adapters/s3.js`.

## Pourquoi B2

| Backend                | Stockage           | Sortie                                                     |
| ---------------------- | ------------------ | ---------------------------------------------------------- |
| **Backblaze B2**       | **6,95 $/To/mois** | gratuite jusqu’à **3× le stockage**, puis 0,01 $/Go         |
| Cloudflare R2          | 15 $/To/mois       | gratuite, sans limite                                      |
| MinIO (auto-hébergé)   | ton disque         | ta bande passante, plus l’exploitation d’un serveur        |

B2 coûte **moins de la moitié de R2** au stockage. La sortie gratuite est
bornée (3× le stockage mensuel moyen), ce qui suffit très largement ici : un
registre est téléchargé une fois, relu rarement, et jamais redistribué en masse.
B2 n’a **ni taille minimale de fichier, ni durée minimale de stockage, ni frais
de suppression** — exactement le profil d’une archive qu’on purge.

Sources officielles : <https://www.backblaze.com/cloud-storage/pricing> et
<https://developers.cloudflare.com/r2/pricing/>.

## Ce qui se passe au téléchargement

```
scripts/directories.mjs download <id>
  → fetch HTTPS, écriture `.part`, renommage
  → manifeste local + import
  → archive S3 : PUT (multipart au-delà de 64 Mio) + manifeste d’objet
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

## Créer le bucket B2 et la clé

1. **Créer le compte** : <https://www.backblaze.com/sign-up/cloud-storage?referrer=pricing>
   → la facturation reste à ta charge, elle se règle dans le compte
   (`https://secure.backblaze.com/billing.htm`). Rien n’est souscrit par
   l’agent.
2. **Créer un bucket privé**, par exemple `sextant-archives`, et noter sa
   **région** (elle apparaît dans l’endpoint du bucket, par exemple
   `s3.eu-central-003.backblazeb2.com` → région `eu-central-003`). Laisser
   _Files in Bucket are Private_.
3. **Créer une Application Key** limitée à ce bucket, en lecture/écriture.
   Noter l’_Application Key ID_ et l’_Application Key_ (affichée une seule
   fois). Ne pas utiliser la _Master Application Key_.

## Variables d’environnement

| Variable                | Rôle                                                                 |
| ----------------------- | -------------------------------------------------------------------- |
| `B2_APPLICATION_KEY_ID` | _Application Key ID_                                                 |
| `B2_APPLICATION_KEY`    | _Application Key_ (secrète)                                          |
| `B2_BUCKET`             | nom du bucket privé                                                  |
| `B2_REGION`             | région du bucket, par exemple `eu-central-003`                       |
| `B2_ENDPOINT`           | facultatif ; `https://s3.<région>.backblazeb2.com` est déduit        |
| `S3_ARCHIVE_LOCAL_ONLY` | `1` désactive l’archive même quand les clés existent                 |
| `S3_ARCHIVE_KEEP_LOCAL` | `1` archive sans supprimer la copie locale                           |
| `S3_ARCHIVE_PREFIX`     | préfixe d’objet, `directories` par défaut                            |

Les anciens noms `R2_*` restent lus en repli (Cloudflare R2 : `R2_ACCOUNT_ID`,
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`) ; un bloc générique
`S3_ENDPOINT` + `S3_BUCKET` + `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` cible
n’importe quel S3, y compris un MinIO local.

Deux façons de les poser :

- **ADMIN · CONNEXIONS → Backblaze B2** : coffre chiffré (AES-256-GCM), valeurs
  write-only, bouton **TESTER** qui fait un `HEAD` de bucket. C’est la voie
  recommandée ; voir [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md).
- **`.env`** pour une installation headless (noms ci-dessus, jamais commités).

## Repli local

Sans les quatre variables, ou avec `S3_ARCHIVE_LOCAL_ONLY=1`, rien ne change :
les registres restent dans `.gev/directories/` et le pipeline fonctionne comme
avant. C’est le comportement par défaut de toute installation existante.

## Preuve de bout en bout

La preuve ne se contente pas de mocks : elle écrit un vrai fichier, l’envoie en
Signature v4, déduplique par `HEAD`, supprime le local après confirmation et
restaure les octets. Sur un B2 réel :

```bash
B2_APPLICATION_KEY_ID=… B2_APPLICATION_KEY=… \
B2_BUCKET=sextant-archives B2_REGION=eu-central-003 \
  node scripts/storage-proof.mjs
```

Sans compte, contre un serveur S3 local (`npx s3rver`, aucune donnée ne sort de
la machine) :

```bash
npx s3rver -d .gev/s3rver -a 127.0.0.1 -p 9000 &
S3_ENDPOINT=http://127.0.0.1:9000 S3_REGION=us-east-1 \
S3_BUCKET=sextant-archives \
AWS_ACCESS_KEY_ID=S3RVER AWS_SECRET_ACCESS_KEY=S3RVER \
  node scripts/storage-proof.mjs
```

Sortie attendue (extrait réel) :

```
bucket: bucket créé
OK   upload confirmé
OK   manifeste SHA-256 enregistré — directories/proof/registre-proof.csv
OK   copie locale supprimée après confirmation
OK   restore ramène le fichier
OK   second passage dédupliqué (HEAD, aucun PUT)
  objet directories/proof/registre-proof.csv · 4.0 Ko
  objet directories/proof/registre-proof.csv.manifest.json · 0.3 Ko
proof: toutes les étapes sont vertes.
```

Le script sort en code 0 seulement si chaque étape tient, et n’imprime aucun
secret.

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
viennent du coffre (`--provider backblaze-b2` par défaut, `cloudflare-r2` ou
`amazon-s3`), jamais d’un argument.

## Coût et limites

- **Stockage B2 : 6,95 $/To/mois** (0,0064 $/Go), 10 Go gratuits. 500 Go ≈
  3,48 $/mois ; 1 To ≈ 6,95 $/mois.
- **Sortie** : gratuite jusqu’à 3× le stockage mensuel moyen, puis 0,01 $/Go.
- Transactions : classes A/B/C gratuites ; classe D 0,004 $/10 000 appels
  (2 500 gratuits par jour).
- R2 reste l’alternative à egress illimité si un jour les fichiers doivent être
  servis publiquement en masse.

**Ce que S3 ne fait pas** : un bucket n’est pas une base SQL. Il remplace le
stockage des fichiers téléchargés, pas `census.sqlite` / `business.sqlite`. Les
agents Starnet continuent d’écrire dans SQLite ; S3 évite seulement que des
centaines de mégaoctets de registres vivent sur le disque. Pour supprimer la
contention d’écriture locale entre agents, voir la section « Source de vérité »
de [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md).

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
