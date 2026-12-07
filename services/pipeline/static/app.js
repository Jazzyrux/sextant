const $ = (selector) => document.querySelector(selector);
const numberFormat = new Intl.NumberFormat('fr-FR');

let lastStatus = null;

function count(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numberFormat.format(numeric) : '—';
}

function list(payload, ...keys) {
  if (Array.isArray(payload)) return payload;
  for (const key of keys)
    if (Array.isArray(payload?.[key])) return payload[key];
  return [];
}

async function getJson(path, timeoutMs = 25_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      cache: 'no-store',
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload.error || `HTTP ${response.status}`);
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

function toast(message, bad = false) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.toggle('bad', bad);
  node.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('show'), 4200);
}

function renderStatus(status) {
  const catalog = status.catalog || {};
  const pages = Number(catalog.pages) || 0;
  const nextPage = Number(catalog.nextPage) || 0;
  const percent = pages
    ? Math.min(100, Math.round((nextPage / pages) * 100))
    : 0;

  $('#tile-pages').textContent = `${count(nextPage)} / ${count(pages)}`;
  $('#tile-pages-note').textContent = catalog.complete
    ? 'catalogue complet'
    : 'curseur du catalogue';
  $('#tile-scanned').textContent =
    `${count(catalog.scanned)} / ${count(catalog.total)}`;
  $('#tile-scanned-note').textContent =
    `${count(catalog.withResources)} avec ressource`;
  $('#tile-read').textContent = count(catalog.read);
  $('#tile-read-note').textContent =
    `${count(catalog.withPoints)} avec points · ${count(
      catalog.unreadable,
    )} illisibles`;
  $('#tile-verdicts').textContent =
    `${count(catalog.skipped)} / ${count(catalog.staged)}`;
  $('#tile-verdicts-note').textContent =
    `${count(catalog.layers?.length)} couches nommées`;

  $('#progress-bar').style.width = `${percent}%`;
  $('#progress-label').textContent = `${percent}% · page ${count(nextPage)}`;
  $('#readiness').textContent = catalog.readiness || 'Catalogue sans relevé';
  $('#catalog-source').textContent = catalog.source || 'data.gouv.fr';

  renderLayers(list(catalog, 'layers'), list(catalog, 'stagedLayers'));

  const worker = status.worker || {};
  $('#stamp-worker').textContent = worker.enabled
    ? `worker ${worker.lastError ? 'en erreur' : 'actif'}`
    : 'worker arrêté';
  $('#stamp-time').textContent = new Date().toLocaleTimeString('fr-FR');
  $('#health-dot').className =
    `dot ${status.starnet?.reachable ? 'ok' : 'bad'}`;
  $('#health-text').textContent = status.starnet?.reachable
    ? `starnet · ${new Date().toLocaleTimeString('fr-FR')}`
    : 'starnet injoignable';
}

function renderLayers(layers, staged) {
  const fill = (container, rows, empty) => {
    if (!rows.length) {
      container.innerHTML = `<div class="empty">${empty}</div>`;
      return;
    }
    container.replaceChildren(
      ...rows.slice(0, 10).map((row) => {
        const node = document.createElement('div');
        node.className = 'row';
        const name = String(row.title || row.dataset || row.id || '').slice(
          0,
          100,
        );
        node.innerHTML = `
          <span class="code">${String(row.id || row.country || '—').slice(0, 8)}</span>
          <span class="name" title="${name.replaceAll('"', '&quot;')}">${name}</span>
          <span class="meta">${count(row.points)} pts</span>`;
        return node;
      }),
    );
  };
  fill($('#layers'), layers, 'Aucune couche pour l’instant.');
  fill($('#staged'), staged, 'Rien en attente de décision.');
  $('#layers-count').textContent = `${layers.length} couche(s)`;
  $('#staged-count').textContent = `${staged.length} en revue`;
}

function renderDatasets(payload) {
  const rows = list(payload, 'datasets', 'rows');
  const body = $('#datasets');
  $('#datasets-count').textContent = `${count(payload?.total)} entrée(s)`;
  if (!rows.length) {
    body.innerHTML =
      '<tr><td colspan="5" class="empty">Catalogue vide.</td></tr>';
    return;
  }
  body.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement('tr');
      const status = String(row.status || 'queued');
      tr.innerHTML = `
        <td class="meta">${String(row.id || '').slice(0, 8)}</td>
        <td class="title" title="${String(row.title || '').replaceAll('"', '&quot;')}">${String(
          row.title || '—',
        ).slice(0, 130)}</td>
        <td>${String(row.org || '—').slice(0, 60)}</td>
        <td>${(row.formats || []).join(', ') || '—'}</td>
        <td><span class="pill ${status}">${status}</span></td>`;
      return tr;
    }),
  );
}

