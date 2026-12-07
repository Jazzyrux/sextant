# Connexions administrateur et coffre chiffré

L’écran **ADMIN · CONNEXIONS** est le point d’entrée propriétaire pour brancher
les comptes de l’entreprise et l’encaissement sans mettre les secrets dans
`.env`. Il est servi par l’application elle-même et s’ouvre depuis le bouton en
bas à gauche, ou avec `?admin=connections`. Son onglet **RAPPORT CONSOLIDÉ**
sépare le bulk, le recensement par agents, la couverture du livre et les études
persistées ; voir [CONSOLIDATED-REPORT.md](CONSOLIDATED-REPORT.md). L’onglet
**ÉCOSYSTÈME** lance les agents, montre la base mère, ouvre les connecteurs de
bases et affiche les équipes d’intégration par pays. Le registre MCP est lu par
l’agent ; l’admin ne propose plus d’ajout manuel. Les candidats MCP et sources
sont versés dans [INTEGRATION-ARMY.md](INTEGRATION-ARMY.md).

## Ce que le coffre protège

| Élément                             | Emplacement               | Protection                                         |
| ----------------------------------- | ------------------------- | -------------------------------------------------- |
| Valeurs des connecteurs             | `.gev/connections.sqlite` | AES-256-GCM, une enveloppe par fournisseur         |
| Clé de chiffrement                  | `.gev/connections.key`    | fichier local `0600`, jamais renvoyé par l’API     |
| Noms de champs, dates, dernier test | même base SQLite          | métadonnées lisibles, sans secret                  |
| Secret Stripe, webhook, prix        | coffre                    | lus par le serveur en priorité sur l’environnement |

Le chiffrement utilise les primitives existantes de `server/vectors/crypto.js`.
Le fournisseur est utilisé comme _associated data_ : une enveloppe copiée d’un
fournisseur à un autre ne se déchiffre pas. `.gev/` est ignoré par Git.

**La clé est la pièce maîtresse.** Sauvegardez `.gev/connections.key` avec la
base si vous sauvegardez l’installation. Si la clé est perdue ou remplacée, les
connexions existantes ne peuvent plus être déchiffrées : il faut les révoquer et
les ressaisir. Ne la copiez jamais dans le dépôt, dans `.env` ou dans un message.

## Utiliser l’écran

1. Ouvrir **ADMIN · CONNEXIONS**.
2. Choisir un fournisseur dans la liste ou rechercher son nom.
3. Coller les valeurs demandées, puis **ENREGISTRER**. Elles sont envoyées en
   HTTPS/same-origin et chiffrées immédiatement côté serveur.
4. Pour les fournisseurs qui ont une sonde réelle, **TESTER** vérifie la
   connexion sans jamais renvoyer la valeur testée.
5. **RÉVOQUER** supprime explicitement l’enveloppe et la ligne du coffre. C’est
   la seule façon de retirer une connexion ; un redémarrage ne la supprime pas.

Le navigateur ne reçoit jamais une valeur déjà enregistrée : les champs sont
write-only, les placeholders indiquent seulement « déjà enregistré ». Après une
sauvegarde, le formulaire est vidé.

## Encaissement Stripe

Le bloc **Stripe** accepte :

- la clé secrète (`STRIPE_SECRET_KEY`) ;
- le secret de signature du webhook (`STRIPE_WEBHOOK_SECRET`) ;
- les trois identifiants de prix (`STRIPE_PRICE_SOLO`, `_BUSINESS`, `_SCALE`) ;
- l’origine publique de retour (`GEV_PUBLIC_ORIGIN`).

`stripeConfig()` lit d’abord le coffre, puis les variables d’environnement pour
les installations existantes. Les clés du coffre écrasent donc celles du `.env`
sans qu’il faille redémarrer. Une valeur absente du coffre retombe sur
l’environnement, ce qui permet une migration progressive.

Le webhook reste à créer dans le tableau de bord Stripe avec l’URL
`https://votre-origine/api/billing/webhook`, puis son secret `whsec_…` doit être
collé dans l’écran.

En mode public, `GEV_PUBLIC_ACCESS=1` et l’authentification Basic/TLS restent
nécessaires pour protéger l’application et cet écran. Le coffre ne remplace pas
le gate public ; il protège les identifiants au repos et empêche leur retour
vers le navigateur.

## Connecteurs

