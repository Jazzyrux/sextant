# Rapport d’acquisition — armée pays, registres et macro

**Date du contrôle :** 13 novembre 2026  
**Commit local :** `43bd18b` — `Add national register acquisition across countries`  
**Périmètre :** acquisition automatique des registres d’entreprises et des données macro, sans import manuel de l’assistant.  
**État :** agents démarrés, imports de fond en cours ; certains gros imports ne sont pas terminés.

---

## 0. Balayage mondial lancé

Le balayage de tous les pays a été remis en file :

- **214 pays non complets** sont marqués dus ;
- **14 pays** ont encore un produit de registre à importer ;
- **200 pays** n’ont **aucun produit de registre national** dans le catalogue actuel : ils ne peuvent faire que la découverte de subdivisions/OSM, pas un recensement professionnel complet ;
- réglage de lancement : **12 pays par cycle**, **3 workers**, cycle de **5 minutes** ;
- ETA théorique de la file : environ **90 minutes** si aucun import national ne bloque un worker, ce qui n’est pas garanti avec CNPJ, ABN, SIRENE, PRH et les gros fichiers.

Ce balayage ne peut donc pas produire « l’intégralité de la planète pro » ce soir : il peut seulement maximiser la couverture des sources réellement disponibles. Les pays sans registre open data resteront des collectes partielles OSM, explicitement marquées comme telles.

## 1. Résumé exécutif

- **218 unités pays** sont planifiées.
- **2 workers** traitent **6 pays par cycle**, avec un cycle prévu toutes les **15 minutes**.
- L’armée importe d’abord le **registre national complet** quand un fichier national stable existe.
- Les **subdivisions** (État, région, département, ville, quartier) ne servent qu’en l’absence de fichier national stable, ou pour compléter un produit fédéral/partiel.
- **20 produits sur 24** du catalogue ont désormais un importeur concret.
- **13 594 639 enregistrements** sont réellement présents dans la base de recensement au moment du contrôle.
- **4 pays** sont marqués complets par l’armée : **Australie (ABN), Colombie, Estonie, Irlande**.
- Le **Chili** a importé son registre national partiel (**1 645 922 lignes**) puis est passé aux subdivisions, ce qui est cohérent avec sa couverture officielle limitée aux sociétés du régime simplifié.
- **44/44 tests** passent.
- Le commit est **local** ; aucun push et aucun déploiement n’ont été effectués.

---

## 2. Ce qui a été branché

### 2.1 Importeurs nationaux ou actifs ajoutés dans ce travail

| Produit | Pays | Source | Format | Couverture | Remarque |
|---|---|---|---|---|---|
| `australia-abn` | AU | Australian Business Register via data.gov.au | 2 ZIP → 20 XML | national | Import complet, streaming, sans plafond de volume |
| `australia-asic` | AU | ASIC via data.gov.au | ZIP → CSV tabulé | active-national | Alternative/fallback au registre ABN |
| `estonia-ariregister` | EE | Äriregister | ZIP → CSV `;` | national | Entités actives, liquidation, faillite |
| `singapore-acra` | SG | data.gov.sg / ACRA | ZIP → CSV | active-national | Entités actives, pas l’historique complet |
| `japan-nta` | JP | National Tax Agency | ZIP → CSV Shift-JIS | active-national | Téléchargement par formulaire POST avec jeton public |
| `ukraine-edr` | UA | data.gov.ua | 3 ZIP → XML windows-1251 | national | FSU, FOP et UO |
| `chile-res` | CL | datos.gob.cl | 14 CSV annuels | partial | Uniquement les sociétés du régime simplifié |
| `cnpj` | BR | Receita Federal, partage Nextcloud public | 10 ZIP → CSV `;` | national | WebDAV public, `Empresas*.zip`, sans compte |
| `brreg-underenheter` | NO | Brønnøysundregistrene | CSV gzip | partial | Sous-unités, pas le registre principal |

### 2.2 Importeurs déjà présents et conservés

`companieshouse`, `brreg-enheter`, `prh-ytj`, `sirene`, `taiwan-tax`, `canada-federal`, `germany-offeneregister`, `mexico-denue`, `colombia-rues`, `ny-active`, `ireland-cro`.

### 2.3 Produits sans importeur dans ce build

| Produit | Pays | Pourquoi ce n’est pas branché |
|---|---|---|
| `netherlands-kvk` | NL | Le fichier open data KVK ne fournit pas les noms/identifiants nécessaires à une fiche entreprise utile. |
| `spain-borme` | ES | BORME publie des **actes quotidiens**, pas un snapshot du registre. |
| `gleif` | monde | Référentiel LEI mondial, pas un registre national. |
| `sec-edgar` | US | Index de dépôts SEC, pas un registre d’entreprises complet. |

Ces quatre produits ne sont **pas** remplacés silencieusement par des subdivisions ni présentés comme des registres complets.