function renderLog(text) {
  $('#log').textContent = text || 'Aucune ligne pour l’instant.';
}

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ],
  );

function renderCkan(status) {
  const runs = list(status, 'runs');
  const records = Number(status?.records) || 0;
  $('#ckan-stamp').textContent = status?.available
    ? `silo · ${count(records)} ligne(s)`
    : 'silo vide';
  $('#ckan-count').textContent =
    `${count(status?.portals?.length)} portail(s) · ${count(
      runs.length,
    )} passage(s)`;
  const summary = $('#ckan-summary');
  if (!runs.length) {
    summary.innerHTML =
      '<div class="empty">Aucune extraction CKAN pour l’instant. Le silo ne crée aucune ligne avant d’avoir lu une ressource.</div>';
    return;
  }
  const last = runs[0];
  const when = last.startedAt
    ? new Date(last.startedAt).toLocaleString('fr-FR')
    : '—';
  summary.innerHTML = `
    <div class="ckan-line"><b>Dernier passage</b> · ${esc(when)} · ${esc(
      last.status || '—',
    )} · ${esc(last.portal || '—')}</div>
    <div class="ckan-line">Lignes lues <b>${count(last.rowsRead)}</b> · nouvelles <b>${count(
      last.rowsNew,
    )}</b> · doublons <b>${count(last.rowsDuplicate)}</b></div>
    <div class="ckan-line">Entreprises <b>${count(last.companies)}</b> · insérées <b>${count(
      last.inserted,
    )}</b> · rapprochées <b>${count(last.matched)}</b> · sans fiche <b>${count(
      last.unmapped,
    )}</b></div>
    ${
      last.error
        ? `<div class="ckan-line"><span class="meta">Erreur : ${esc(last.error)}</span></div>`
        : ''
    }`;
}

function renderCkanCatalog(payload) {
  const rows = list(payload, 'datasets');
  $('#ckan-count').textContent = `catalogue · ${count(payload?.total)} jeu(x)`;
  const summary = $('#ckan-summary');
  if (!rows.length) {
    summary.innerHTML =
      '<div class="empty">Aucun jeu dans cette réponse.</div>';
    return;
  }
  summary.innerHTML = rows
    .slice(0, 12)
    .map(
      (row) => `
      <div class="ckan-line"><b>${esc(row.title || row.name || row.id)}</b>
        <span class="meta"> · ${esc(row.organisation || '—')} · ${count(
          row.resources,
        )} ressource(s) ${esc((row.formats || []).join(', '))}</span></div>`,
    )
    .join('');
}

let mcpLoaded = false;

function renderMcp(payload) {
  const tools = list(payload, 'tools');
  $('#mcp-stamp').textContent = `${
    payload?.server?.name || 'pipeline'
  } · ${payload?.server?.version || '—'}`;
  const sources = list(payload, 'sources');
  $('#mcp-count').textContent = `${count(tools.length)} outil(s) · ${count(
    sources.length,
  )} source(s)`;
  if (!tools.length) {
    $('#mcp-tools').innerHTML =
      '<div class="empty">Le serveur MCP n’expose aucun outil.</div>';
    return;
  }
  const select = $('#mcp-tool');
  const current = select.value;
  select.replaceChildren(
    ...tools.map((tool) => {
      const option = document.createElement('option');
      option.value = String(tool.name || '');
      option.textContent = tool.title
        ? `${tool.name} — ${tool.title}`
        : String(tool.name || '');
      option.title = String(tool.description || '');
      return option;
    }),
  );
  if (current) select.value = current;
  $('#mcp-tools').innerHTML = tools
    .map(
      (tool) => `
      <div class="ckan-line"><b>${esc(tool.name)}</b>
        <span class="meta"> · ${esc(String(tool.description || '').slice(0, 200))}</span></div>`,
    )
    .join('');
}

async function loadMcp() {
  try {
    renderMcp(await getJson('/api/pipeline/mcp', 30_000));
    mcpLoaded = true;
  } catch (error) {
    mcpLoaded = false;
    $('#mcp-stamp').textContent = 'MCP indisponible';
    $('#mcp-tools').innerHTML = `<div class="empty">${esc(
      String(error?.message || error),
    )}</div>`;
  }
}

