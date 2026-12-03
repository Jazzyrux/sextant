import { createDungeonScene } from './factionDungeon.js';

// Reads one snapshot of `/api/businesses/factions` and stages it as a dungeon.
// Nothing here invents a number: the header, each list row and each chamber's
// tooltip print the role's own status, attempts and next attempt.

const STATUS_RANK = {
  working: 0,
  retrying: 1,
  blocked: 2,
  idle: 3,
  done: 4,
  never: 5,
};
const STATUS_LABEL = {
  working: 'en mission',
  retrying: 'relance',
  blocked: 'situation',
  idle: 'en veille',
  done: 'rôles complets',
  never: 'jamais réveillé',
};
const ROLE_LABEL = {
  ok: 'a répondu',
  open: 'en attente',
  retrying: 'en relance',
  blocked: 'situation',
  idle: 'inactif',
};

const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const fmt = (value) =>
  Number.isFinite(Number(value)) ? integer.format(Number(value)) : '—';
const ago = (value) => {
  if (!value) return '—';
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - stamp) / 1000));
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} j`;
};
const soon = (value) => {
  if (!value) return null;
  const stamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(stamp)) return null;
  const seconds = Math.round((stamp - Date.now()) / 1000);
  if (seconds <= 0) return 'maintenant';
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
};
const roleLabel = (status) => ROLE_LABEL[status] || status || '—';
const statusLabel = (status) => STATUS_LABEL[status] || status || '—';

const el = {
  stats: document.querySelector('#stats'),
  search: document.querySelector('#search'),
  countries: document.querySelector('#countries'),
  canvas: document.querySelector('#dungeon'),
  tag: document.querySelector('#tag'),
  hover: document.querySelector('#hover'),
  dockTitle: document.querySelector('#dock-title'),
  dockOpen: document.querySelector('#dock-open'),
  dockSealed: document.querySelector('#dock-sealed'),
  dockMuted: document.querySelector('#dock-muted'),
  rooms: document.querySelector('#rooms'),
};

const state = {
  payload: null,
  query: '',
  country: '',
  dungeon: null,
};

function factionByCountry(country) {
  return (
    (state.payload?.factions || []).find(
      (entry) => entry.country === country,
    ) || null
  );
}

function visibleFactions() {
  const needle = state.query.trim().toLowerCase();
  return (state.payload?.factions || [])
    .filter(
      (faction) =>
        !needle ||
        faction.country.toLowerCase().includes(needle) ||
        String(faction.name || '')
          .toLowerCase()
          .includes(needle),
    )
    .sort(
      (left, right) =>
        (STATUS_RANK[left.status] ?? 9) - (STATUS_RANK[right.status] ?? 9) ||
        right.progress - left.progress ||
        left.name.localeCompare(right.name),
    );
}

function renderStats() {
  const payload = state.payload;
  if (!payload) return;
  const stamp = payload.snapshotAt
    ? new Date(payload.snapshotAt).toLocaleString('fr-FR', {
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
  el.stats.innerHTML = '';
  const chips = [
    ['factions', fmt(payload.countries)],
    ['des rôles', `${fmt(payload.progress)} %`],
    ['relances', fmt(payload.revivals)],
    ['mains JARVIS', fmt(payload.jarvis?.active)],
    ['instantané', stamp],
  ];
  for (const [label, value] of chips) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.innerHTML = `<b>${value}</b> ${label}`;
    el.stats.append(chip);
  }
}

function renderList() {
  const current = state.country;
  el.countries.innerHTML = '';
  const entries = visibleFactions();
  if (!entries.length) {
    const empty = document.createElement('li');
    empty.className = 'dock-muted';
    empty.style.padding = '6px 8px';
    empty.textContent = 'Aucun pays ne correspond.';
    el.countries.append(empty);
    return;
  }
  for (const faction of entries) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = faction.country === current ? 'on' : '';
    button.title = `${faction.flag} ${faction.name} — ${statusLabel(faction.status)} — ${faction.rolesDone}/${faction.rolesTotal} rôles répondus — ${faction.progress} %`;
    const flag = document.createElement('span');
    flag.className = 'flag';
    flag.textContent = faction.flag || '·';
    const name = document.createElement('span');
    name.className = 'name';
    name.innerHTML = `<i class="dot ${faction.status}" aria-hidden="true"></i>${faction.name}<em>${statusLabel(faction.status)} · ${faction.rolesDone}/${faction.rolesTotal}</em>`;
    const pct = document.createElement('span');
    pct.className = 'pct';
    pct.textContent = `${faction.progress}%`;
    button.append(flag, name, pct);
    button.addEventListener('click', () => select(faction.country));
    li.append(button);
    el.countries.append(li);
  }
}

function renderDock(faction) {
  const roles = faction?.roles || [];
  const jarvis = faction?.jarvis || null;
  el.dockTitle.textContent = `${faction?.flag || ''} ${faction?.name || ''} · DONJON`;
  const opened = roles.filter((role) => role.status === 'ok').length;
  const sealed = roles.filter(
    (role) => role.status === 'retrying' || role.status === 'blocked',
  ).length;
  el.dockOpen.textContent = `${opened}/${roles.length} salles ouvertes`;
  el.dockSealed.textContent = `${sealed} porte(s) scellée(s)`;
  el.dockSealed.className = sealed > 0 ? 'chip alert' : 'chip';
  el.dockMuted.textContent = `${faction?.rolesDone}/${faction?.rolesTotal} rôles répondus · ${faction?.progress} % · cycle ${faction?.cycle} · ${fmt(faction?.fiches)} fiches · ${fmt(faction?.revivals)} relances`;

  el.rooms.innerHTML = '';
  for (const role of roles) {
    const li = document.createElement('li');
    li.className = role.status;
    const button = document.createElement('button');
    button.type = 'button';
    button.title = [
      `${role.label} — ${roleLabel(role.status)}`,
      `Mission : ${role.mission}`,
      `Dernier : ${role.lastError || role.lastResult || 'rien d’écrit'}`,
      `${fmt(role.attempts)} essai(s) · ${fmt(role.failures)} échec(s)`,
    ].join('\n');
    const hands = (jarvis?.helpers || []).filter(
      (helper) => helper.role === role.id,
    );
    button.innerHTML = [
      `<b>${role.label}</b>`,
      `<em>${roleLabel(role.status)}</em>`,
      `<span class="next">${soon(role.nextAttemptAt) || '—'}</span>`,
      hands.length
        ? `<span class="hand">main JARVIS · ${hands[0].label}</span>`
        : '',
    ].join('');
    button.addEventListener('click', () => state.dungeon?.focusRole(role.id));
    li.append(button);
    el.rooms.append(li);
  }
}

function setHover(entry) {
  if (!entry?.lines?.length) {
    el.hover.hidden = true;
    el.hover.textContent = '';
    return;
  }
  el.hover.hidden = false;
  el.hover.textContent = entry.lines[0];
}

function select(country) {
  const faction = factionByCountry(country);
  if (!faction) return;
  state.country = country;
  el.tag.textContent = `${faction.country} · DONJON · 8 SALLES`;
  renderList();
  renderDock(faction);
  if (state.dungeon) state.dungeon.setFaction(faction);
  history.replaceState(null, '', `#${faction.country}`);
}

function start() {
  if (!el.canvas) return;
  state.dungeon = createDungeonScene(el.canvas, {
    onHover: setHover,
    onSelect: (roleId) => {
      if (roleId) state.dungeon?.focusRole(roleId);
    },
  });
  const initial =
    (location.hash || '').replace('#', '').toUpperCase() ||
    String(
      state.payload?.factions?.find((entry) => entry.country === 'US')
        ?.country || '',
    ) ||
    state.payload?.factions?.[0]?.country ||
    '';
  if (initial) select(initial);
}

el.search?.addEventListener('input', (event) => {
  state.query = event.target.value;
  renderList();
});

fetch('./factions.json')
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then((payload) => {
    state.payload = payload;
    renderStats();
    renderList();
    start();
  })
  .catch((error) => {
    el.stats.textContent = `Instantané indisponible : ${error.message}`;
  });