Les 72 entrées de `services/starnet/agents/enterpriseConnectors.js` sont disponibles dans
l’écran ; Stripe y est représenté une seule fois, dans le bloc paiement enrichi.
55 ont une sonde de connexion réelle (HTTP, PostgreSQL, MySQL, S3/B2, NetSuite) ;
les 17 autres sont cataloguées et leur adaptateur de synchronisation n’est pas
encore installé. L’écran le dit explicitement et permet quand même d’enregistrer
leurs accès de façon chiffrée.

Les valeurs enregistrées sont injectées dans les sondes du registre plateforme
et dans l’inventaire des sources. Une connexion configurée passe donc de
`needs-config` à `available` sans redémarrage. Cela vérifie l’accès ; cela ne
promet pas encore une synchronisation de tables pour les adaptateurs marqués
`needs-adapter`.

Les connecteurs OAuth attendent un jeton d’accès déjà émis par le fournisseur :
cet écran stocke le jeton, il ne remplace pas le consentement OAuth du
fournisseur. Les valeurs sont tout de même chiffrées et testables.

## Surface MCP (onglet ÉCOSYSTÈME)

La carte **SURFACE MCP** fait du front end un client du serveur MCP du
pipeline, sur la même origine :

- `GET /api/pipeline/mcp` fournit le nom du serveur, **tous** ses outils (nom,
  titre, description), ses ressources et les sources de son registre. La carte
  les liste sans plafond et n’affiche un badge écriture ou lecture que lorsque
  la description de l’outil le dit.
- Le banc d’appel envoie `POST /api/pipeline/mcp` avec `{ tool, arguments }`.
  Les arguments sont validés comme objet JSON avant l’envoi ; la réponse réelle
  (statut, durée, JSON tronqué à 4 000 caractères) est affichée, et une erreur
  serveur est montrée telle quelle.
- **RECONNECTER TOUTES LES SOURCES** poste `{ all: true }` à
  `/api/businesses/sources/census/run`, puis relit l’inventaire global et la
  famille `revit`. La carte n’affiche que les compteurs réellement renvoyés
  (`checked`, `probed`, `entries`, `records`, `ok`, `failed`, `candidatePool`)
  ainsi que le nombre d’entrées Revit/BIM trouvées : un champ absent n’est pas
  remplacé par zéro.

Le serveur MCP du pipeline est un processus séparé. Quand il est éteint, seule
cette carte affiche « serveur MCP du pipeline non joignable » et le reste de
l’onglet continue de fonctionner. Une source sans compte ou sans licence reste
visible avec son statut réel : le recensement ne la compte jamais comme
connectée.

## API et règles d’accès

| Méthode  | Route                             | Effet                                 |
| -------- | --------------------------------- | ------------------------------------- |
| `GET`    | `/api/admin/connections`          | liste des statuts, sans aucune valeur |
| `POST`   | `/api/admin/connections/:id`      | fusionne et chiffre `{ values }`      |
| `POST`   | `/api/admin/connections/:id/test` | sonde le fournisseur, résultat filtré |
| `DELETE` | `/api/admin/connections/:id`      | révoque et supprime                   |

Les écritures passent par le contrôle same-origin existant et un corps JSON
limité à 48 Kio. Le coffre est refusé hors loopback tant que le gate public
authentifié n’est pas actif. `GEV_ADMIN_CONNECTIONS=0` désactive entièrement
l’API et le bouton. Aucun secret n’est journalisé ni renvoyé ; les détails de
test sont filtrés avant stockage.

## Variables de coffre (facultatives)

Ces variables déplacent des **fichiers**, pas des secrets ; les valeurs restent
dans les fichiers :

```bash
GEV_CONNECTIONS_DB=/var/lib/sextant/connections.sqlite
GEV_CONNECTIONS_KEY_FILE=/var/lib/sextant/connections.key
# Pour un coffre géré par un secret manager, la clé peut venir de l’environnement :
# GEV_CONNECTIONS_KEY=<32 octets base64 ou hex — jamais dans un fichier suivi>
```

Par défaut : `.gev/connections.sqlite` et `.gev/connections.key`.

## Vérifier

```bash
node --import=./build/registerVue.js --test \
  server/security/connectionVault.test.mjs \
  server/billing/stripe.test.mjs \
  src/ui/views/adminConnectionsView.test.mjs
npm run build
```
