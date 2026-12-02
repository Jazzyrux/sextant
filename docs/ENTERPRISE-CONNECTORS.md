# Connecteurs pour les systèmes d’entreprise

Ce catalogue prépare **73 connecteurs** vers les outils où vivent réellement
les données d’une entreprise : CRM, ERP et finance, commerce, entrepôts et bases
de données, tableurs, support, marketing, gestion de projet, communication,
CDP/ELT et stockage objet. CRM (9) · Finance (8) · Bases de données (8) · Commerce (6) · Entrepôts (5) · Tableurs (5) · Stockage (6) · Support (5) · Projets (5) · ERP (4) · Marketing (4) · ELT (3) · Communication (2) · Productivité (1) · CDP (1).

## Brancher les comptes depuis l’administration

Le moyen recommandé n’est plus le `.env` : le bouton **ADMIN · CONNEXIONS**
ouvre un coffre local chiffré (AES-256-GCM), accessible au propriétaire, où
chaque connecteur reçoit ses champs. Les valeurs ne sont jamais renvoyées au
navigateur, restent après un redémarrage et ne disparaissent que sur une
révocation explicite. Voir [ADMIN-CONNECTIONS.md](ADMIN-CONNECTIONS.md).

Les variables ci-dessous restent les **noms** attendus et le chemin de secours
pour les installations headless : le coffre est prioritaire, l’environnement
est le repli. Les sondes du registre plateforme lisent le coffre, donc un
connecteur configuré dans l’écran passe `available` sans redémarrer.

## État réel dans ce checkout

Sans variable renseignée, l’inventaire renvoie **73 entrées, 0 `ready`,
73 `needs-config`**. Deux familles doivent rester distinctes :

- **56 connecteurs ont une sonde de connexion réelle** : 50 sondes HTTP, plus
  PostgreSQL et MySQL via leur driver, S3, R2 et B2 via SigV4 et NetSuite via OAuth 1.0a.
  Ils peuvent passer `ready` lorsque toutes leurs variables sont présentes ; la
  sonde ne fait qu’un appel de santé en lecture seule et ne synchronise aucune
  donnée.
- **17 connecteurs n’ont pas de sonde** : ils restent `needs-adapter` même avec
  leurs variables, car il manque un driver SQL, un échange OAuth, une signature
  AWS ou un protocole XML/JSON-RPC.

Aucun connecteur enterprise n’est synchronisé dans ce checkout. Les 73 sont
catalogués et visibles ; par défaut aucun ne possède de credentials. Ceux qui
sont enregistrés dans le coffre admin possèdent des accès chiffrés et peuvent
être sondés, mais la synchronisation de données reste à faire pour les 17
adaptateurs incomplets.

Vérification :

```bash
curl -s 'localhost:3001/api/businesses/sources/inventory?family=enterprise'
# entries.length = 72, counts.enterpriseOperational = 55
```

### Vérifier les URL de documentation externe

Le registre porte une URL de documentation par connecteur. Ce contrôle réseau
sonde les 72 URL, suit les redirections et échoue si une page finale ne répond
plus en 2xx/3xx :

```bash
npm run check:connector-docs
npm run --silent check:connector-docs -- --json
```

Le contrôle n’est pas dans la suite unitaire par défaut : il dépend des sites
externes et doit être lancé manuellement ou depuis une tâche planifiée.

## OAuth et identifiants

L’application ne fournit **aucune route de callback OAuth et aucun refresh de
jeton**. Les connecteurs qui déclarent `oauth2-access-token` attendent donc un
jeton **déjà émis** par la console du fournisseur : le remplacement d’un jeton
expiré est manuel. Les noms de champs exacts de chaque connecteur restent dans
le tableau ci-dessous ; ils se collent dans l’écran admin ou, en headless, dans
l’environnement.

### Jetons OAuth2 délégués (16)

`oauth2-access-token` — jeton d’accès déjà émis : Salesforce, Zoho CRM,
Microsoft Dynamics 365, SAP S/4HANA, QuickBooks Online, Xero, Google BigQuery,
Firebase / Firestore, Google Sheets, Microsoft Excel / OneDrive, SharePoint,
Google Drive, Help Scout, Microsoft Teams, Google Cloud Storage, Dropbox.

### OAuth2 client credentials (2)

`oauth2-client-credentials` — l’échange client → jeton n’est pas implémenté :
Microsoft Dynamics 365 Business Central et Zuora ont besoin d’un adaptateur en
plus de `CLIENT_ID` / `CLIENT_SECRET`.

### OAuth1 (1)

