import zlib from 'node:zlib';
import { sameSiteGated } from '../../../server/providers/common/same-site.js';
import {
  acquisitionStatus,
  startCountryAcquisitionArmy,
} from '../agents/countryAcquisitionArmy.js';
import { MACRO_SOURCES, macroSourceSummary } from '../agents/macroSources.js';
import { interrogatePiece, piecesStatus } from '../agents/countryPieces.js';
import {
  datasetCatalogStatus,
  queryDatasetCatalog,
  runDatasetPass,
  scanDatasetCatalog,
  startDatasetCatalogAgent,
} from '../agents/datasetCatalog.js';
import { layerMetrics } from '../agents/layerItems.js';
import {
  ckanSiloStatus,
  readSiloPoints,
  readSiloRows,
  runCkanExtraction,
  searchCkanCatalog,
} from '../agents/ckanSilo.js';
import {
  countryMacroStatus,
  queryCountryMacroPoints,
} from '../agents/countryMacroIntegration.js';
import { runIntegrationCycle } from '../agents/integrationArmy.js';
import {
  ensureMacroSnapshot,
  macroDataStatus,
  queryMacroPoints,
  readMacroSnapshot,
} from '../agents/macroData.js';
import {
  ensureMacroRegionsSnapshot,
  macroRegionsStatus,
  queryRegionPoints,
  readMacroRegionsSnapshot,
} from '../agents/macroRegions.js';
import {
  macroWorldStatus,
  queryWorldPoints,
  readMacroWorldSnapshot,
  readMacroWorldState,
  runMacroWorldCycle,
  startMacroWorldAgent,
} from '../agents/macroWorld.js';

/**
 * `/api/macro/*` — couche macro France / Chine.
 *
 * Le premier appel construit le snapshot depuis les trois sources publiques
 * (8 à 10 s). Les appels suivants lisent le cache de sept jours. Une erreur de
 * téléchargement renvoie le snapshot périmé plutôt qu'une couche vide, avec
 * `stale: true` et l'erreur, pour ne jamais faire passer une panne réseau pour
 * une absence de données.
 */

/**
 * A JSON answer, compressed when the caller accepts it.
 *
 * The macro layer is 22 MB of JSON for ~53 000 points: uncompressed it is what
 * stopped the globe from loading, not the data itself. gzip is asynchronous
 * here so a big answer never holds the event loop the way stringify+gzip in one
 * synchronous block would.
 */
function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding',
  };
  if (res.__gzip && json.length > 2048) {
    zlib.gzip(json, (error, buffer) => {
      if (error) {
        res.writeHead(status, {
          ...headers,
          'Content-Length': Buffer.byteLength(json),
        });
        res.end(json);
        return;
      }
      res.writeHead(status, {
        ...headers,
        'Content-Encoding': 'gzip',
        'Content-Length': buffer.length,
      });
      res.end(buffer);
    });
    return;
  }
  res.writeHead(status, {
    ...headers,
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(json);
}

function parseBbox(value) {
  if (!value) return null;
  const parts = String(value)
    .split(',')
    .map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part)))
    return null;
  return parts;
}

async function snapshotOrError(res) {
  try {
    return await ensureMacroSnapshot();
  } catch (error) {
    sendJson(res, 503, {
      error: String(error?.message || error).slice(0, 300),
      code: 'MACRO_SOURCES_UNAVAILABLE',
      sources: macroSourceSummary(),
    });
    return null;
  }
}

