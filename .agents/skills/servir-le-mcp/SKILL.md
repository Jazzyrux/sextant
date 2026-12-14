---
name: servir-le-mcp
description: Servir Sextant comme serveur MCP vers Claude et Codex, et ajouter un outil correctement — defineTool, coreTools, surface mcp, services requis. À utiliser pour brancher un client MCP, diagnostiquer un serveur qui n'apparaît pas, ou exposer une nouvelle requête en outil.
---

# Servir le MCP

## Faire tourner

Le serveur ne collecte rien lui-même : il lit **une application qui tourne**.
L'ordre compte.

```sh
npm install
npm run build:panel   # le globe dans la conversation ; à relancer après un changement d'app
npm run dev           # http://localhost:4173, à laisser tourner
npm run mcp -- --api-base http://localhost:4173
```

`npm run mcp` = `node server/mcp/stdio.js` : JSON-RPC en lignes sur stdin,
réponses sur stdout, diagnostics sur stderr, et une bannière
`Sextant MCP server reading <base>` avant d'attendre. C'est ce point qui permet
de distinguer « mauvais chemin/args » de « client qui n'a pas redémarré ».

## Brancher un client

`docs/MCP_SETUP.md` porte les configurations exactes (Claude Code, Codex CLI,
Claude Desktop, Codex/ChatGPT desktop). Deux règles : chemins **absolus** (un
client ne charge pas le profil du shell) et **un argument par entrée**. Sous
Windows avec le checkout dans WSL : `"command": "wsl.exe"`, puis `-e` et le
chemin Linux absolu de `node`.

Le client garde le serveur qu'il a démarré : quitter complètement (icône de
zone de notification sous Windows) et rouvrir. Le premier globe prend 10 à 20 s.

## Ajouter un outil

1. Écrire le module dans `src/tools/queries/<famille>.js`.
2. `defineTool({ name, title, description, inputSchema, requires, run })` :
   `additionalProperties: false`, `LIMIT_SCHEMA` pour un plafond, `AREA_SCHEMA`
   pour une zone.
3. `run` rend **`{ summary, data }`** ; autre chose lève
   `TypeError: <tool> returned no summary or data`, et une erreur source devient
   un `ToolError` par `fromSourceError`.
4. Exporter, puis ajouter au tableau gelé `coreTools` de `src/tools/index.js`.
5. Pas de doublon de nom : `composeCatalog` lève, sauf nom listé dans `replace`.

La surface décide de la visibilité : `catalogForSurface(catalog, 'mcp')`
s'appuie sur `TOOL_SURFACES` (`src/tools/surfaces.js`) ; un outil absent du
client MCP se cherche là avant de chercher ailleurs.

## Panneau et clé

`server/mcp/server.js` ajoute la ressource globe
(`createGlobePanelResource`) et une clé de panneau. `panelKey.js` partage la clé
entre plusieurs processus d'un même client ; `panel_request` la réclame. Elle
empêche un client qui ne fait que lister de piloter le panneau : **ce n'est pas
un contrôle d'accès**.

## Pièges

- Un outil dont un service de `requires` manque est **retiré silencieusement**
  du catalogue : il n'apparaît pas, sans erreur.
- `npm run build:panel` oublié : le serveur répond, le panneau ne charge pas.
- Un outil qui renvoie plus de lignes que le plafond doit dire `truncated` et
  `total` ; conclure « il n'y a rien d'autre » sans les lire est une erreur.
- Les appels et leurs échecs vont sur stderr : Claude Desktop les garde dans
  `mcp-server-sextant.log`, ailleurs c'est la console du client.
- Ne pas mettre d'arguments ni de données dans les logs de diagnostic.

## Où lire

`docs/MCP_SETUP.md`, `docs/TOOLS.md`, `server/mcp/*.js`, `src/tools/index.js`,
`src/tools/catalog.js` (`defineTool`, `composeCatalog`).
