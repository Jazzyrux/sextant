/**
 * Couche 4 — la route /health. Elle écrit la réponse, elle ne décide rien.
 */

/**
 * `/health` middleware. Installed on the preview server before its static
 * handler, so it answers before the SPA fallback.
 */
export function healthPlugin(healthBody) {
  const handler = async (_req, res) => {
    const payload = JSON.stringify(await healthBody());
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  };
  return {
    name: 'sextant-health',
    configurePreviewServer(server) {
      server.middlewares.use('/health', handler);
    },
  };
}
