const state = { data: null, space: 'observations' };
const panel = document.querySelector('#panel');
const summary = document.querySelector('#summary');
const source = document.querySelector('#source');
const generated = document.querySelector('#generated');
const dialog = document.querySelector('#mission-dialog');
const missionTitle = document.querySelector('#mission-title');
const missionBody = document.querySelector('#mission-body');

const fmt = (value) =>
  value === null || value === undefined
    ? '—'
    : Number(value).toLocaleString('fr-FR');
const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const list = (items) =>
  Array.isArray(items) && items.length
    ? `<ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
    : '<p>—</p>';

function statusChip(status) {
  const value = String(status || 'unknown');
  return `<span class="chip ${esc(value)}">${esc(value)}</span>`;
}

function metric(label, value) {
  return `<div class="metric"><b>${fmt(value)}</b><span>${esc(label)}</span></div>`;
}

function renderSummary() {
  const s = state.data.summary;
  summary.innerHTML = [
    ['Lignes au carnet', s.bookRows],
    ['Sources', s.sources],
    ['Agents', s.agents],
    ['Missions', s.missions],
  ]
    .map(
      ([label, value]) =>
        `<div class="stat"><b>${fmt(value)}</b><span>${esc(label)}</span></div>`,
    )
    .join('');
  const stamp = state.data.asOf || state.data.coverageAt;
  source.textContent = `Instantané du ${new Date(stamp).toLocaleString('fr-FR')}`;
  const live = state.data.measuredAt?.liveSource;
  generated.textContent = `Couverture : ${state.data.coverageAt || 'absente'} · Cockpit : ${state.data.asOf}${live ? ` · reçu import : ${live}` : ''}`;
}

function renderObservations(space) {
  const rows = (space.sources || [])
    .map(
      (item) => `<tr>
        <td><b>${esc(item.label)}</b><br><small>${esc(item.id)}${item.country ? ` · ${esc(item.country)}` : ''}</small></td>
        <td>${statusChip(item.status)}${item.live ? '<br><small>reçu import</small>' : ''}</td>
        <td class="num">${fmt(item.censusRows)}</td>
        <td class="num">${fmt(item.promotedRows)}</td>
        <td class="num">${fmt(item.locatedRows)}</td>
        <td class="num">${fmt(item.duplicateNameRows)}</td>
        <td>${esc(item.licence || '—')}${item.lastError ? `<br><small>${esc(item.lastError)}</small>` : ''}</td>
      </tr>`,
    )
    .join('');
  return `<div class="panel-head"><div><h2>${esc(space.label)}</h2><p>${esc(space.question)}</p></div></div>
    <div class="grid">${space.metrics.map((m) => metric(m.label, m.value)).join('')}</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Source</th><th>État</th><th>Recensement</th><th>Promues</th><th>Localisées</th><th>Homonymes</th><th>Licence / erreur</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">Aucune source mesurée.</td></tr>'}</tbody>
    </table></div>
    <p class="note">${esc(space.note)} <br><small>Preuve : ${esc(space.evidence)}</small></p>`;
}

function renderCapabilities(space) {
  const providers = Object.entries(space.agentsByProvider || {})
    .sort((left, right) => right[1] - left[1])
    .map(
      ([name, count]) =>
        `<tr><td>${esc(name)}</td><td class="num">${fmt(count)}</td></tr>`,
    )
    .join('');
  const models = Object.entries(space.agentsByModel || {})
    .sort((left, right) => right[1] - left[1])
    .map(
      ([name, count]) =>
        `<tr><td>${esc(name)}</td><td class="num">${fmt(count)}</td></tr>`,
    )
    .join('');
  const plans = (space.plans || [])
    .map(
      (plan) => `<tr>
        <td>${esc(plan.name)}</td>
        <td>${esc(plan.tagline || '—')}</td>
        <td class="num">${plan.priceCents === null ? 'sur devis' : `${fmt(plan.priceCents / 100)} €`}</td>
        <td class="num">${plan.companies === null ? 'illimité' : fmt(plan.companies)}</td>
        <td class="num">${plan.queries === null ? 'illimité' : fmt(plan.queries)}</td>
      </tr>`,
    )
    .join('');
  return `<div class="panel-head"><div><h2>${esc(space.label)}</h2><p>${esc(space.question)}</p></div></div>
    <div class="grid">${space.metrics.map((m) => metric(m.label, m.value)).join('')}</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Provider</th><th>Agents</th></tr></thead><tbody>${providers || '<tr><td colspan="2">Aucun provider déclaré.</td></tr>'}</tbody>
    </table></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Modèle</th><th>Agents</th></tr></thead><tbody>${models || '<tr><td colspan="2">Aucun modèle déclaré.</td></tr>'}</tbody>
    </table></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Offre</th><th>Promesse</th><th>Prix</th><th>Fiches</th><th>Requêtes</th></tr></thead>
      <tbody>${plans || '<tr><td colspan="5">Aucune offre publiée.</td></tr>'}</tbody>
    </table></div>
    <p class="note">${esc(space.note)} <br><small>Preuve : ${esc(space.evidence)}</small></p>`;
}

function renderProjects(space) {
  const missions = (space.missions || [])
    .map(
      (mission, index) => `<article class="mission">
        <div>
          <div>${statusChip(mission.status)} <span class="chip">${esc(mission.id)}</span></div>
          <h3>${esc(mission.label)}</h3>
          <p>${esc(mission.objective)}</p>
        </div>
        <button class="ghost" type="button" data-mission="${index}">Ouvrir la fiche</button>
      </article>`,
    )
    .join('');
  return `<div class="panel-head"><div><h2>${esc(space.label)}</h2><p>${esc(space.question)}</p></div></div>
    <div class="mission-list">${missions || '<div class="empty"><div><b>Aucune mission.</b>Une mission commence par un mandant et un critère d’acceptation.</div></div>'}</div>
    <p class="note">${esc(space.note)} <br><small>Preuve : ${esc(space.evidence)}</small></p>`;
}

function renderEngagements(space) {
  const items = (space.items || [])
    .map(
      (item) => `<tr><td>${esc(item.id)}</td><td>${esc(item.label || '—')}</td><td>${statusChip(item.status)}</td><td>${esc(item.dueAt || '—')}</td><td>${esc(item.evidence || '—')}</td></tr>`,
    )
    .join('');
  return `<div class="panel-head"><div><h2>${esc(space.label)}</h2><p>${esc(space.question)}</p></div></div>
    ${
      items
        ? `<div class="table-wrap"><table><thead><tr><th>Id</th><th>Engagement</th><th>État</th><th>Échéance</th><th>Preuve</th></tr></thead><tbody>${items}</tbody></table></div>`
        : `<div class="empty"><div><b>Aucun engagement enregistré.</b>Une intention, un devis ou une offre ne devient pas un engagement sans acceptation et preuve.</div></div>`
    }
    <p class="note">${esc(space.note)} <br><small>Preuve : ${esc(space.evidence)}</small></p>`;
}

function render() {
  const space = state.data?.spaces?.[state.space];
  if (!space) {
    panel.innerHTML = '<div class="error">Espace indisponible : le snapshot ne contient pas cette clé.</div>';
    return;
  }
  document.querySelectorAll('[role="tab"]').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.space === state.space));
  });
  const renderers = {
    observations: renderObservations,
    capabilities: renderCapabilities,
    projects: renderProjects,
    engagements: renderEngagements,
  };
  panel.innerHTML = renderers[state.space](space);
  panel.querySelectorAll('[data-mission]').forEach((button) => {
    button.addEventListener('click', () => openMission(Number(button.dataset.mission)));
  });
}

function openMission(index) {
  const missions = state.data?.spaces?.projects?.missions || [];
  const mission = missions[index];
  if (!mission) return;
  missionTitle.textContent = mission.label;
  const block = (label, value) => `<div class="detail"><span>${esc(label)}</span>${value}</div>`;
  missionBody.innerHTML = `<div class="detail-grid">
    ${block('Statut', `<p>${statusChip(mission.status)}</p>`)}
    ${block('Propriétaire', `<p>${esc(mission.owner || '—')}</p>`)}
    ${block('Objectif', `<p>${esc(mission.objective || '—')}</p>`)}
    ${block('Périmètre', `<p>${esc(mission.scope || '—')}</p>`)}
    ${block('Hypothèse', `<p>${esc(mission.hypothesis || '—')}</p>`)}
    ${block('Budget', `<p>${esc(mission.budget || '—')}</p>`)}
    ${block('Échéance', `<p>${esc(mission.deadline || '—')}</p>`)}
    ${block('Entrées', list(mission.inputs))}
    ${block('Sorties', list(mission.outputs))}
    ${block('Critères d’acceptation', list(mission.acceptance))}
    ${block('Conditions d’arrêt', list(mission.stopConditions))}
    ${block('Capacités mobilisées', list(mission.capabilities))}
    ${block('Engagements', list(mission.engagements))}
    ${block('Preuves', list(mission.evidence))}
  </div>`;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

document.querySelectorAll('[role="tab"]').forEach((tab) => {
  tab.addEventListener('click', () => {
    state.space = tab.dataset.space;
    history.replaceState(null, '', `#${state.space}`);
    render();
  });
});

document.querySelector('#refresh').addEventListener('click', () => load());
document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

async function load() {
  source.textContent = 'Lecture de l’instantané…';
  try {
    const response = await fetch('data.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    const hash = String(location.hash || '').replace('#', '');
    if (state.data.spaces?.[hash]) state.space = hash;
    renderSummary();
    render();
  } catch (error) {
    source.textContent = 'Instantané indisponible';
    panel.innerHTML = `<div class="error"><b>Le cockpit ne peut pas lire son snapshot.</b><br>${esc(error.message)}<br><small>Le fichier <code>data.json</code> est généré par <code>scripts/export-atlas-cockpit.mjs</code>.</small></div>`;
  }
}

load();
