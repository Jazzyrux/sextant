/**
 * Couche 4 — les routes /health et /etat. Elles écrivent la réponse, elles ne
 * décident rien.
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

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}

/** Heure UTC d'un instant ISO, ou null. */
function clock(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.toISOString().slice(11, 19)} UTC`;
}

/** « il y a 12 s », « il y a 4 min », « — ». */
function age(iso) {
  if (!iso) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 90) return `il y a ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return `il y a ${hours} h`;
}

/** La page d'état : quatre services, allumé ou éteint, dernier contact. */
export function renderStatusHtml(view) {
  const up = view.rows.filter((row) => row.state === 'up').length;
  const down = view.rows.length - up;
  const banner =
    down === 0
      ? `${up} services allumés`
      : `${up} allumé${up > 1 ? 's' : ''} · ${down} éteint${down > 1 ? 's' : ''}`;
  const rows = view.rows
    .map((row) => {
      const detail = [
        row.port ? `port ${row.port}` : null,
        row.lastContactAt
          ? `dernier contact ${clock(row.lastContactAt)} (${age(row.lastContactAt)})`
          : 'aucun contact enregistré',
      ]
        .filter(Boolean)
        .join(' · ');
      const hint =
        row.state === 'up'
          ? escapeHtml(row.role)
          : row.url
            ? `sonde ${escapeHtml(row.url)} injoignable${row.error ? ` (${escapeHtml(row.error)})` : ''}`
            : 'adresse non configurée';
      return `      <li class="row ${row.state}">
        <span class="dot" aria-hidden="true"></span>
        <div class="body">
          <div class="line">
            <span class="name">${escapeHtml(row.label)}</span>
            <span class="state">${row.state === 'up' ? 'allumé' : 'éteint'}</span>
          </div>
          <div class="hint">${hint}</div>
          <div class="meta">${escapeHtml(detail)}</div>
        </div>
      </li>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="15">
<title>Sextant — état</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 20px 16px 32px; min-height: 100vh;
    background: #0b0f14; color: #e8edf3;
    font: 16px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  main { max-width: 560px; margin: 0 auto; }
  header { margin-bottom: 18px; }
  h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.01em; }
  .sub { margin: 0; color: #8b98a6; font-size: 13px; }
  .banner {
    margin: 16px 0; padding: 12px 14px; border-radius: 14px;
    background: #121a23; border: 1px solid #1e2a36; font-weight: 600;
  }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
  .row {
    display: flex; gap: 12px; align-items: flex-start;
    padding: 14px; border-radius: 14px;
    background: #111820; border: 1px solid #1c2733;
  }
  .dot {
    width: 10px; height: 10px; border-radius: 50%; margin-top: 6px; flex: 0 0 auto;
    background: #5b6672;
  }
  .row.up .dot { background: #35d07f; box-shadow: 0 0 0 4px rgba(53, 208, 127, 0.16); }
  .row.down .dot { background: #ff5d5d; box-shadow: 0 0 0 4px rgba(255, 93, 93, 0.14); }
  .body { min-width: 0; flex: 1 1 auto; }
  .line { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .name { font-weight: 650; }
  .state { font-size: 13px; font-weight: 600; }
  .row.up .state { color: #35d07f; }
  .row.down .state { color: #ff7b7b; }
  .hint { color: #9aa7b4; font-size: 13px; overflow-wrap: anywhere; }
  .meta { color: #6f7d8b; font-size: 12px; margin-top: 4px; }
  footer { margin-top: 18px; color: #6f7d8b; font-size: 12px; }
  a { color: #7db6ff; }
</style>
</head>
<body>
<main>
  <header>
    <h1>État de Sextant</h1>
    <p class="sub">Publication unique · commit ${escapeHtml(view.commit)}</p>
  </header>
  <p class="banner">${escapeHtml(banner)}</p>
  <ul>
${rows}
  </ul>
  <footer>
    Page lue à ${escapeHtml(clock(view.checkedAt) ?? '—')}. Elle se recharge toutes les 15 s.
    Faits bruts : <a href="/health">/health</a> · Application : <a href="/">/</a>
  </footer>
</main>
</body>
</html>
`;
}

/**
 * `/etat` (et `/status`) — la page d'état, servie par la publication unique.
 * Elle répond 200 même quand un service est éteint : c'est la page qui dit la
 * vérité, pas une erreur de transport.
 */
export function statusPlugin(statusBody) {
  const handler = async (_req, res) => {
    const payload = renderStatusHtml(await statusBody());
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  };
  return {
    name: 'sextant-status',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = String(req.url || '').split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
        if (pathname !== '/etat' && pathname !== '/status') return next();
        handler(req, res).catch(next);
      });
    },
  };
}