---

## 3. État réel de la base

### 3.1 Volume par source

| Source | Lignes |
|---|---:|
| `australia-abn` | 9 416 878 |
| `chile-res` | 1 645 922 |
| `ireland-cro` | 829 219 |
| `colombia-rues` | 671 882 |
| `canada-federal` | 645 942 |
| `estonia-ariregister` | 381 434 |
| `osm-subdivision` | 3 362 |
| **Total** | **13 594 639** |

La base SQLite pèse environ **8,9 Go**.

### 3.2 Statuts du plan pays

| Statut | Nombre |
|---|---:|
| `complete` | 4 |
| `partial` | 53 |
| `blocked` | 2 à 3 selon le cycle |
| `pending` | 158–159 |
| **Total** | **218** |

Pays complets : **AU, CO, EE, IE**.

Le Chili est `partial` avec `nationalDone: true` : le fichier national a bien été importé, mais il ne couvre pas tout le registre chilien ; les subdivisions restent donc légitimes.

### 3.3 Pays en cours ou en attente

- **BR (CNPJ)** : import interrompu par un redémarrage (`terminated`), fichier partiel présent, retry planifié. Le résolveur WebDAV et le début du téléchargement ont été vérifiés.
- **CL (Chili)** : national terminé, puis collecte infranationale ; statut volontairement `partial`.
- **JP, UA, SG, US** : en file, aucun import national commencé dans l’état courant.
- **DE** : import interrompu (`terminated`) lors d’un redémarrage ; retry à prévoir.
- **ES** : blocage sur une subdivision (`A Coruña`, timeout), pas sur l’importeur national.
- **CW** : timeout de découverte des subdivisions.

---

## 4. Architecture

### 4.1 Boucle d’acquisition

Fichier principal : `services/starnet/agents/countryAcquisitionArmy.js`.

- plan construit pour les **218 pays** ;
- état persistant par pays : statut, mode, produit, curseur, compteur, dernier essai, prochain essai, erreur ;
- **2 workers** ;
- **6 pays par cycle**, timer de **15 minutes** ;
- au démarrage, l’armée macro globale est aussi lancée ;
- chaque unité pays exécute les deux moitiés : **registre d’entreprises** et **macro**.

### 4.2 Règle national-first

La règle réelle est :

1. chercher un produit **national** ou **active-national** stable ;
2. si un fichier national existe, l’importer **en entier** ;
3. ne pas remplacer le national par les subdivisions à cause d’un plafond ;
4. utiliser les subdivisions seulement si aucun fichier national stable n’existe, ou pour compléter un produit fédéral/partiel ;
5. ne jamais présenter un échantillon OSM comme un recensement complet.

`GEV_ACQUISITION_MAX_BYTES` et `GEV_ACQUISITION_MAX_RECORDS` valent `0` par défaut : pas de plafond implicite.

### 4.3 Subdivisions

Fichier : `services/starnet/agents/administrativeDivisions.js`.

Niveaux couverts : **État, région, département, ville, quartier**. Les catalogues publics et OpenStreetMap/Overpass sont utilisés quand aucun registre national n’est disponible. Les objets OSM sont marqués `partial` et `osm-subdivision`, jamais comme registre légal.

### 4.4 Points d’entrée

- `GET /api/businesses/acquisition` : état de l’armée ;
- `GET /api/businesses/census` : état du recensement ;
- `GET /api/macro/world/status` : état macro ;
- démarrage automatique dans `services/starnet/providers/businesses.js` et `services/starnet/providers/macro.js`.

### 4.5 Robustesse ajoutée

- téléchargement streaming, pas de chargement complet en RAM ;
- vérification ZIP avant réutilisation : un ZIP tronqué est supprimé et retéléchargé ;
- reprise par pays et par produit ;
- erreurs visibles dans l’état, pas masquées ;
- les imports interrompus ne sont pas marqués complets.

---

## 5. Vérifications réalisées

### 5.1 Tests

```text
node --test services/starnet/agents/administrativeDivisions.test.mjs \
  services/starnet/agents/countryAcquisitionArmy.test.mjs \
  services/starnet/agents/censusCorps.test.mjs \
  services/starnet/agents/censusImporters.test.mjs \
  services/starnet/agents/bulkDirectories.test.mjs
```

Résultat : **44 tests, 44 pass, 0 fail**.

`node --check` passe sur les modules modifiés. Prettier passe sur les fichiers formatés.

### 5.2 Résolveurs testés en réel