/** @returns {import('vite').Plugin} */
export function macroProxy() {
  const install = (server) => {
    // The global agent is independent of the page: it starts with the server
    // and keeps a bounded cycle going even when nobody opens the layer.
    if (process.env.GEV_MACRO_WORLD !== '0') startMacroWorldAgent();
    if (process.env.GEV_ACQUISITION_ARMY !== '0') startCountryAcquisitionArmy();
    // The national catalogue is read as a work queue: one page, then the
    // resources of the datasets it listed. Resumable, so a restart continues.
    startDatasetCatalogAgent();
    server.middlewares.use('/api/macro', async (req, res, next) => {
      // The layer asks for 22 MB of points; without gzip the page cannot load.
      res.__gzip = /\bgzip\b/.test(
        String(req.headers?.['accept-encoding'] || ''),
      );
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      try {
        if (req.method === 'GET' && route === '/sources') {
          return sendJson(res, 200, {
            ...macroSourceSummary(),
            sources: MACRO_SOURCES,
          });
        }

        if (req.method === 'GET' && route === '/status') {
          const snapshot = readMacroSnapshot();
          return sendJson(res, 200, macroDataStatus(snapshot));
        }

        if (req.method === 'GET' && route === '/coverage') {
          const snapshot = await snapshotOrError(res);
          if (!snapshot) return undefined;
          return sendJson(res, 200, {
            ...macroDataStatus(snapshot),
            catalog: macroSourceSummary(),
          });
        }

        if (req.method === 'GET' && route === '/countries/status') {
          return sendJson(res, 200, countryMacroStatus());
        }

        // Une pièce par pays, pas un catalogue copié : chaque appel va
        // demander la donnée à la source et rend les lignes au demandeur.
        if (req.method === 'GET' && route === '/countries/pieces') {
          return sendJson(res, 200, piecesStatus());
        }

        if (req.method === 'GET' && route === '/countries/piece') {
          return sendJson(
            res,
            200,
            await interrogatePiece({
              country: url.searchParams.get('country'),
              query: url.searchParams.get('q'),
              limit: Number(url.searchParams.get('limit')) || 20,
            }),
          );
        }

        // Le catalogue des jeux de données : ce qu'il contient, ce qui a été
        // lu, et ce que la couche en a tiré. Aucun compteur n'est annoncé
        // avant d'avoir été mesuré.
        if (req.method === 'GET' && route === '/datasets/status') {
          return sendJson(res, 200, await datasetCatalogStatus());
        }

        if (req.method === 'GET' && route === '/datasets/list') {
          return sendJson(
            res,
            200,
            await queryDatasetCatalog({
              limit: Number(url.searchParams.get('limit')) || 50,
              offset: Number(url.searchParams.get('offset')) || 0,
              q: url.searchParams.get('q') || '',
              status: url.searchParams.get('status') || null,
            }),
          );
        }

        if (req.method === 'POST' && route === '/datasets/scan') {
          return sameSiteGated(async () => {
            try {
              const result = await scanDatasetCatalog({
                pages: Number(url.searchParams.get('pages')) || 5,
              });
              return sendJson(res, 200, {
                scanned: result.scanned,
                error: result.error || null,
                catalog: await datasetCatalogStatus(),
              });
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'DATASET_SCAN_FAILED',
              });
            }
          })(req, res, next);
        }

        if (req.method === 'POST' && route === '/datasets/run') {
          return sameSiteGated(async () => {
            try {
              // `ids=a,b` reads only the datasets a review kept aside; without
              // `force`, the upstream screen still decides what is integrated.
              const ids = String(url.searchParams.get('ids') || '')
                .split(',')
                .map((id) => id.trim())
                .filter(Boolean);
              const run = await runDatasetPass({
                limit: Number(url.searchParams.get('limit')) || ids.length || 5,
                // `replay=1` re-reads the datasets whose rows could not be
                // placed before: a fix in placement is measured, not assumed.
                replay: url.searchParams.get('replay') === '1',
                ids,
                force: url.searchParams.get('force') === '1',
              });
              return sendJson(res, 200, {
                run,
                catalog: await datasetCatalogStatus(),
                countries: countryMacroStatus(),
              });
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'DATASET_RUN_FAILED',
              });
            }
          })(req, res, next);
        }

        /* ---- CKAN : catalogue, silo dédoublonné, rapprochement ---- */
        if (req.method === 'GET' && route === '/ckan/status') {
          return sendJson(res, 200, ckanSiloStatus());
        }

        if (req.method === 'GET' && route === '/ckan/catalog') {
          const portal = url.searchParams.get('portal');
          if (!portal)
            return sendJson(res, 400, {
              error: 'portal requis',
              code: 'CKAN_PORTAL_REQUIRED',
            });
          try {
            return sendJson(
              res,
              200,
              await searchCkanCatalog({
                target: portal,
                query: url.searchParams.get('q') || '',
                limit: Number(url.searchParams.get('limit')) || 50,
                maxPages: Number(url.searchParams.get('maxPages')) || 0,
              }),
            );
          } catch (error) {
            return sendJson(res, 400, {
              error: String(error?.message || error).slice(0, 300),
              code: 'CKAN_CATALOG_FAILED',
            });
          }
        }

        if (req.method === 'GET' && route === '/ckan/records') {
          try {
            return sendJson(
              res,
              200,
              readSiloRows({
                portal: url.searchParams.get('portal'),
                resource: url.searchParams.get('resource'),
                offset: Number(url.searchParams.get('offset')) || 0,
                limit: Number(url.searchParams.get('limit')) || 100,
              }),
            );
          } catch (error) {
            return sendJson(res, 503, {
              error: String(error?.message || error).slice(0, 300),
              code: 'CKAN_SILO_UNAVAILABLE',
            });
          }
        }

        // Les lignes géolocalisées du silo, dans la forme que la couche lit.
        // Une ligne sans coordonnée n'est pas dessinée ; elle est comptée.
        if (req.method === 'GET' && route === '/ckan/points') {
          try {
            const result = readSiloPoints({
              portal: url.searchParams.get('portal'),
              dataset: url.searchParams.get('dataset'),
              resource: url.searchParams.get('resource'),
              limit: Number(url.searchParams.get('limit')) || 20_000,
              scanLimit: Number(url.searchParams.get('scanLimit')) || 50_000,
              bbox: parseBbox(url.searchParams.get('bbox')),
            });
            return sendJson(res, 200, { available: result.ok, ...result });
          } catch (error) {
            return sendJson(res, 503, {
              available: false,
              error: String(error?.message || error).slice(0, 300),
              code: 'CKAN_POINTS_UNAVAILABLE',
            });
          }
        }

        if (req.method === 'POST' && route === '/ckan/extract') {
          return sameSiteGated(async () => {
            const portal = url.searchParams.get('portal');
            if (!portal)
              return sendJson(res, 400, {
                error: 'portal requis',
                code: 'CKAN_PORTAL_REQUIRED',
              });
            try {
              const result = await runCkanExtraction({
                target: portal,
                query: url.searchParams.get('q') || '',
                packageId: url.searchParams.get('package') || null,
                resourceId: url.searchParams.get('resource') || null,
                country: url.searchParams.get('country') || null,
                maxRecords: Number(url.searchParams.get('maxRecords')) || 0,
                maxPackages: Number(url.searchParams.get('maxPackages')) || 0,
                all: url.searchParams.get('all') === '1',
                reconcile: url.searchParams.get('reconcile') === '1',
              });
              return sendJson(res, result.ok ? 200 : 502, result);
            } catch (error) {
              return sendJson(res, 400, {
                error: String(error?.message || error).slice(0, 300),
                code: 'CKAN_EXTRACT_FAILED',
              });
            }
          })(req, res, next);
        }

        if (req.method === 'GET' && route === '/countries/points') {
          const limit = Number(url.searchParams.get('limit')) || 3000;
          const result = queryCountryMacroPoints({
            country: url.searchParams.get('country'),
            limit,
            // The Macro layer draws statistical points; companies belong to
            // the one business-book layer, never to a second register view.
            excludeMetric: url.searchParams.get('exclude'),
          });
          return sendJson(res, 200, {
            available: true,
            // One schema for every protocol: the layer reads `metric` and
            // `value` instead of guessing from `population`, and can say what
            // it is showing (companies, inhabitants, rows).
            schema: 'layer-point/1',
            metrics: layerMetrics(result.points).metrics,
            ...result,
          });
        }

        if (req.method === 'POST' && route === '/countries/run') {
          return sameSiteGated(async () => {
            try {
              const result = await runIntegrationCycle({
                limitTeams: 6,
                limitCandidates: 3,
              });
              return sendJson(res, 200, {
                selected: result.selected,
                results: result.results,
                integrated: result.teams?.integrated ?? 0,
                countries: countryMacroStatus(),
              });
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'COUNTRY_INTEGRATION_FAILED',
              });
            }
          })(req, res, next);
        }

        if (req.method === 'GET' && route === '/regions/status') {
          return sendJson(
            res,
            200,
            macroRegionsStatus(readMacroRegionsSnapshot()),
          );
        }

        if (req.method === 'GET' && route === '/regions/points') {
          try {
            const snapshot = await ensureMacroRegionsSnapshot();
            const limit = Number(url.searchParams.get('limit')) || 4000;
            const result = queryRegionPoints(snapshot, {
              country: url.searchParams.get('country'),
              limit,
            });
            return sendJson(res, 200, {
              generatedAt: snapshot.generatedAt || null,
              stale: Boolean(snapshot.stale),
              available: true,
              warnings: snapshot.warnings || [],
              ...result,
            });
          } catch (error) {
            return sendJson(res, 503, {
              error: String(error?.message || error).slice(0, 300),
              code: 'MACRO_REGIONS_UNAVAILABLE',
              ...macroRegionsStatus(null),
            });
          }
        }

        if (req.method === 'POST' && route === '/regions/refresh') {
          return sameSiteGated(async () => {
            try {
              const snapshot = await ensureMacroRegionsSnapshot({
                force: true,
              });
              return sendJson(res, 200, {
                ...macroRegionsStatus(snapshot),
                points: snapshot.points.length,
              });
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'MACRO_REGIONS_UNAVAILABLE',
              });
            }
          })(req, res, next);
        }

        if (req.method === 'GET' && route === '/world/status') {
          return sendJson(res, 200, {
            ...macroWorldStatus(),
            state: readMacroWorldState(),
            acquisition: acquisitionStatus(),
          });
        }

        if (req.method === 'GET' && route === '/world/points') {
          const snapshot = readMacroWorldSnapshot();
          const limit = Number(url.searchParams.get('limit')) || 400;
          const result = queryWorldPoints(snapshot, {
            country: url.searchParams.get('country'),
            region: url.searchParams.get('region'),
            limit,
          });
          return sendJson(res, 200, {
            generatedAt: snapshot?.generatedAt || null,
            stale: Boolean(snapshot?.stale),
            available: Boolean(snapshot),
            ...result,
          });
        }

        if (req.method === 'POST' && route === '/world/run') {
          return sameSiteGated(async () => {
            try {
              const force = url.searchParams.get('force') === '1';
              const result = await runMacroWorldCycle({
                forceData: force,
                forcePortals: force,
              });
              return sendJson(res, 200, {
                ...macroWorldStatus({ state: result.state }),
                state: result.state,
                result: {
                  countries: result.state.countries,
                  discoveredThisRun: result.state.discoveredThisRun,
                  sources: result.state.sources.length,
                },
              });
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'MACRO_WORLD_UNAVAILABLE',
              });
            }
          })(req, res, next);
        }

        if (req.method === 'GET' && route === '/points') {
          const snapshot = await snapshotOrError(res);
          if (!snapshot) return undefined;
          const bbox = parseBbox(url.searchParams.get('bbox'));
          const country = url.searchParams.get('country');
          const limit = Number(url.searchParams.get('limit')) || 60_000;
          const result = queryMacroPoints(snapshot, {
            country,
            bbox,
            limit,
          });
          return sendJson(res, 200, {
            generatedAt: snapshot.generatedAt || null,
            stale: Boolean(snapshot.stale),
            warnings: snapshot.warnings || [],
            ...result,
          });
        }

        if (req.method === 'POST' && route === '/refresh') {
          return sameSiteGated(async () => {
            try {
              const snapshot = await ensureMacroSnapshot({ force: true });
              return sendJson(res, 200, macroDataStatus(snapshot));
            } catch (error) {
              return sendJson(res, 503, {
                error: String(error?.message || error).slice(0, 300),
                code: 'MACRO_SOURCES_UNAVAILABLE',
              });
            }
          })(req, res, next);
        }

        return next();
      } catch (error) {
        return sendJson(res, 500, {
          error: String(error?.message || error).slice(0, 300),
        });
      }
    });
  };
  return {
    name: 'macro-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
