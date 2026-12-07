# Sextant — la vision, les idées et ce qui existe

Ce document rassemble **tout ce qui a été demandé** pour Sextant, la philosophie
qui relie ces demandes, et l’état réel de chaque morceau. Il sert de contrat :
une idée listée ici n’est pas « prévue » parce qu’elle est écrite, elle est
marquée `fait`, `partiel` ou `bloqué` avec la raison.

## La phrase de départ

> Un observatoire mondial des entreprises, posé sur un globe 3D : on voit le
> monde, on cherche une société, on comprend son environnement, et les agents
> vont chercher ce qui manque — sans inventer, sans voler les données, sans
> demander un compte à chaque source.

Sextant est un dérivé de **God’s Eye View** (MIT, Bilawal Sidhu). Le nom, le
branding et le site sont ceux de Sextant ; le crédit d’origine, la licence et
les URLs du dépôt amont restent dans le README, la LICENSE et l’historique.

## Les idées demandées, une par une

### 1. Une plateforme mondiale, pas un annuaire de plus

- Globe photoréaliste, calques, recherche, fiches d’entreprises géolocalisées.
- Une seule application qui réunit la collecte, l’enrichissement, la lecture et
  la décision commerciale.
- **État : fait.** Le globe, les calques, la recherche et les fiches existent ;
  la couche entreprises est branchée sur le livre SQLite local.

### 2. Tous les registres d’entreprises du monde

- Un annuaire d’une entrée par juridiction, avec le registre applicable,
  l’opérateur, le mode d’accès, les champs publiés et le blocage réel.
- Pas de « disponible » si le registre est payant, fragmenté ou sans API.
- **État : fait.** `services/starnet/agents/worldRegisters.js` couvre **67 juridictions**
  (23 pays + GLEIF/Wikidata/VIES côté sources sans compte). Chaque entrée dit
  `open-bulk`, `open-api`, `search`, `paid` ou `fragmented`.

### 3. Les sources qui répondent sans compte

- Un catalogue audité, pas une liste de blogs : chaque source a été appelée, le
  statut HTTP et une preuve sont enregistrés.
- **État : fait.** **28 sources keyless** vérifiées le 2026-11-12, 9 sources à
  compte documentées avec leur refus (`ACCOUNT_REQUIRED`). Routes
  `/api/businesses/keyless` et `/api/businesses/keyless?probe=1`.

### 4. Télécharger les annuaires complets

- Si un registre publie un fichier, le collecter une fois et le posséder
  localement vaut mieux que deux cents requêtes par jour.
- **État : fait.** `services/starnet/agents/bulkDirectories.js` décrit **24 annuaires**
  dans **20 pays** : 10 directs, 11 bloqués documentés, plus GLEIF et SEC.
  `scripts/directories.mjs` sait lister, résoudre le fichier courant,
  télécharger avec plafond, hacher et écrire un manifeste.
- **Limite :** le fichier téléchargé n’est pas encore normalisé et injecté
  automatiquement dans le livre ; c’est l’étape suivante (voir roadmap).

### 5. « Toutes les données que je voulais voir »

Les couches déjà présentes ou prévues dans la vision :

| Famille                  | Exemples                                                        | État                            |
| ------------------------ | --------------------------------------------------------------- | ------------------------------- |
| Entreprises              | registres, LEI, adresses, dirigeants, effectifs, SIREN/CNPJ     | fait, partiel selon pays        |
| Contacts                 | site, téléphone, email publiés, jamais devinés                  | fait (enrichissement)           |
| Risque                   | sanctions, PEP, bénéficiaires effectifs, listes OFAC/UE         | catalogue, pas encore de calque |
| Argent public            | marchés publics TED, USAspending, Contracts Finder, subventions | catalogue, pas encore de calque |
| Propriété intellectuelle | brevets EPO/USPTO, marques EUIPO                                | catalogue, pas encore de calque |
| Finance                  | comptes déposés, XBRL SEC, chiffre d’affaires                   | partiel (SEC, registres)        |
| Actualités               | GDELT, flux publics                                             | calque news existant            |
| Maritime                 | AIS, ports, câbles sous-marins                                  | calques existants               |
| Aérien                   | ADS-B, militaires, aéroports                                    | calques existants               |
| Spatial                  | TLE, satellites, lancements                                     | calques existants               |
| Imagerie                 | satellite récente, rue (Mapillary, Panoramax), CCTV             | calques existants               |
| Risques naturels         | séismes, feux, ouragans, inondations                            | calques existants               |
| Météo                    | vent, radar, nuages, foudre                                     | calques existants               |
| Énergie / infrastructure | réseaux, datacenters, barrages                                  | calques existants               |
| Société                  | radio, lieux, population, commerces                             | calques existants               |

La règle est la même pour toutes : une couche n’est déclarée que si sa source,
sa licence et son mode d’accès sont connus. Le catalogue de recherche
(`docs/BULK-DIRECTORIES.md`, `docs/KEYLESS-SOURCES.md`) liste les candidats
sérieux ; une source sans licence claire n’est pas intégrée.

### 6. Des agents qui travaillent ensemble

