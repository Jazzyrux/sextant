#!/usr/bin/env node
/**
 * API des registres d'entreprises — lecture seule.
 *
 * Elle sert ce que les chaînes pays ont réellement produit : l'identité d'un
 * pays, son opérateur, ses sources, ses canaux, ses entités. Aucune donnée
 * n'est inventée et aucune source n'est présentée comme testée si elle ne l'a
 * pas été : chaque source porte un état à trois valeurs (`proven`, `partial`,
 * `untested`), jamais un booléen.
 *
 * Zéro dépendance npm, comme le reste des services du dépôt.
 * Découpage : `sources.mjs` (états), `model.mjs` (catalogue), `http.mjs`
 * (erreurs), `routes.mjs` (routes), ce fichier (écoute et cycle de vie).
 *
 *   node services/registers/server.mjs
 *   PORT=4310 SEXTANT_ROOT=/chemin/du/depot node services/registers/server.mjs
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { HttpError, fail } from './http.mjs';
import { buildCatalog } from './model.mjs';
import { handle } from './routes.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');

export function createServer(options = {}) {
  const root = options.root ?? process.env.SEXTANT_ROOT ?? REPO_ROOT;
  const catalog = options.catalog ?? buildCatalog(root);

  const server = http.createServer((req, res) => {
    try {
      handle(req, res, catalog);
    } catch (err) {
      // Une réponse déjà commencée ne peut plus porter d'enveloppe d'erreur.
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        return fail(res, err.status, err.code, err.message, err.details);
      }
      console.error('[registers-api] erreur interne :', err);
      return fail(res, 500, 'internal_error', 'Erreur interne du serveur.', {
        message: err?.message ?? String(err),
      });
    }
  });
  server.catalog = catalog;
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rawPort = process.env.PORT ?? process.env.REGISTERS_PORT ?? '4310';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`[registers-api] PORT invalide : « ${rawPort} » (entier 0-65535 attendu).`);
    process.exit(1);
  }

  let server;
  try {
    server = createServer();
  } catch (err) {
    // Fichier de chaîne illisible ou JSON invalide : on le dit et on s'arrête,
    // au lieu d'une trace de pile et d'un service qui ne démarre pas sans raison lisible.
    console.error(`[registers-api] démarrage impossible : ${err?.message ?? err}`);
    process.exit(1);
  }

  server.on('error', (err) => {
    console.error(`[registers-api] écoute impossible : ${err.code ?? 'erreur'} — ${err.message}`);
    process.exit(1);
  });

  server.listen(port, '0.0.0.0', () => {
    const { root, jurisdictions, entities, files } = server.catalog;
    console.log(`API registres — http://0.0.0.0:${port}`);
    console.log(`racine des données : ${root}`);
    console.log(
      `${jurisdictions.size} pays, ${entities.size} entité(s), ${files.length} fichier(s) de preuve`,
    );
  });
}
