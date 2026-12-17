#!/usr/bin/env node
/**
 * Script CLI des contrôles qualité des 10 000 cas ATLAS.
 *
 *   node scripts/run-atlas-simulation-qualite.mjs
 *   node scripts/run-atlas-simulation-qualite.mjs --parType=100 --seed=20261217
 *   node scripts/run-atlas-simulation-qualite.mjs --sample=1000 --types=dynamique_prix,veille_marches --out=rapport.json
 *
 * Utilise les assets publics du dépôt et les routes réelles (fetch réseau pour
 * les sources amont). Chaque chiffre vient d'une exécution réelle de
 * /api/atlas/simulation ; le script n'invente aucun résultat.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runSimulationQualite } from './atlas-simulation-qualite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

function argsDeLigne(argv) {
  const out = {};
  for (const arg of argv) {
    const match = /^--([a-zA-Z0-9]+)(?:=(.*))?$/.exec(arg);
    if (match) out[match[1]] = match[2] === undefined ? true : match[2];
  }
  return out;
}

function envLocal() {
  const allowed = /^\/(atlas\/(catalogue-cas|referentiels|ai)|data\/(layers|atlas-zones|natural-earth))\//;
  return {
    ASSETS: {
      fetch: async (request) => {
        let url;
        try { url = new URL(request.url); } catch { return new Response('bad', { status: 400 }); }
        if (!allowed.test(url.pathname) || url.pathname.includes('..')) return new Response('not found', { status: 404 });
        try {
          const file = path.join(PUBLIC_DIR, url.pathname);
          if (!file.startsWith(PUBLIC_DIR + path.sep)) return new Response('not found', { status: 404 });
          const text = await readFile(file, 'utf8');
          return new Response(text, { headers: { 'Content-Type': 'application/json' } });
        } catch {
          return new Response('missing', { status: 404 });
        }
      },
    },
  };
}

export async function main(argv = process.argv.slice(2)) {
  const args = argsDeLigne(argv);
  const parType = args.parType != null ? Number(args.parType) : null;
  const sample = args.sample != null ? Number(args.sample) : undefined;
  const seed = args.seed != null ? args.seed : undefined;
  const types = typeof args.types === 'string' && args.types ? args.types.split(',').map((item) => item.trim()).filter(Boolean) : null;
  const concurrence = args.concurrence != null ? Number(args.concurrence) : 8;
  const scope = typeof args.scope === 'string' && args.scope ? args.scope.trim().toLowerCase() : null;
  const cache = args['no-cache'] === true ? {} : { cache: new Map(), travelCache: new Map() };
  const rapport = await runSimulationQualite(envLocal(), {
    parType, sample, seed, types, scope, concurrence,
    simulationOptions: cache,
    now: () => new Date(),
    onProgress: args.progress === true
      ? ({ traites, total, row }) => {
        if (traites === 1 || traites % 10 === 0 || traites === total) {
          console.error(`[qualité] ${traites}/${total} · ${row.id} ${row.type} ${row.statut}${row.code ? ` (${row.code})` : ''}`);
        }
      }
      : undefined,
  });
  if (typeof args.out === 'string' && args.out) {
    const target = path.resolve(process.cwd(), args.out);
    await writeFile(target, JSON.stringify(rapport, null, 2), 'utf8');
    console.log(`Rapport écrit : ${target}`);
    console.log(`Échantillon : ${rapport.echantillon.taille} cas · réels ${rapport.resultats.reels} · bloqués ${rapport.resultats.bloques} · erreurs ${rapport.resultats.erreurs}`);
    for (const [scopeName, row] of Object.entries(rapport.parTerritoire)) {
      console.log(`  ${scopeName}: ${row.reels}/${row.total} réels (${row.tauxReels}%), ${row.bloques} bloqués`);
    }
    for (const [pays, row] of Object.entries(rapport.parPays || {})) {
      console.log(`  ${pays}: ${row.reels}/${row.total} réels (${row.tauxReels}%), ${row.bloques} bloqués`);
    }
  } else {
    console.log(JSON.stringify(rapport, null, 2));
  }
  return rapport;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error?.stack || String(error));
    process.exit(1);
  });
}