`oauth1-token` — Oracle NetSuite exige `CONSUMER_KEY`, `CONSUMER_SECRET`,
`TOKEN_ID` et `TOKEN_SECRET` ; la signature HMAC-SHA256 est maintenant
implémentée dans `services/starnet/agents/adapters/netsuite.js`. Le jeton reste un jeton
déjà émis : aucun flux de renouvellement n’est fourni.

### Les 17 connecteurs sans sonde

Odoo, Business Central, Sage Intacct, Zuora, Tiime, Squarespace, Microsoft SQL
Server, Oracle Database, MongoDB, Snowflake, Amazon Redshift, Supabase,
Firebase / Firestore, DuckDB, Braze, Customer.io et Segment.

Ils ne doivent pas être présentés comme branchés : selon le cas, il manque un
driver (`mssql`, `oracledb`, `mongodb`, `snowflake-sdk`, `duckdb`…), un
adaptateur OAuth, ou un client XML/JSON-RPC.

PostgreSQL (`pg`), MySQL / MariaDB (`mysql2`), Amazon S3, Backblaze B2 et
Cloudflare R2 (SigV4) et Oracle NetSuite (OAuth 1.0a) disposent désormais d’une
sonde de connexion réelle ;
cela ne signifie pas que leurs tables, objets ou enregistrements sont
synchronisés.

## Ce qui est prêt, et ce qui ne l’est pas

| État            | Signification                                                                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ready`         | toutes les variables sont présentes et une sonde de connexion en lecture seule peut vérifier le fournisseur                |
| `needs-config`  | un ou plusieurs champs requis manquent (coffre ou environnement) ; aucune requête n’est envoyée                            |
| `needs-adapter` | le descripteur et les variables existent, mais il faut encore installer un adaptateur (driver SQL, OAuth, SigV4, XML-RPC…) |

**56 connecteurs ont une sonde de connexion réelle** ;
**17 sont des descripteurs préparés** qui ne prétendent pas lire
les données tant que leur adaptateur n’est pas installé. Aucun connecteur ne
contient de valeur secrète, et une entrée sans identifiants reste visible avec
le statut `needs-config`.

Les OAuth complexes restants (SAP, Dynamics, Zuora, Business Central), les
drivers SQL restants (SQL Server, Oracle, MongoDB, Redshift, DuckDB) et les
clients XML/JSON-RPC sont volontairement séparés : une sonde de connexion ne
prouve pas qu’un schéma est lisible, et un jeton absent ne doit pas être simulé.
Les sondes PostgreSQL/MySQL exécutent uniquement `SELECT 1`, S3 et R2 un `HEAD`
de bucket et NetSuite une lecture d’un client ; ces opérations ne synchronisent
rien.

Une clé ou un jeton absent ne rend jamais un connecteur `ready` ; il reste
visible avec `needs-config` et la liste exacte de ses variables manquantes.

## API

```bash
# Catalogue complet, avec état de configuration et domaines lisibles
curl -s localhost:3001/api/businesses/sources/inventory?family=enterprise

# Santé des connecteurs configurés (les autres sont skippés, pas inventés)
curl -s 'localhost:3001/api/platform/connectors?refresh=1'

