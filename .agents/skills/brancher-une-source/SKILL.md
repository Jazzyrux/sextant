---
name: brancher-une-source
description: Ajouter ou promouvoir une source publique dans Sextant — registre national, annuaire, jeu de données ou connecteur d'entreprise — avec son accès, sa licence et sa provenance, sans rien inventer. À utiliser pour brancher un pays, un registre, un portail open data ou un connecteur, ou pour juger un candidat de découverte.
---

# Brancher une source

Le catalogue curé et la découverte sont deux moitiés. Le catalogue vit dans
`services/starnet/agents/bulkDirectories.js` (URL, licence, mode d'accès vérifiés) ; la
découverte (`npm run discover:sources -- --probe --max-probe 20`) écrit
`.gev/discovery/candidates.json` et `.md`. Un candidat n'est pas une source.

## Revue avant promotion

1. **Identité** : des entreprises nommées, ou seulement des agrégats ? Un tableau
   de statistiques n'est pas un registre.
2. **Accès** : https, sans formulaire ni compte payant, dans un format lisible
   (CSV, JSON, XML, Parquet).
3. **Volume et fraîcheur** : taille, dernière mise à jour, fréquence.
4. **Licence** : réutilisation commerciale ? attribution ? revente interdite ?
   Une licence absente n'est pas une licence libre.
5. **Données personnelles** : dirigeants, adresses personnelles, e-mails →
   base légale et traitement distinct.
6. **Sonde** : `--probe` ou `curl -I` ; noter statut et type.
7. **Doublon** : l'identifiant source existe-t-il déjà ?
8. **Promotion** : entrée dans `bulkDirectories.js` avec `licence`, `access`,
   `notes`, puis un test de résolution.

## Le sans-clé d'abord

Une source sans compte se préfère ; une clé est une montée en gamme, documentée
dans `docs/KEYLESS-SOURCES.md`. Les annuaires et leur téléchargement sont dans
`docs/BULK-DIRECTORIES.md` ; les registres par pays dans
`docs/WORLD-REGISTERS.md` ; la provenance et les licences des jeux embarqués dans
`DATA_SOURCES.md`.

## Connecteurs d'entreprise

72 connecteurs catalogués, 55 avec une sonde réelle, 0 synchronisé par défaut
dans ce checkout : c'est un compte mesuré, pas un état branché. Après une
modification du registre : `npm run connectors:docs` puis
`npm run check:connector-docs` (réseau, hors suite unitaire).

## Pièges

- Une sonde HTTP 200 ne vaut pas validation de licence.
- Une page HTML, une carte ou un tableau de bord n'est pas un fichier : le
  scout crée une tâche `visual_extract` ; une page sans tableau reste
  `needs_visual_review`.
- Aucun navigateur headless ne contourne un formulaire, un paywall ou un captcha.
- Ne pas confondre « catalogué et sondable » avec « synchronisé » : les 17
  connecteurs sans sonde restent `needs-adapter`.
- Une URL dans le code avant les étapes 1–7 est une source non revue.

## Où lire

`docs/SOURCE-DISCOVERY.md`, `docs/ENTERPRISE-CONNECTORS.md`,
`docs/KEYLESS-SOURCES.md`, `docs/WORLD-REGISTERS.md`, `DATA_SOURCES.md`.
