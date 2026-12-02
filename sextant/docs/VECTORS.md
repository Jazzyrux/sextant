# Stockage vectoriel et chiffrement local

Ce checkout ajoute un **vector store SQLite local** avec embeddings et un
chiffrement **AES-256-GCM** des payloads au repos. Il ne transforme pas les
bases SQLite existantes en bases chiffrées page par page : SQLite standard ne
fournit pas ce codec. La section « Limite SQLCipher » plus bas décrit ce qui est
réellement garanti et ce qui reste à faire.

## État réel

- Provider par défaut : `hash`, **lexical et hors ligne**. Ce n’est pas un
  embedding neuronal ; le statut renvoie `semantic: false`, `offline: true`.
- Provider optionnel : `openai`, via un endpoint `/embeddings`
  OpenAI-compatible. Sans `GEV_EMBEDDINGS_API_KEY` (ou `OPENAI_API_KEY`), il
  refuse de s’exécuter ; aucune clé n’est inventée.
- Base : `.gev/vectors.sqlite`, créée à la première utilisation.
- Clé : `GEV_DATA_KEY` (32 octets en base64 ou hex) ou `.gev/data.key`
  (base64, permissions `0600`). Le fichier est créé au premier usage.
- Aucun vecteur n’est préchargé : la base est vide tant qu’aucun document n’est
  indexé.

## API locale

Les écritures et recherches passent par le garde same-site habituel. Le statut
est en lecture seule et ne demande pas de clé.

```bash
curl -s localhost:3001/api/vectors/status
```

```bash
curl -s localhost:3001/api/vectors/index \
  -H 'Content-Type: application/json' \
  -d '{
    "source": "company",
    "sourceId": "no-123",
    "title": "Grossiste Oslo",
    "text": "Grossiste alimentaire à Oslo",
    "metadata": { "city": "Oslo" }
  }'
```

```bash
curl -s localhost:3001/api/vectors/search \
  -H 'Content-Type: application/json' \
  -d '{ "query": "grossiste Oslo", "limit": 5 }'
```

Réponse d’indexation : `{ "document": { "id", "source", "sourceId", "title",
"dimensions", "provider", "model" } }`.

Réponse de recherche : `{ "query", "provider", "model", "results": [...] }` avec
`score` cosinus. Avec le provider `hash`, le score mesure un recouvrement
lexical, pas une proximité sémantique.

Options de recherche : `source` pour restreindre un bucket, `limit` plafonné à 50. Le texte indexé est limité à 100 000 caractères et l’entrée d’embedding à
20 000 caractères.

## Chiffrement au repos

Chaque payload contient le titre, le `sourceId`, le texte, les métadonnées et le
vecteur, sérialisés en JSON puis chiffrés en une enveloppe
`GVE1 | IV | tag | ciphertext`. L’id de ligne sert d’_associated data_ : une
enveloppe copiée sur une autre ligne échoue à l’authentification.

Restent en clair dans `vectors.sqlite` : l’id de ligne, le bucket `source`, la
dimension et les horodatages. Les valeurs métier, les textes et les vecteurs
sont chiffrés. Le journal WAL peut contenir les mêmes métadonnées et les enveloppes chiffrées, jamais les textes ou vecteurs en clair.

**Perdre la clé rend les payloads irrécupérables.** Sauvegardez
`.gev/data.key` séparément si la base doit survivre à la perte de ce checkout.
La clé ne doit jamais être commitée, collée dans le chat ou exposée par l’API.
`.gev/` est déjà ignoré par Git.

## Limite SQLCipher

Les huit bases historiques (`.gev/*.sqlite`) restent ouvertes par
`node:sqlite` en SQLite standard. `PRAGMA cipher_version` ne renvoie rien :
SQLCipher n’est pas compilé dans ce runtime, et il n’existe pas de codec natif
installé. Je ne peux donc pas les chiffrer **en place** sans remplacer le
driver SQLite ou ajouter un VFS chiffré.

Ce qui est fourni à la place est un **snapshot cohérent chiffré** de chaque
base, produit pendant que la base peut rester ouverte :

```bash
npm run db:encrypt-snapshots
# écrit .gev/encrypted/<nom>.sqlite.enc, permissions 0600
```

Le script utilise `VACUUM INTO` dans un fichier temporaire privé, chiffre ce
snapshot avec la même clé AES-256-GCM, puis supprime le temporaire. Il ne
modifie jamais l’original. Restauration explicite :

```bash
npm run db:restore-snapshot -- .gev/encrypted/business-norway.sqlite.enc /tmp/business-restored.sqlite
```

Un snapshot n’est pas un chiffrement transparent : tant que le driver SQLite
standard ouvre les fichiers historiques, ces fichiers restent en clair sur
disque. Pour un chiffrement au repos de bout en bout, il faut un build SQLCipher
(ou un VFS chiffré) et une migration des huit bases ; ce n’est pas revendiqué
ici.

## Configuration

```dotenv
# hash (défaut, lexical, hors ligne) ou openai
GEV_EMBEDDINGS_PROVIDER=hash
GEV_EMBEDDINGS_MODEL=text-embedding-3-small
GEV_EMBEDDINGS_BASE_URL=https://api.openai.com/v1
# GEV_EMBEDDINGS_API_KEY=...
# GEV_DATA_KEY=...            # 32 octets base64 ou hex ; préférer le fichier
GEV_DATA_KEY_FILE=.gev/data.key
GEV_VECTOR_DB=.gev/vectors.sqlite
GEV_EMBEDDINGS_DIM=384
```

Avec `GEV_EMBEDDINGS_PROVIDER=openai`, chaque indexation et chaque recherche
consomme un appel facturé au fournisseur. Le provider `hash` ne fait aucun appel
réseau.

## Tests

```bash
node --test server/vectors/*.test.mjs
```

Les tests couvrent la création de clé `0600`, l’authentification AES-GCM, le
rejet d’un ciphertext modifié, les embeddings déterministes, l’appel OpenAI
mocké, l’absence de texte en clair dans la base, la réouverture avec la même
clé et le snapshot/restauration SQLite.
