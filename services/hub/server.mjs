#!/usr/bin/env node
/**
 * SEXTANT HUB — le seul point d'accès aux données de l'observatoire.
 *
 * Façade (couche 5) : elle assemble et expose. Le processus ne contient
 * aucune donnée et aucun pays : il lit un registre de connexions déclaré dans
 * HUB_DATA_DIR (hors du dépôt applicatif), interroge chaque connexion (SQLite,
 * PostgreSQL, MySQL, HTTP) et publie une surface unique.
 *
 * Surface (préfixe /api/v1) :
 *   GET  /health                 état du hub et de chaque connexion
 *   GET  /connections            registre déclaré + vivacité
 *   GET  /sources                catalogue de sources + compteurs SQL
 *   GET  /sources/:id            une source : lignes, clés distinctes, statuts
 *   GET  /aggregates             agrégats officiels datés (lus par SQL)
 *   GET  /layers                 catalogue des couches servies
 *   GET  /layers/:id             données d'une couche (GeoJSON / JSON)
 *   GET  /datasets               instantané complet pour les pages publiques
 *   POST /query                  SELECT en lecture seule sur une connexion
 *   POST /refresh                reconstruit l'instantané d'une connexion
 *
 * Aucune valeur n'est écrite ici : tout nombre sort d'un COUNT, d'un GROUP BY
 * ou d'une requête déclarée dans le registre.
 *
 * Dépendances, de haut en bas : router.mjs (couche 4) -> services/ (couche 3)
 * -> domain/ (couche 2) et repositories/ (couche 1), config.mjs à part.
 */

import http from 'node:http';

import { DATA_DIR, HOST, PORT } from './config.mjs';
import { handleRequest } from './router.mjs';
import { measureConnection, startupPlan } from './services/startup.mjs';

const server = http.createServer(async (req, res) => {
  await handleRequest(req, res);
});

server.listen(PORT, HOST, () => {
  const { lines, measures } = startupPlan({ host: HOST, port: PORT, dataDir: DATA_DIR });
  for (const line of lines) console.log(line);
  for (const connection of measures) {
    console.log(`  mesure ${connection.id}…`);
    measureConnection(connection).then((result) =>
      console.log(
        `  ${connection.id} : ${result.total ?? '—'} lignes · ${result.sources.length} sources${
          result.error ? ` · ${result.error}` : ''
        }`,
      ),
    );
  }
});
