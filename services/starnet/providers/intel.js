import { sameSiteGated } from '../../../server/providers/common/same-site.js';
import { businessBilling, businessIntel as intel } from './businesses.js';
import { jsonBody, sendJson } from './http.js';

/**
 * `/api/intel/*` — studies, routes, sectorisation, reference comparison and the
 * owner's own datasets.
 *
 * Reads are open to the local app; anything that builds or writes (a graph, a
 * source declaration, an analysis run) goes through the same-site gate.
 */

function fail(res, error) {
  return sendJson(res, error.status || 400, {
    error: String(error?.message || error).slice(0, 300),
    code: error.code || null,
  });
}

/** @returns {import('vite').Plugin} */
export function intelProxy() {
  const install = (server) => {
    server.middlewares.use('/api/intel', async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const route = url.pathname.replace(/\/+$/, '') || '/';
      const segments = route.split('/').filter(Boolean);
      const query = Object.fromEntries(url.searchParams);
      try {
        if (req.method === 'GET' && route === '/summary') {
          const intelInstance = intel();
          const graphs = intelInstance.graphs(10);
          const sources = intelInstance.sources();
          const studies = intelInstance.studies({ limit: 10 }).studies;
          const counters = intelInstance.studyCounters();
          const book = intelInstance.bookSummary();
          const reference = intelInstance.reference();
          const blockers = [];
          if (book.realRows === 0)
            blockers.push({
              count: 0,
              source: book.source,
              reason: `0 fiche réelle dans le carnet${book.demoRows ? ` (${book.demoRows} ligne(s) DÉMO exclue(s))` : ''} ; les séries de référence du dépôt restent servies.`,
            });
          if (!graphs.length && !studies.length && !sources.sources.length)
            blockers.push({
              count: 0,
              source: '.gev/intel.sqlite',
              reason: '0 graphe, 0 étude et 0 source déclarée dans le dépôt intel.',
            });
          return sendJson(res, 200, {
            graphs,
            sources,
            studies,
            counters,
            book,
            reference: {
              cities: reference.referenceCities,
              locatedCities: reference.locatedReferenceCities,
              observedRows: reference.observedRows,
              excludedDemoRows: reference.excludedDemoRows,
              label: reference.label,
              source: reference.source,
            },
            blockers,
          });
        }

        if (req.method === 'GET' && route === '/graphs')
          return sendJson(res, 200, {
            graphs: intel().graphs(Number(query.limit) || 30),
          });

        if (
          req.method === 'GET' &&
          segments[0] === 'graph' &&
          segments.length === 2
        ) {
          const found = intel().graph(decodeURIComponent(segments[1]));
          if (!found) return sendJson(res, 404, { error: 'Unknown study' });
          return sendJson(res, 200, found);
        }

        if (req.method === 'GET' && route === '/territory')
          return sendJson(
            res,
            200,
            intel().territory({
              sector: query.sector || null,
              country: query.country || null,
              cellKm: Number(query.cellKm) || 2,
            }),
          );

        if (req.method === 'GET' && route === '/reference')
          return sendJson(
            res,
            200,
            intel().reference({
              sector: query.sector || null,
              country: query.country || null,
              weight: query.weight === 'gdp' ? 'gdp' : 'population',
            }),
          );

        if (req.method === 'GET' && route === '/sources')
          return sendJson(res, 200, intel().sources());

        if (req.method === 'GET' && route === '/facts') {
          if (!query.entity)
            return sendJson(res, 400, { error: 'entity is required' });
          return sendJson(res, 200, intel().facts(query.entity));
        }

        if (req.method === 'GET' && route === '/studies')
          return sendJson(
            res,
            200,
            intel().studies({
              kind: query.kind || null,
              limit: Number(query.limit) || 30,
            }),
          );

        if (req.method === 'GET' && route === '/studies/counters')
          return sendJson(res, 200, intel().studyCounters());

        if (
          req.method === 'GET' &&
          segments[0] === 'studies' &&
          segments.length === 2 &&
          segments[1] !== 'counters'
        ) {
          const found = intel().study(decodeURIComponent(segments[1]));
          if (!found) return sendJson(res, 404, { error: 'Unknown study' });
          return sendJson(res, 200, found);
        }

        if (req.method === 'POST' && route === '/studies') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            let billing = null;
            try {
              billing = businessBilling();
              const quota = billing.guard('studies', 1);
              if (!quota.ok && quota.enforce)
                return sendJson(res, 402, {
                  error: quota.reason,
                  code: 'QUOTA_EXCEEDED',
                  quota,
                });
            } catch {
              // A broken meter must not block a study.
            }
            try {
              const result = intel().createStudy({
                kind: body.kind,
                subject: body.subject,
              });
              try {
                billing?.charge('studies', 1, {
                  kind: body.kind,
                  studyId: result.id,
                });
              } catch {
                // Usage is best-effort here too.
              }
              return sendJson(res, 201, result);
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/graph') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            let billing = null;
            try {
              billing = businessBilling();
              const quota = billing.guard('studies', 1);
              if (!quota.ok && quota.enforce)
                return sendJson(res, 402, {
                  error: quota.reason,
                  code: 'QUOTA_EXCEEDED',
                  quota,
                });
            } catch {
              // A broken meter must not block a study.
            }
            try {
              const study = intel().graphify(body.subject, {
                save: body.save !== false,
              });
              try {
                billing?.charge('studies', 1, {
                  subject: body.subject?.type || 'company',
                });
              } catch {
                // Usage is best-effort here too.
              }
              return sendJson(res, 200, study);
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        if (req.method === 'POST' && route === '/similar') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            return sendJson(res, 200, {
              similar: intel().similar(
                body.subject || {},
                Number(body.limit) || 10,
              ),
            });
          })(req, res);
        }

        if (req.method === 'GET' && route === '/tour')
          return sendJson(
            res,
            200,
            intel().tour({
              ids: query.ids ? String(query.ids).split(',') : null,
              sector: query.sector || null,
              city: query.city || null,
              speedKmH: Number(query.speedKmH) || 40,
              maxStops: Number(query.maxStops) || 40,
              returnToStart: query.returnToStart === '1',
            }),
          );

        if (req.method === 'POST' && route === '/tour') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            return sendJson(res, 200, intel().tour(body || {}));
          })(req, res);
        }

        if (req.method === 'POST' && route === '/sources') {
          return sameSiteGated(async () => {
            const body = await jsonBody(req, res);
            if (!body) return undefined;
            let billing = null;
            try {
              billing = businessBilling();
              const quota = billing.guard('sources', 1);
              if (!quota.ok && quota.enforce)
                return sendJson(res, 402, {
                  error: quota.reason,
                  code: 'QUOTA_EXCEEDED',
                  quota,
                });
            } catch {
              // Same rule: metering never takes the feature down.
            }
            try {
              return sendJson(res, 201, {
                source: intel().declareSource(body),
              });
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        if (
          req.method === 'DELETE' &&
          segments[0] === 'sources' &&
          segments.length === 2
        ) {
          return sameSiteGated(async () => {
            const removed = intel().removeSource(
              decodeURIComponent(segments[1]),
            );
            if (!removed)
              return sendJson(res, 404, { error: 'Unknown source' });
            return sendJson(res, 200, { removed: true });
          })(req, res);
        }

        if (
          req.method === 'POST' &&
          segments[0] === 'sources' &&
          segments[2] === 'analyze'
        ) {
          return sameSiteGated(async () => {
            try {
              return sendJson(
                res,
                200,
                await intel().analyzeSource(decodeURIComponent(segments[1])),
              );
            } catch (error) {
              return fail(res, error);
            }
          })(req, res);
        }

        return next();
      } catch (error) {
        return fail(res, error);
      }
    });
  };
  return {
    name: 'intel-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