async function refresh() {
  try {
    const status = await getJson('/api/pipeline/status');
    lastStatus = status;
    renderStatus(status);
    const datasets = await getJson('/api/pipeline/datasets?limit=25');
    renderDatasets(datasets);
    const log = await getJson('/api/pipeline/log?lines=40');
    renderLog(log.log);
    try {
      renderCkan(await getJson('/api/pipeline/ckan/status', 12_000));
    } catch {
      $('#ckan-stamp').textContent = 'silo indisponible';
    }
    if (!mcpLoaded) await loadMcp();
  } catch (error) {
    $('#health-dot').className = 'dot bad';
    $('#health-text').textContent = 'pipeline injoignable';
    toast(String(error?.message || error), true);
  }
}

async function command(kind) {
  const routes = {
    scan: [
      '/api/pipeline/scan',
      { pages: 5 },
      (body) => `${body.scanned ?? 0} page(s) scannée(s)`,
    ],
    run: [
      '/api/pipeline/run',
      { limit: 3 },
      (body) =>
        `${body.run?.attempted ?? 0} jeu(x) lu(s), ${body.run?.points ?? 0} point(s)`,
    ],
    review: [
      '/api/pipeline/run',
      { limit: 3, force: true },
      (body) => `${body.run?.attempted ?? 0} jeu(x) en revue relu(s)`,
    ],
  };
  const [path, body, summary] = routes[kind];
  const button = document.querySelector(`[data-command="${kind}"]`);
  if (button) button.disabled = true;
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload.error || `HTTP ${response.status}`);
    toast(summary(payload));
    await refresh();
  } catch (error) {
    toast(String(error?.message || error), true);
  } finally {
    if (button) button.disabled = false;
  }
}

for (const button of document.querySelectorAll('[data-command]'))
  button.addEventListener('click', () => command(button.dataset.command));

$('#ckan-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const portal = $('#ckan-portal').value.trim();
  const query = $('#ckan-query').value.trim();
  const country = $('#ckan-country').value.trim();
  const all = $('#ckan-all').checked;
  if (!portal) return toast('Indiquez un portail CKAN', true);
  if (!query && !all)
    return toast('Indiquez une requête ou cochez « tout le catalogue »', true);
  const button = $('#ckan-extract');
  button.disabled = true;
  button.textContent = 'Extraction…';
  try {
    const response = await fetch('/api/pipeline/ckan/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ portal, q: query, country: country || null, all }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload.error || `HTTP ${response.status}`);
    if (payload.ok === false)
      throw new Error(payload.reason || 'extraction interrompue');
    toast(
      `${count(payload.rowsRead)} ligne(s) lue(s), ${count(
        payload.inserted,
      )} entreprise(s) insérée(s), ${count(payload.matched)} rapprochée(s)`,
    );
    await refresh();
  } catch (error) {
    toast(String(error?.message || error), true);
  } finally {
    button.disabled = false;
    button.textContent = 'Extraire tout';
  }
});

$('#ckan-catalog').addEventListener('click', async () => {
  const portal = $('#ckan-portal').value.trim();
  if (!portal) return toast('Indiquez un portail CKAN', true);
  const button = $('#ckan-catalog');
  button.disabled = true;
  try {
    const params = new URLSearchParams({ portal, limit: '12' });
    const query = $('#ckan-query').value.trim();
    if (query) params.set('q', query);
    renderCkanCatalog(
      await getJson(`/api/pipeline/ckan/catalog?${params}`, 90_000),
    );
  } catch (error) {
    toast(String(error?.message || error), true);
  } finally {
    button.disabled = false;
  }
});

$('#mcp-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const tool = $('#mcp-tool').value;
  if (!tool) return toast('Choisissez un outil MCP', true);
  let args = {};
  const raw = $('#mcp-args').value.trim();
  if (raw) {
    try {
      args = JSON.parse(raw);
    } catch {
      return toast('Arguments JSON illisibles', true);
    }
    if (!args || typeof args !== 'object' || Array.isArray(args))
      return toast('Les arguments doivent être un objet JSON', true);
  }
  const button = $('#mcp-call');
  button.disabled = true;
  button.textContent = 'Appel…';
  try {
    const response = await fetch('/api/pipeline/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tool, arguments: args }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(payload.error || `HTTP ${response.status}`);
    const result = payload.result || {};
    const text = result.structuredContent
      ? JSON.stringify(result.structuredContent, null, 2)
      : result.content?.[0]?.text || JSON.stringify(payload, null, 2);
    $('#mcp-result').textContent = String(text).slice(0, 20_000);
    toast(
      payload.ok ? `${tool} exécuté` : `${tool} a renvoyé une erreur`,
      !payload.ok,
    );
  } catch (error) {
    toast(String(error?.message || error), true);
  } finally {
    button.disabled = false;
    button.textContent = 'Appeler l’outil';
  }
});

refresh();
setInterval(refresh, 30_000);