- **Estonie** : page officielle → ZIP CSV `ettevotja_rekvisiidid__lihtandmed.csv.zip`.
- **ASIC** : CKAN → ZIP `company_YYYYMM.zip`.
- **ABN** : CKAN → deux ressources `public_split_1_10.zip` et `public_split_11_20.zip`.
- **Singapour** : data.gov.sg → URL signée.
- **Japon** : page → jeton + `selDlFileNo=28340` → POST → ZIP national de 242 Mo.
- **Ukraine** : page → trois ressources `fsu.zip`, `fop.zip`, `uo.zip`.
- **Chili** : CKAN → 14 ressources CSV.
- **CNPJ** : WebDAV public → 10 fichiers `Empresas0.zip` à `Empresas9.zip` du mois `2026-10` ; une requête `Range` a confirmé un vrai ZIP (`PK\x03\x04`) et l’autorisation WebDAV.

### 5.3 Imports limités réels

| Produit | Résultat |
|---|---|
| Estonie | 500 lignes lues / 500 écrites |
| ASIC | 500 lues / 206 ACN uniques |
| Chili | 500 lues / 500 écrites |
| Ukraine | 500 lues / 497 écrites (doublons d’identifiants dédupliqués) |
| Japon | 500 lues / 500 écrites (Shift-JIS + POST réels) |
| ABN | import complet déjà présent : 9 416 878 lignes |
| Colombie | 671 882 lignes |
| Irlande | 829 219 lignes |

### 5.4 Serveur

- Vite démarre sur `0.0.0.0:3001`.
- HTTP 200 vérifié après le redémarrage final sur `0.0.0.0:3001`.
- L’import **PRH (Finlande)** a bloqué l’API lors du contrôle précédent. Un yield explicite toutes les 2 000 lignes a été ajouté aux imports CSV/JSONL/JSON ; le serveur répond de nouveau après relance, mais le débit PRH reste à surveiller.

---

## 6. Incidents et limites

1. **Archive ABN tronquée** : un redémarrage a laissé un ZIP incomplet. Le code vérifie maintenant le ZIP avant usage ; l’ABN a été remis en file, puis l’état a de nouveau enregistré 9 416 878 lignes. Il faut surveiller le prochain retry pour confirmer que les deux splits sont complets.
2. **CNPJ interrompu** : le téléchargement a été coupé par un redémarrage (`terminated`). Le retry est planifié ; le fichier partiel ne doit pas être réutilisé.
3. **PRH a bloqué l’API** : l’import JSON finlandais monopolisait la boucle Node. Le yield explicite ajouté aux imports doit empêcher la famine complète ; à vérifier sur un import PRH complet.
4. **ES / CW** : timeouts sur la découverte des subdivisions, pas sur les registres nationaux.
5. **Chili** : couverture partielle assumée ; ne pas le compter comme registre complet.
6. **Pays-Bas / Espagne / SEC / GLEIF** : pas d’importeur national complet, voir section 2.3.
7. **200 pays sans produit** : la couverture ne peut pas être complète avec le catalogue actuel ; le balayage les traite en subdivisions/OSM, pas en registre légal.
8. **Gros volumes** : la base pèse déjà 8,9 Go ; le disque doit être surveillé pendant CNPJ/ABN/Ukraine.

---

## 7. Commandes utiles

```bash
# État du serveur
curl -s http://127.0.0.1:3001/api/businesses/acquisition | jq

# État de l’armée
cat .gev/agents/country-acquisition.json | jq '{runs,lastCountries,census}'

# Tests
node --test services/starnet/agents/administrativeDivisions.test.mjs \
  services/starnet/agents/countryAcquisitionArmy.test.mjs \
  services/starnet/agents/censusCorps.test.mjs \
  services/starnet/agents/censusImporters.test.mjs \
  services/starnet/agents/bulkDirectories.test.mjs

# Base
sqlite3 .gev/census.sqlite "SELECT source, COUNT(*) FROM companies GROUP BY source ORDER BY 2 DESC;"
```

---

## 8. Prochaines actions recommandées

1. Laisser le retry CNPJ et le retry ABN aller au bout, puis vérifier les compteurs par source.
2. Corriger l’import PRH pour qu’il streame réellement le JSON et ne bloque plus l’API.
3. Remettre DE et ES en file après les timeouts, sans les confondre avec des registres complets.
4. Ajouter un importeur **BORME** si l’objectif est de collecter les actes espagnols, en le marquant `partial`.
5. Ne pas ajouter KVK tant que le fichier ne fournit pas les noms ; documenter le blocage.
6. Surveiller le disque : les imports nationaux complets peuvent ajouter plusieurs Go.

---

## 9. Conclusion

Le socle est en place : l’armée ne dépend plus d’un import manuel pour les principaux registres nationaux branchés, elle priorise le national, elle garde les subdivisions comme filet de sécurité et elle persiste les erreurs. Les résultats sont déjà significatifs (**13,6 millions de lignes**), mais les gros imports CNPJ/ABN et la robustesse de l’import PRH restent les points opérationnels à surveiller. Le commit `43bd18b` contient le code et les tests ; il n’a pas été poussé.