# Le catalogue d’extensions complet
curl -s localhost:3001/api/platform/catalog?kind=connector
```

Les routes de lecture sont sans secret. Les contrôles qui modifient l’état
passent par le contrôle same-origin habituel.

## Variables

Chaque ligne du tableau donne les noms exacts des champs. Ils se collent dans
**ADMIN · CONNEXIONS** (coffre chiffré) ou, pour une installation headless,
dans `.env` / les secrets de l’hébergeur. Ils ne doivent jamais être commités,
affichés dans le chat ou renvoyés au navigateur.
Une variable d’accès OAuth est un jeton **déjà émis** : le flux de rafraîchissement
reste un adaptateur à installer, sauf mention contraire.

## Tableau

<!-- Table générée depuis server/agents/enterpriseConnectors.js. Ne pas éditer à la main ; lancer npm run connectors:docs. -->

| Connecteur                              | Catégorie        | Auth                      | Adaptateur | Variables                                                                                                                                         |
| --------------------------------------- | ---------------- | ------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Salesforce                              | CRM              | oauth2-access-token       | http       | `SALESFORCE_INSTANCE_URL`<br>`SALESFORCE_ACCESS_TOKEN`                                                                                            |
| HubSpot                                 | CRM              | private-app-token         | http       | `HUBSPOT_PRIVATE_APP_TOKEN`                                                                                                                       |
| Pipedrive                               | CRM              | api-token                 | http       | `PIPEDRIVE_API_TOKEN`                                                                                                                             |
| Zoho CRM                                | CRM              | oauth2-access-token       | http       | `ZOHO_API_DOMAIN`<br>`ZOHO_ACCESS_TOKEN`                                                                                                          |
| Microsoft Dynamics 365                  | CRM              | oauth2-access-token       | http       | `DYNAMICS_RESOURCE_URL`<br>`DYNAMICS_ACCESS_TOKEN`                                                                                                |
| Freshsales                              | CRM              | api-key                   | http       | `FRESHSALES_DOMAIN`<br>`FRESHSALES_API_KEY`                                                                                                       |
| Copper CRM                              | CRM              | api-key                   | http       | `COPPER_API_KEY`<br>`COPPER_EMAIL`                                                                                                                |
| Close                                   | CRM              | api-key                   | http       | `CLOSE_API_KEY`                                                                                                                                   |
| Attio                                   | CRM              | api-key                   | http       | `ATTIO_API_KEY`                                                                                                                                   |
| SAP S/4HANA                             | ERP              | oauth2-access-token       | http       | `SAP_BASE_URL`<br>`SAP_ACCESS_TOKEN`                                                                                                              |
| Oracle NetSuite                         | ERP              | oauth1-token              | oauth      | `NETSUITE_ACCOUNT_ID`<br>`NETSUITE_CONSUMER_KEY`<br>`NETSUITE_CONSUMER_SECRET`<br>`NETSUITE_TOKEN_ID`<br>`NETSUITE_TOKEN_SECRET`                  |
| Odoo                                    | ERP              | api-key                   | json-rpc   | `ODOO_URL`<br>`ODOO_DB`<br>`ODOO_LOGIN`<br>`ODOO_API_KEY`                                                                                         |
| Microsoft Dynamics 365 Business Central | ERP              | oauth2-client-credentials | oauth      | `BC_TENANT_ID`<br>`BC_CLIENT_ID`<br>`BC_CLIENT_SECRET`<br>`BC_ENVIRONMENT`<br>`BC_COMPANY_ID`                                                     |
| Sage Intacct                            | Finance          | xml-gateway               | xml        | `SAGE_INTACCT_SENDER_ID`<br>`SAGE_INTACCT_SENDER_PASSWORD`<br>`SAGE_INTACCT_COMPANY_ID`<br>`SAGE_INTACCT_USER_ID`<br>`SAGE_INTACCT_USER_PASSWORD` |
| QuickBooks Online                       | Finance          | oauth2-access-token       | http       | `QUICKBOOKS_ACCESS_TOKEN`<br>`QUICKBOOKS_REALM_ID`                                                                                                |
| Xero                                    | Finance          | oauth2-access-token       | http       | `XERO_ACCESS_TOKEN`<br>`XERO_TENANT_ID`                                                                                                           |
| Stripe                                  | Finance          | secret-key                | http       | `STRIPE_SECRET_KEY`                                                                                                                               |
| Chargebee                               | Finance          | basic-api-key             | http       | `CHARGEBEE_SITE`<br>`CHARGEBEE_API_KEY`                                                                                                           |
| Zuora                                   | Finance          | oauth2-client-credentials | oauth      | `ZUORA_BASE_URL`<br>`ZUORA_CLIENT_ID`<br>`ZUORA_CLIENT_SECRET`                                                                                    |
| Pennylane                               | Finance          | api-token                 | http       | `PENNYLANE_API_TOKEN`<br>`PENNYLANE_COMPANY_ID`                                                                                                   |
| Tiime                                   | Finance          | api-token                 | http       | `TIIME_API_TOKEN`                                                                                                                                 |
| Shopify                                 | Commerce         | admin-api-token           | http       | `SHOPIFY_STORE_DOMAIN`<br>`SHOPIFY_ADMIN_TOKEN`                                                                                                   |
| WooCommerce                             | Commerce         | consumer-key-secret       | http       | `WOOCOMMERCE_URL`<br>`WOOCOMMERCE_CONSUMER_KEY`<br>`WOOCOMMERCE_CONSUMER_SECRET`                                                                  |
| BigCommerce                             | Commerce         | access-token              | http       | `BIGCOMMERCE_STORE_HASH`<br>`BIGCOMMERCE_ACCESS_TOKEN`                                                                                            |
| Adobe Commerce / Magento                | Commerce         | bearer-token              | http       | `MAGENTO_BASE_URL`<br>`MAGENTO_ACCESS_TOKEN`                                                                                                      |
| PrestaShop                              | Commerce         | api-key                   | http       | `PRESTASHOP_URL`<br>`PRESTASHOP_API_KEY`                                                                                                          |
| Squarespace Commerce                    | Commerce         | api-key                   | http       | `SQUARESPACE_API_KEY`                                                                                                                             |
| PostgreSQL                              | Bases de données | dsn                       | driver     | `POSTGRES_URL`                                                                                                                                    |
| MySQL / MariaDB                         | Bases de données | dsn                       | driver     | `MYSQL_URL`                                                                                                                                       |
| Microsoft SQL Server                    | Bases de données | dsn                       | driver     | `MSSQL_URL`                                                                                                                                       |
| Oracle Database                         | Bases de données | dsn                       | driver     | `ORACLE_CONNECT_STRING`<br>`ORACLE_USER`<br>`ORACLE_PASSWORD`                                                                                     |
| MongoDB                                 | Bases de données | dsn                       | driver     | `MONGODB_URI`                                                                                                                                     |
| Snowflake                               | Entrepôts        | bearer-token              | http       | `SNOWFLAKE_ACCOUNT`<br>`SNOWFLAKE_TOKEN`                                                                                                          |
| Google BigQuery                         | Entrepôts        | oauth2-access-token       | http       | `BIGQUERY_PROJECT_ID`<br>`GOOGLE_ACCESS_TOKEN`                                                                                                    |
| Amazon Redshift                         | Entrepôts        | dsn                       | driver     | `REDSHIFT_URL`                                                                                                                                    |
| Databricks                              | Entrepôts        | personal-access-token     | http       | `DATABRICKS_HOST`<br>`DATABRICKS_TOKEN`                                                                                                           |
| Supabase                                | Bases de données | service-role-key          | http       | `SUPABASE_URL`<br>`SUPABASE_SERVICE_ROLE_KEY`                                                                                                     |
| Firebase / Firestore                    | Bases de données | oauth2-access-token       | http       | `FIREBASE_PROJECT_ID`<br>`GOOGLE_ACCESS_TOKEN`                                                                                                    |
| ClickHouse                              | Entrepôts        | basic                     | http       | `CLICKHOUSE_URL`<br>`CLICKHOUSE_USER`<br>`CLICKHOUSE_PASSWORD`                                                                                    |
| DuckDB                                  | Bases de données | file-path                 | driver     | `DUCKDB_PATH`                                                                                                                                     |
| Google Sheets                           | Tableurs         | oauth2-access-token       | http       | `GOOGLE_SHEETS_ID`<br>`GOOGLE_ACCESS_TOKEN`                                                                                                       |
| Airtable                                | Tableurs         | personal-access-token     | http       | `AIRTABLE_TOKEN`                                                                                                                                  |
| Notion                                  | Tableurs         | integration-token         | http       | `NOTION_TOKEN`                                                                                                                                    |
| Smartsheet                              | Tableurs         | access-token              | http       | `SMARTSHEET_TOKEN`                                                                                                                                |
| Microsoft Excel / OneDrive              | Tableurs         | oauth2-access-token       | http       | `MICROSOFT_ACCESS_TOKEN`<br>`EXCEL_DRIVE_ITEM_ID`                                                                                                 |
| SharePoint                              | Productivité     | oauth2-access-token       | http       | `MICROSOFT_ACCESS_TOKEN`<br>`SHAREPOINT_SITE_ID`                                                                                                  |
| Google Drive                            | Stockage         | oauth2-access-token       | http       | `GOOGLE_ACCESS_TOKEN`                                                                                                                             |
| Zendesk                                 | Support          | basic-api-token           | http       | `ZENDESK_SUBDOMAIN`<br>`ZENDESK_EMAIL`<br>`ZENDESK_API_TOKEN`                                                                                     |
| Intercom                                | Support          | access-token              | http       | `INTERCOM_ACCESS_TOKEN`                                                                                                                           |
| Freshdesk                               | Support          | basic-api-key             | http       | `FRESHDESK_DOMAIN`<br>`FRESHDESK_API_KEY`                                                                                                         |
| Front                                   | Support          | api-token                 | http       | `FRONT_API_TOKEN`                                                                                                                                 |
| Help Scout                              | Support          | oauth2-access-token       | http       | `HELPSCOUT_ACCESS_TOKEN`                                                                                                                          |
| Jira                                    | Projets          | basic-api-token           | http       | `JIRA_SITE`<br>`JIRA_EMAIL`<br>`JIRA_API_TOKEN`                                                                                                   |
| Asana                                   | Projets          | pat                       | http       | `ASANA_ACCESS_TOKEN`                                                                                                                              |
| monday.com                              | Projets          | api-token                 | http       | `MONDAY_API_TOKEN`                                                                                                                                |
| Trello                                  | Projets          | key-token                 | http       | `TRELLO_KEY`<br>`TRELLO_TOKEN`                                                                                                                    |
| Linear                                  | Projets          | api-key                   | http       | `LINEAR_API_KEY`                                                                                                                                  |
| Klaviyo                                 | Marketing        | private-api-key           | http       | `KLAVIYO_API_KEY`                                                                                                                                 |
| Mailchimp                               | Marketing        | api-key                   | http       | `MAILCHIMP_API_KEY`<br>`MAILCHIMP_SERVER_PREFIX`                                                                                                  |
| Braze                                   | Marketing        | api-key                   | http       | `BRAZE_API_KEY`<br>`BRAZE_REST_ENDPOINT`                                                                                                          |
| Customer.io                             | Marketing        | app-api-key               | http       | `CUSTOMERIO_API_KEY`                                                                                                                              |
| Slack                                   | Communication    | bot-token                 | http       | `SLACK_BOT_TOKEN`                                                                                                                                 |
| Microsoft Teams                         | Communication    | oauth2-access-token       | http       | `MICROSOFT_ACCESS_TOKEN`                                                                                                                          |
| Segment                                 | CDP              | api-token                 | http       | `SEGMENT_PUBLIC_API_TOKEN`                                                                                                                        |
| Fivetran                                | ELT              | basic                     | http       | `FIVETRAN_API_KEY`<br>`FIVETRAN_API_SECRET`                                                                                                       |
| Airbyte                                 | ELT              | api-token                 | http       | `AIRBYTE_URL`<br>`AIRBYTE_API_TOKEN`                                                                                                              |
| dbt Cloud                               | ELT              | api-token                 | http       | `DBT_CLOUD_API_TOKEN`<br>`DBT_CLOUD_ACCOUNT_ID`                                                                                                   |
| Amazon S3                               | Stockage         | aws-signature-v4          | aws        | `AWS_ACCESS_KEY_ID`<br>`AWS_SECRET_ACCESS_KEY`<br>`AWS_REGION`<br>`S3_BUCKET`                                                                     |
| Backblaze B2                            | Stockage         | aws-signature-v4          | aws        | `AWS_ACCESS_KEY_ID`<br>`AWS_SECRET_ACCESS_KEY`<br>`AWS_REGION`<br>`S3_BUCKET`<br>`S3_ENDPOINT`                                                    |
| Cloudflare R2                           | Stockage         | aws-signature-v4          | aws        | `R2_ACCOUNT_ID`<br>`R2_ACCESS_KEY_ID`<br>`R2_SECRET_ACCESS_KEY`<br>`R2_BUCKET`                                                                    |
| Google Cloud Storage                    | Stockage         | oauth2-access-token       | http       | `GOOGLE_ACCESS_TOKEN`<br>`GCS_BUCKET`                                                                                                             |
| Azure Blob Storage                      | Stockage         | sas-token                 | http       | `AZURE_STORAGE_ACCOUNT`<br>`AZURE_STORAGE_SAS_TOKEN`<br>`AZURE_BLOB_CONTAINER`                                                                    |
| Dropbox                                 | Stockage         | oauth2-access-token       | http       | `DROPBOX_ACCESS_TOKEN`                                                                                                                            |

## Ajouter un connecteur

1. Ajouter un descripteur dans `services/starnet/agents/enterpriseConnectors.js` avec
   `id`, `requires`, `data`, `auth`, `docs` et, si une sonde réelle existe,
   `probe`.
2. Ne jamais mettre de secret dans le descripteur ; seulement le **nom** de la
   variable.
3. Si l’adaptateur n’existe pas encore, utiliser `notImplemented()` : l’entrée
   apparaîtra `needs-adapter`, jamais `ready`.
4. Régénérer le tableau : `npm run connectors:docs`. Le contrôle
   `npm run connectors:docs:check` échoue si la documentation a divergé du
   registre.
5. Tester avec `node --test services/starnet/agents/enterpriseConnectors.test.mjs` et, si
   l’adaptateur utilise un driver ou un protocole propre, avec son test dans
   `services/starnet/agents/adapters/`.
6. Lire les conditions du fournisseur avant toute synchronisation ; l’accès
   technique ne vaut pas licence de réutilisation.

Voir aussi [SOURCE-INVENTORY.md](SOURCE-INVENTORY.md) pour les registres, les
fichiers bulk et les sources de recherche, et [AGENTS.md](AGENTS.md) pour le
niveau 1 / niveau 2.