- Agent 1 : récolte les entreprises (registres, OSM, GLEIF, annuaires).
- Agent 2 : enrichit chaque fiche (identité, contact, personnes, empreinte).
- Meute : plusieurs couloirs en parallèle, chacun avec un mandat, une
  concurrence bornée et une provenance par champ.
- **État : fait** pour la collecte et l’enrichissement
  (`services/starnet/agents/runner.js`, `swarm.js`), avec une file durable SQLite.
- **Partiel** pour la recherche ouverte : une campagne de six agents
  (recherche web, deep research, vérification, licences, couches, annuaires) a
  produit ce catalogue ; elle n’est pas encore un service qui tourne en boucle.
- **Pas fait** : la « vision » (analyse d’images) dans la boucle des agents. Le
  socle d’imagerie existe, pas le modèle qui regarde une photo et en tire une
  fiche.

### 7. L’accès complet pour le propriétaire

- Tous les quotas à `null`, tous les modèles, toutes les couches, tous les
  agents, aucune facturation.
- **État : fait.** Plan interne `owner` (« Propriétaire »), activé par
  `GEV_OWNER_ACCESS=1`. Il n’apparaît pas dans le catalogue public et ne
  s’applique jamais aux visiteurs d’un déploiement hébergé.

### 8. Les clés payantes : l’application paie pour tous ses utilisateurs

- Le principe demandé : dès qu’un endpoint vaut vraiment le coup mais demande
  un compte, l’instance ouvre **une** clé d’organisation et tous les utilisateurs
  en bénéficient, au lieu de leur demander un compte.
- **État : partiel et volontairement honnête.** Le catalogue expose les
  variables d’environnement à remplir une fois (`bulkAccounts()`), et la route
  `/api/businesses/bulk` dit quelles sources sont configurées sans jamais
  renvoyer la valeur. Le code ne peut pas créer un abonnement payant à ta place :
  il faut ton moyen de paiement et ton accord. Une fois la clé dans `.env` ou
  dans les secrets d’hébergement, tous les utilisateurs de l’instance en
  profitent.
- Les sources gratuites restent prioritaires : une clé payante ne doit jamais
  être nécessaire pour afficher une entreprise de base.

### 9. Le nom et l’attribution

- Ne pas voler le nom du projet open source.
- **État : fait.** Sextant partout (interface, paquet, manifeste, MCP, site,
  en-têtes HTTP), crédit God’s Eye View conservé, licence MIT inchangée.

## La philosophie, en sept règles

1. **Montrer, pas inventer.** Un chiffre est `reported` ou `estimated`. Une
   adresse n’est pas déduite d’un modèle. Un email n’est pas construit par
   motif.
2. **`reachable` seulement après une sonde.** Un endpoint est disponible quand
   il a répondu, avec la date et le statut. Le reste est une hypothèse.
3. **La provenance est un champ, pas une note de bas de page.** Chaque valeur
   enrichie porte sa source, sa méthode, sa confiance et sa date.
4. **Gratuit d’abord, licence ensuite.** Les sources sans compte sont la base ;
   une source payante est un choix explicite du propriétaire, pas un prérequis
   caché.
5. **Les trous sont des fonctionnalités.** Un pays sans accès machine est affiché
   comme tel. Un registre payant n’est pas maquillé en API gratuite.
6. **Pas de scraping contre les conditions d’usage.** LinkedIn, Facebook,
   Instagram, Google Street View, MarineTraffic et les agrégateurs commerciaux
   ne sont pas aspirés. On utilise leur API licenciée ou on s’en passe.
7. **Des couches, pas des moteurs empilés.** Un service est lu par une couche ;
   une couche ne réimplémente pas le service. La même règle vaut pour les agents
   et pour les données.

## Ce qui est vérifié aujourd’hui

- Suite complète : **12 792 tests, 12 789 pass, 0 échec** (au 2026-11-12).
- Build Vite, frontières de paquets, i18n : OK.
- Application : titre Sextant, plan Propriétaire, 28 sources keyless, 67
  juridictions.
- Annuaires : **23/24 joignables** lors de la veille du 2026-11-12 ; PRH a
  répondu 429 (limite de débit), pas une panne. Le registre norvégien complet
  (148 Mo compressé, 1 477 726 lignes) et un échantillon New York ont été
  téléchargés et hachés.
- Site commercial : preview et production redéployés sous Sextant.

## La suite, par ordre de valeur

1. **Ingestion des dumps** : normaliser CSV/JSON/XML vers le schéma du livre,
   avec provenance, dédoublonnage et reprise. Le téléchargement existe, le
   pipeline d’import reste à écrire.
2. **Veille planifiée** : lancer `node scripts/directories.mjs watch` par cron
   (quotidien) et alerter quand un fichier mensuel change ou qu’une source
   tombe.
3. **Calques de renseignement** : sanctions, marchés publics, brevets, comptes
   — en commençant par les sources ouvertes et les licences compatibles.
4. **Boucle de recherche** : transformer la campagne d’agents en file de
   recherche revue par un humain, avec une fiche par source candidate.
5. **Vision** : brancher un modèle qui lit une photo de devanture ou un
   document et propose des champs, sans jamais les écrire sans preuve.
6. **Clés d’organisation** : documenter et tester chaque connecteur payant
   derrière `bulkAccounts()`, avec un mode « clé absente = source masquée ».
