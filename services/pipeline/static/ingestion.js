const $ = (selector) => document.querySelector(selector);
const numberFormat = new Intl.NumberFormat('fr-FR');

const STATE_LABEL = {
  waiting: 'en attente',
  downloading: 'téléchargement',
  reading: 'lecture',
  validating: 'validation',
  validated: 'validée',
  completed: 'terminée',
  error: 'erreur',
};

function count(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numberFormat.format(numeric) : '—';
}

function bytes(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return '—';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let size = numeric;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit >= 3 ? 2 : 1)} ${units[unit]}`;
}

function className(state) {
  if (state === 'validated' || state === 'completed') return 'read';
  if (state === 'downloading' || state === 'validating') return 'staged';
  if (state === 'error') return 'skipped';
  return '';
}

async function getJson(path, timeoutMs = 30_000) {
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

function renderChain(cnpj) {
  const files = cnpj.files || [];
  const total = Number(cnpj.total) || files.length || 10;
  const done = Number(cnpj.completedCount) || 0;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const current = cnpj.current || {};

  $('#tile-archive').textContent = current.name
    ? current.name.replace(/\.zip$/i, '')
    : '—';
  $('#tile-archive-note').textContent = current.name
    ? `${STATE_LABEL[current.state] || current.state} · ${count(
        Number(current.index) + 1,
      )} / ${total}`
    : 'aucune archive en cours';
  $('#tile-read').textContent = count(current.lineOffset);
  $('#tile-inserted').textContent = count(current.rowsInserted);
  $('#tile-inserted-note').textContent = `${count(
    current.rowsSkipped,
  )} écartée(s) dans cette archive`;
  $('#tile-rate').textContent = count(Math.round(cnpj.rate?.rowsPerSecond || 0));
  $('#tile-rate-note').textContent = cnpj.rate?.rowsPerSecond
    ? `mesuré sur ${Math.round(cnpj.rate.windowSeconds || 0)} s`
    : 'pas encore de lot récent';
  $('#tile-done').textContent = `${done}`;
  $('#tile-done-note').textContent = `sur ${total}`;

  $('#progress-bar').style.width = `${percent}%`;
  $('#chain-stamp').textContent = `${percent}% · ${done} / ${total}`;
  $('#chain-title').textContent = current.name
    ? `${current.name} — ${STATE_LABEL[current.state] || current.state}`
    : 'Chaîne sans archive en cours';
  $('#chain-db').textContent = cnpj.db || '—';

  const body = $('#chain');
  if (!files.length) {
    body.innerHTML =
      '<tr><td colspan="9" class="empty">Aucune archive dans la file.</td></tr>';
    return;
  }
  body.replaceChildren(
    ...files.map((file, index) => {
      const state = String(file.state || 'waiting');
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="meta">${count((file.index ?? index) + 1)}</td>
        <td>${String(file.name || '—')}</td>
        <td><span class="pill ${className(state)}">${
          STATE_LABEL[state] || state
        }</span></td>
        <td>${count(file.lineOffset)}</td>
        <td>${count(file.rowsInserted)}</td>
        <td>${count(file.rowsSkipped)}</td>
        <td class="meta">${file.sha256 ? String(file.sha256).slice(0, 12) : '—'}</td>
        <td class="meta">${file.archiveRemoved ? 'supprimée' : bytes(file.bytes)}</td>
        <td class="meta">${
          file.validatedAt
            ? new Date(file.validatedAt).toLocaleString('fr-FR')
            : '—'
        }</td>`;
      return tr;
    }),
  );
}

