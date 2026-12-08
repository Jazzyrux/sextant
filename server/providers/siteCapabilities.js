import {
  CAPABILITIES_PATH,
  capabilitiesDocument,
} from '../site/capabilities.mjs';

/**
 * `GET /api/capabilities` on the local server.
 *
 * The local server implements every route it publishes, so its document reports
 * them all enabled — the reason a `disabled` entry exists is precisely that the
 * published site cannot provide the service behind it. The front reads the same
 * document in both editions, so a panel's "off" state cannot be forgotten
 * locally and discovered in production.
 */
export function siteCapabilitiesProxy() {
  /** Serve the document on a dev server and on a built preview alike. */
  const install = (server) => {
    server.middlewares.use(CAPABILITIES_PATH, (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(capabilitiesDocument({ local: true })));
    });
  };
  return {
    name: 'site-capabilities',
    configureServer: install,
    configurePreviewServer: install,
  };
}
