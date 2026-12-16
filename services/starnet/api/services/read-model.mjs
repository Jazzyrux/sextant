/**
 * Modèle de lecture StarNet — couche 3 : composer les modules core pour un cas
 * d'usage. Aucun objet HTTP ici : on rend un corps et, au plus, une origine
 * autorisée que le contrôleur traduira en en-tête.
 */

import path from 'node:path';

import { readRoadmap } from '../repositories/roadmap.mjs';

export class ReadModelNotFound extends Error {
  constructor() {
    super('Unknown StarNet route');
  }
}

export class RoadmapUnavailable extends Error {
  constructor(detail) {
    super('La feuille de route ATLAS / StarNet est absente ou illisible.');
    this.detail = String(detail?.message || detail).slice(0, 240);
  }
}

// Stripe is an external billable call; the screen polls every 25 s. A short
// cache keeps one page load from becoming four Stripe requests, while still
// refreshing the read model often enough for the offices.
let starNetCache = null;
let starNetCacheAt = 0;

export async function cachedStarNetStatus() {
  if (starNetCache && Date.now() - starNetCacheAt < 30_000) return starNetCache;
  const { starNetStatus } = await import('../../core/index.js');
  starNetCache = await starNetStatus();
  starNetCacheAt = Date.now();
  return starNetCache;
}

/**
 * Une route de lecture, une réponse. Le contrôleur ne connaît ni core ni fichier.
 */
export async function readModel({ pathname, url, origin, root }) {
  if (pathname === '/' || pathname === '/status') {
    return { body: await cachedStarNetStatus() };
  }
  if (pathname === '/world' || pathname === '/goal' || pathname === '/offices') {
    const status = await cachedStarNetStatus();
    const body =
      pathname === '/world'
        ? status.world
        : pathname === '/goal'
          ? status.goal
          : status.offices;
    return { body };
  }
  if (pathname === '/runtime') {
    const { runtimeStatus } = await import('../../runtime/status.mjs');
    return { body: runtimeStatus({ root }) };
  }
  if (pathname === '/factions') {
    const { factionRoster } = await import('../../core/registry.js');
    return {
      body: factionRoster({
        root,
        query: url.searchParams.get('q') || '',
        limit: url.searchParams.get('limit'),
      }),
    };
  }
  if (pathname === '/armies') {
    const { armyRoster } = await import('../../core/registry.js');
    return { body: armyRoster({ root }) };
  }
  if (pathname === '/map') {
    const { mapPoints } = await import('../../core/mapPoints.js');
    return { body: mapPoints({ root }) };
  }
  if (pathname === '/systems') {
    const { systemInventory } = await import('../../core/registry.js');
    return { body: systemInventory({ root }) };
  }
  if (pathname === '/crew') {
    const { crewRoster } = await import('../../core/crew.js');
    return { body: crewRoster({ root }) };
  }
  if (pathname === '/chantier') {
    const { chantierInventory } = await import('../../core/chantier.js');
    return { body: await chantierInventory({ root }) };
  }
  if (pathname === '/production') {
    // Le tableau de bord est une page statique du harness StarNet (8787) ;
    // cette lecture est la seule à accepter cette origine locale, sans jeton.
    const allowed =
      origin === 'http://127.0.0.1:8787' || origin === 'http://localhost:8787';
    const { productionDashboard } = await import('../../core/production.js');
    return {
      body: productionDashboard({ root }),
      corsOrigin: allowed ? origin : null,
    };
  }
  if (pathname === '/city') {
    const { citySnapshot } = await import('../../core/city.js');
    return { body: citySnapshot({ root }) };
  }
  if (pathname === '/city/ask') {
    const { answerCity, citySnapshot } = await import('../../core/city.js');
    const city = citySnapshot({ root });
    return {
      body: {
        question: url.searchParams.get('q') || '',
        asOf: city.asOf,
        ...answerCity(url.searchParams.get('q') || '', city),
      },
    };
  }
  if (pathname === '/atlas/cockpit') {
    const { atlasCockpitSnapshot } = await import('../../core/atlasCockpit.js');
    return { body: atlasCockpitSnapshot({ root }) };
  }
  if (pathname === '/roadmap') {
    let roadmap;
    try {
      ({ roadmap } = readRoadmap(root));
    } catch (error) {
      throw new RoadmapUnavailable(error);
    }
    return {
      body: {
        ...roadmap,
        servedAt: new Date().toISOString(),
        source: {
          ...(roadmap.source || {}),
          textFile: path.join(root, 'docs', 'ATLAS-STARNET-DOSSIER.txt'),
        },
      },
    };
  }
  if (pathname === '/ask') {
    const status = await cachedStarNetStatus();
    const question = url.searchParams.get('q') || 'Où en est l’objectif ?';
    const { answerWorld } = await import('../../core/world.js');
    return {
      body: {
        question,
        asOf: status.asOf,
        ...answerWorld(question, status.world),
      },
    };
  }
  throw new ReadModelNotFound();
}