function renderCounts(payload, measured) {
  const expected = Number(payload.cnpj?.expectedRows) || 0;
  const box = $('#counts');
  const rows = [
    ['Reçus des workers (avant)', count(payload.cnpj?.firstSourceRows)],
    ['Reçus des workers (après)', count(expected)],
    ['Somme des insertions', count(payload.cnpj?.insertedTotal)],
  ];
  if (measured && Number.isFinite(Number(measured.count))) {
    rows.push(['COUNT(*) mesuré en SQL', count(measured.count)]);
    const from = Number(measured.expectedFrom);
    const to = Number(measured.expectedTo);
    // Le COUNT lit pendant que la chaîne écrit : il vaut concordance si le
    // résultat tombe dans la fourchette des compteurs encadrant la mesure.
    const match = Number.isFinite(from)
      ? Number(measured.count) >= from && Number(measured.count) <= to
      : Number(measured.count) === expected;
    if (Number.isFinite(from) && Number.isFinite(to) && to > from)
      rows.push(['Attendu pendant la mesure', `${count(from)} → ${count(to)}`]);
    $('#count-verdict').textContent = match ? 'concordant' : 'écart mesuré';
    $('#count-note').textContent = `mesure du ${new Date(
      measured.at,
    ).toLocaleString('fr-FR')}`;
  } else {
    $('#count-verdict').textContent = measured?.running
      ? 'mesure en cours…'
      : 'non mesuré';
  }
  box.replaceChildren(
    ...rows.map(([label, value]) => {
      const node = document.createElement('div');
      node.className = 'row';
      node.innerHTML = `<span class="name">${label}</span><span class="meta">${value}</span>`;
      return node;
    }),
  );
}

function renderArmy(armies) {
  const box = $('#army');
  const runner = armies?.runner || {};
  const country = armies?.countries || {};
  const enabled = Boolean(armies?.enabled) || Boolean(runner.alive);
  $('#army-state').textContent = enabled ? 'armée active' : 'armée désactivée';
  $('#army-stamp').textContent = enabled ? 'en marche' : 'hors service';
  const rows = [
    ['Lanceur détaché', runner.pid ? `PID ${runner.pid}` : 'aucun'],
    ['Processus vivant', runner.alive ? 'oui' : 'non'],
    ['Dernier cycle', runner.lastCycleAt ? new Date(runner.lastCycleAt).toLocaleString('fr-FR') : '—'],
    ['Cycles enregistrés', count(runner.cycles)],
    ['Pays complets (census)', count(country.complete)],
    ['Pays partiels', count(country.partial)],
    ['Pays bloqués', count(country.blocked)],
  ];
  box.replaceChildren(
    ...rows.map(([label, value]) => {
      const node = document.createElement('div');
      node.className = 'row';
      node.innerHTML = `<span class="name">${label}</span><span class="meta">${value}</span>`;
      return node;
    }),
  );
}

let measured = null;

async function refresh() {
  try {
    const payload = await getJson('/api/pipeline/ingestion');
    const cnpj = payload.cnpj || {};
    renderChain(cnpj);
    renderCounts(payload, measured);
    renderArmy(payload.armies);
    $('#tile-disk').textContent = bytes(payload.disk?.freeBytes);
    $('#tile-disk-note').textContent = payload.disk
      ? `sur ${bytes(payload.disk.totalBytes)}`
      : 'inconnu';
    $('#stamp-state').textContent = cnpj.errors?.length
      ? `chaîne — ${cnpj.errors.length} erreur(s)`
      : 'chaîne — sans erreur';
    $('#stamp-time').textContent = new Date().toLocaleTimeString('fr-FR');
    $('#health-dot').className = `dot ${cnpj.errors?.length ? 'bad' : 'ok'}`;
    $('#health-text').textContent = cnpj.errors?.length
      ? cnpj.errors[0]
      : `superviseur ${payload.supervisor?.alive ? 'vivant' : 'arrêté'}`;
    const log = await getJson('/api/pipeline/ingestion/log?lines=18');
    $('#log').textContent = log.log || '—';
  } catch (error) {
    $('#health-dot').className = 'dot bad';
    $('#health-text').textContent = String(error?.message || error).slice(0, 90);
    toast(String(error?.message || error), true);
  }
}

$('#count-run').addEventListener('click', async () => {
  const button = $('#count-run');
  button.disabled = true;
  measured = { running: true };
  renderCounts({ cnpj: {} }, measured);
  try {
    measured = await getJson('/api/pipeline/ingestion/count', 300_000);
    toast(`COUNT(*) = ${count(measured.count)}`);
  } catch (error) {
    measured = null;
    toast(String(error?.message || error), true);
  } finally {
    button.disabled = false;
    void refresh();
  }
});

void refresh();
setInterval(refresh, 5000);
