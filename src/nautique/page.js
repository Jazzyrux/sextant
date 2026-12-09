/**
 * The W01 nautical journey: one bounded question, a short answer, then one
 * evidence card per decisive claim, plus the perimeter and the catalogue.
 *
 * The page computes nothing itself. `engine.js` decides the answer from the
 * records it is given; this file only renders that result. No number is
 * written here: every figure comes from the result or from the dated extract
 * metadata.
 */
import extract from '../../data/nautique/australia-wrecks.json';
import { answerNauticalQuestion } from './engine.js';
import { CAPABILITIES } from './catalogue.js';
import { QUESTIONS } from './questions.js';
import { DOMAIN, STATES } from './states.js';
import { REGISTER_FIXTURE } from './register-fixture.js';

const VIEWS = Object.freeze(['parcours', 'perimetre', 'catalogue', 'questions']);
const LIVE_TIMEOUT_MS = 20_000;

const VERDICT_LABELS = Object.freeze({
  // Never "lien établi": the only linked case comes from the fixture.
  lie: 'lien par fixture — non prouvé',
  'non-lie': 'lien exclu',
  inconnu: 'inconnu',
  'navire-inconnu': 'navire inconnu',
  'hors-domaine': 'hors périmètre',
});

const ACCESS_LABELS = Object.freeze({
  public: 'oui',
  restreint: 'non',
  inconnu: 'inconnu',
});

const EXTRACT_RECORDS = Array.isArray(extract.records) ? extract.records : [];
const EXTRACT_STATE = Object.freeze({
  mode: 'extract',
  // i18n-ignore: page française autonome du parcours W01
  label: 'extrait réel Wikidata daté',
  fetchedAt: typeof extract.retrievedAt === 'string' ? extract.retrievedAt : null,
});

const state = {
  records: EXTRACT_RECORDS,
  dataState: EXTRACT_STATE,
  liveError: null,
  liveLoading: true,
  lastQuestion: null,
};

/* ------------------------------------------------------------------ */
/* Small DOM helpers                                                   */
/* ------------------------------------------------------------------ */

function $(selector) {
  return document.querySelector(selector);
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'onclick' && typeof value === 'function')
      node.addEventListener('click', value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function safeHref(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'long',
      timeStyle: 'short',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function stateClass(value) {
  const word = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-|-$/g, '');
  return word ? `state-${word}` : 'state';
}

function isState(value) {
  return STATES.includes(value);
}

function isFixtureClaim(claim) {
  if (!claim) return false;
  // State alone is not proof: a real source can also lack a date.
  const source = claim.source || {};
  return /fixture/i.test(String(source.name ?? '')) || /fixture/i.test(String(source.license ?? ''));
}

/* ------------------------------------------------------------------ */
/* Static panels                                                       */
/* ------------------------------------------------------------------ */

function fillList(selector, items) {
  const node = $(selector);
  if (!node) return;
  node.replaceChildren();
  for (const item of items) node.append(el('li', { text: item }));
}

function renderStatic() {
  fillList('#handles-short', DOMAIN.handles.slice(0, 2));
  fillList('#rejects-short', DOMAIN.rejects.slice(0, 2));
  fillList('#handles-full', DOMAIN.handles);
  fillList('#rejects-full', DOMAIN.rejects);
  const legend = $('#states-legend');
  if (legend) legend.textContent = STATES.join(' · ');
  fillList('#perimeter-limits', DOMAIN.limits ?? []);
  const limit = $('#perimeter-limit');
  if (limit) {
    limit.textContent =
      // i18n-ignore: page française autonome du parcours W01
      'Le dossier chain/AU documente le registre ASIC, mais le jeu de données ' +
      'n’est pas installé. Le domaine dit « inconnu » pour tout lien non ' +
      'prouvé, et ne transforme jamais une fixture en donnée réelle.';
  }
}

function renderExtractMeta() {
  const node = $('#extract-meta');
  if (!node) return;
  const date = formatDate(extract.retrievedAt);
  node.replaceChildren(
    el('span', {
      text:
        `Extrait : ${EXTRACT_RECORDS.length} enregistrements · ` +
        `relevé du ${date ?? 'inconnu'} · ` +
        `licence ${extract.license ?? 'inconnue'} · ` +
        `source ${extract.source ?? 'inconnue'}.`,
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Data source                                                         */
/* ------------------------------------------------------------------ */

function renderDataSource() {
  const node = $('#data-source');
  if (!node) return;
  const parts = [];
  if (state.dataState.mode === 'live') {
    const date = formatDate(state.dataState.fetchedAt);
    parts.push(
      `Données : /api/shipwrecks en direct · ${state.records.length} enregistrements` +
        (date ? ` · relevé du ${date}` : ' · date de relevé inconnue') +
        '.',
    );
  } else {
    const date = formatDate(state.dataState.fetchedAt);
    parts.push(
      `Données : extrait réel Wikidata` +
        (date ? ` du ${date}` : '') +
        ` · ${state.records.length} enregistrements · licence ${extract.license ?? 'inconnue'}.`,
    );
  }
  if (state.liveLoading) parts.push('Route /api/shipwrecks : chargement en cours.');
  else if (state.liveError)
    parts.push(`Route /api/shipwrecks indisponible (${state.liveError}) : l’extrait daté est utilisé.`);
  node.textContent = parts.join(' ');
}

function isRecord(value) {
  return (
    value &&
    typeof value.id === 'string' &&
    Number.isFinite(value.lat) &&
    Number.isFinite(value.lon)
  );
}

async function loadLive() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_TIMEOUT_MS);
  try {
    const response = await fetch('/api/shipwrecks', {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const records = Array.isArray(payload?.records) ? payload.records.filter(isRecord) : [];
    if (!records.length) throw new Error('aucun enregistrement utilisable');
    state.records = records;
    state.dataState = {
      mode: 'live',
      // i18n-ignore: page française autonome du parcours W01
      label: '/api/shipwrecks en direct',
      fetchedAt: Number.isFinite(payload.fetchedAt)
        ? new Date(payload.fetchedAt).toISOString()
        : null,
    };
    state.liveError = null;
  } catch (error) {
    state.liveError = controller.signal.aborted ? 'délai dépassé' : String(error?.message ?? 'erreur');
    state.dataState = EXTRACT_STATE;
    state.records = EXTRACT_RECORDS;
  } finally {
    clearTimeout(timer);
    state.liveLoading = false;
    renderDataSource();
    if (state.lastQuestion) ask(state.lastQuestion, { quiet: true });
  }
}

/* ------------------------------------------------------------------ */
/* Result                                                              */
/* ------------------------------------------------------------------ */

function rightsRow(label, value) {
  return [el('dt', { text: label }), el('dd', { text: value ?? 'inconnu' })];
}

function vesselLine(vessel) {
  const parts = [
    el('strong', { text: vessel.name || 'navire sans nom' }),
    ` · identifiant ${vessel.id || 'inconnu'}`,
    ` · naufrage ${vessel.year ?? vessel.dating ?? 'date inconnue'}`,
    ` · source ${vessel.source || 'inconnue'}`,
  ];
  const href = safeHref(vessel.url);
  if (href) parts.push(' · ', el('a', { href, target: '_blank', rel: 'noreferrer noopener', text: 'notice' }));
  return el('p', { class: 'vessel' }, ...parts);
}

function claimCard(claim) {
  const source = claim.source || {};
  const card = el('article', { class: 'claim' });
  const head = el('div', { class: 'claim-head' });
  head.append(
    el('span', {
      class: `state ${isState(claim.state) ? stateClass(claim.state) : 'state'}`,
      text: claim.state || 'inconnu',
    }),
  );
  if (isFixtureClaim(claim)) head.append(el('span', { class: 'badge-fixture', text: 'fixture' }));
  card.append(head);
  card.append(el('p', { class: 'claim-text', text: claim.text || 'Affirmation sans texte.' }));

  const dl = el('dl');
  const valueDl = claim.mask
    ? el('span', { class: 'masked', text: 'valeur masquée' })
    : claim.value !== null && claim.value !== undefined
      ? String(claim.value)
      : 'inconnu';
  dl.append(
    el('dt', { text: claim.valueLabel || 'Valeur' }),
    el('dd', {}, valueDl),
    el('dt', { text: 'Source' }),
    el('dd', {}, source.name || 'inconnu'),
    ...rightsRow('Droit', source.law),
    ...rightsRow('Date de version', source.versionDate),
    el('dt', { text: 'Identifiant' }),
    el('dd', {
      text: claim.identifier
        ? `${claim.identifier.type || 'id'} ${claim.identifier.value || ''}`.trim()
        : 'inconnu',
    }),
    ...rightsRow('Licence', source.license),
    ...rightsRow('Accès public', ACCESS_LABELS[source.access] ?? source.access ?? 'inconnu'),
    ...rightsRow('Redistribution', source.redistribution ?? 'inconnu'),
    ...rightsRow('Apprentissage', source.learning ?? 'inconnu'),
  );
  card.append(dl);

  if (claim.mask) {
    card.append(
      el(
        'p',
        { class: 'claim-note' },
        el('strong', { text: 'Valeur masquée.' }),
        claim.mask.reason ||
          'Le droit de redistribuer cette source n’est pas établi. Seule la provenance reste visible.',
      ),
    );
  }
  if (claim.unknown) {
    const needs = Array.isArray(claim.unknown.needs) ? claim.unknown.needs : [];
    card.append(
      el(
        'p',
        { class: 'claim-note' },
        el('strong', { text: 'Inconnu.' }),
        claim.unknown.reason || 'La donnée n’est pas disponible.',
        needs.length
          ? el('ul', {}, ...needs.map((need) => el('li', { text: need })))
          : null,
      ),
    );
  }
  return card;
}

function claimsBlock(claims) {
  const block = el('section', { class: 'claims' });
  block.append(
    el('h3', {
      text: `Fiche de preuve · ${claims.length} ${claims.length > 1 ? 'affirmations' : 'affirmation'}`,
    }),
  );
  for (const claim of claims) block.append(claimCard(claim));
  return block;
}

function refusalPanel(result) {
  return el(
    'section',
    { class: 'refusal', 'aria-label': 'Refus' },
    el('h3', { text: 'Refus — hors périmètre' }),
    el('p', { text: result.refusal?.reason || 'Cette question sort du domaine.' }),
    el('p', {
      text:
        'Cette question n’est pas traitée. Le système ne la présente pas comme ' +
        'une réponse validée.',
    }),
    el('p', { text: `Ce que le domaine traite : ${DOMAIN.handles[0]}` }),
  );
}

function unknownsBlock(unknowns) {
  const block = el('section', { class: 'unknowns' });
  block.append(el('h3', { text: 'Ce qui reste inconnu' }));
  const list = el('ul');
  for (const unknown of unknowns) {
    const needs = Array.isArray(unknown.needs) ? unknown.needs : [];
    list.append(
      el(
        'li',
        {},
        el('strong', { text: unknown.question || 'Question sans intitulé' }),
        ` — ${unknown.reason || 'raison inconnue'}`,
        needs.length
          ? el('span', { text: ` Pour le savoir : ${needs.join(' ; ')}.` })
          : null,
      ),
    );
  }
  block.append(list);
  return block;
}

function renderError(error) {
  const box = $('#result');
  if (!box) return;
  box.replaceChildren(
    el(
      'section',
      { class: 'refusal' },
      el('h3', { text: 'Pas de réponse' }),
      el('p', {
        text:
          'Le moteur n’a pas rendu de résultat. Aucune réponse n’est affichée ' +
          'et rien n’est présenté comme validé.',
      }),
      el('p', { class: 'proof', text: String(error?.message ?? error) }),
    ),
  );
}

function renderResult(result) {
  const box = $('#result');
  if (!box) return;
  box.replaceChildren();
  if (!result) return renderError(new Error('résultat vide'));

  const verdictKey = Object.hasOwn(VERDICT_LABELS, result.verdict) ? result.verdict : null;
  const card = el('div', { class: 'answer-card' });
  const head = el('div', { class: 'answer-head' });
  head.append(
    el('span', {
      class: `verdict ${verdictKey ? `verdict-${verdictKey}` : ''}`,
      text: verdictKey ? VERDICT_LABELS[verdictKey] : String(result.verdict ?? 'inconnu'),
    }),
  );
  if (result.fixture?.used) head.append(el('span', { class: 'badge-fixture', text: 'fixture' }));
  if (result.dataState)
    head.append(
      el('span', {
        class: 'state',
        text: result.dataState.mode === 'live' ? 'donnée en direct' : 'extrait daté',
      }),
    );
  card.append(head);
  card.append(el('p', { class: 'answer-text', text: result.answer || 'Aucune réponse rendue.' }));
  if (result.vessel) card.append(vesselLine(result.vessel));
  box.append(card);

  if (result.refusal) box.append(refusalPanel(result));

  const claims = Array.isArray(result.claims) ? result.claims : [];
  if (claims.length) box.append(claimsBlock(claims));
  else if (result.verdict !== 'hors-domaine') {
    box.append(
      el('p', {
        class: 'empty',
        text:
          'Aucune affirmation décisive n’est établie. La réponse reste ' +
          '« inconnu » : elle n’est pas présentée comme validée.',
      }),
    );
  }

  const unknowns = Array.isArray(result.unknowns) ? result.unknowns : [];
  if (unknowns.length) box.append(unknownsBlock(unknowns));
}

/* ------------------------------------------------------------------ */
/* Catalogue and questions                                             */
/* ------------------------------------------------------------------ */

function renderCatalogue() {
  const node = $('#catalogue-list');
  if (!node) return;
  node.replaceChildren();
  if (!Array.isArray(CAPABILITIES) || !CAPABILITIES.length) {
    node.append(el('p', { class: 'empty', text: 'Le catalogue n’est pas encore écrit.' }));
    return;
  }
  for (const capability of CAPABILITIES) {
    const card = el('article', { class: 'card' });
    const head = el('div', { class: 'claim-head' });
    head.append(el('h3', { text: capability.label || capability.id || 'Capacité' }));
    head.append(
      el('span', {
        class: `state ${isState(capability.status) ? stateClass(capability.status) : 'state'}`,
        text: capability.status || 'inconnu',
      }),
    );
    card.append(head);
    if (capability.limits) card.append(el('p', { text: `Limites : ${capability.limits}` }));
    if (capability.proof) card.append(el('p', { class: 'proof', text: `Preuve : ${capability.proof}` }));
    node.append(card);
  }
}

function renderQuestions() {
  const node = $('#questions-list');
  const summary = $('#questions-summary');
  if (!node) return;
  node.replaceChildren();
  if (!Array.isArray(QUESTIONS) || !QUESTIONS.length) {
    // i18n-ignore: page française autonome du parcours W01
    if (summary) summary.textContent = 'Le jeu de questions n’est pas encore écrit.';
    return;
  }
  const out = QUESTIONS.filter((question) => question.scope === 'out').length;
  if (summary) {
    summary.textContent =
      // i18n-ignore: page française autonome du parcours W01
      `${QUESTIONS.length} questions, dont ${out} hors domaine. ` +
      'Chaque question dit la réponse attendue et ce que le système doit faire. ' +
      'Le rapport de rejeu est écrit dans le dépôt.';
  }
  for (const question of QUESTIONS) {
    const item = el('li');
    const head = el('div', { class: 'q-head' });
    head.append(
      el('span', {
        class: `q-scope ${question.scope === 'out' ? 'q-scope-out' : ''}`,
        text: question.scope === 'out' ? 'hors domaine' : 'dans le domaine',
      }),
    );
    if (question.expected?.verdict) {
      head.append(
        el('span', {
          class: 'state',
          text: `verdict attendu : ${question.expected.verdict}`,
        }),
      );
    }
    item.append(head);
    item.append(el('p', { class: 'q-question', text: question.question || question.id || 'Question' }));
    const dl = el('dl', { class: 'q-meta' });
    dl.append(el('dt', { text: 'Ce que le système doit faire' }));
    dl.append(el('dd', { text: question.mustDo || 'inconnu' }));
    dl.append(el('dt', { text: 'Pourquoi' }));
    dl.append(el('dd', { text: question.why || 'inconnu' }));
    item.append(dl);
    node.append(item);
  }
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function currentView() {
  const name = window.location.hash.replace(/^#\/?/, '');
  return VIEWS.includes(name) ? name : 'parcours';
}

function showView(name) {
  for (const view of VIEWS) {
    const section = document.querySelector(`[data-view="${view}"]`);
    if (section) section.hidden = view !== name;
  }
  for (const link of document.querySelectorAll('[data-view-link]')) {
    const active = link.dataset.viewLink === name;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/* ------------------------------------------------------------------ */
/* Ask                                                                 */
/* ------------------------------------------------------------------ */

function ask(raw, { quiet = false } = {}) {
  const question = String(raw ?? '').trim();
  const hint = $('#ask-hint');
  if (question.length < 3) {
    if (hint)
      // i18n-ignore: page française autonome du parcours W01
      hint.textContent = 'Écrivez une question d’au moins 3 caractères. Rien n’est envoyé.';
    $('#ask-input')?.focus();
    return;
  }
  if (hint)
    hint.textContent =
      // i18n-ignore: page française autonome du parcours W01
      'Une seule question à la fois. Le domaine répond sur les navires des ' +
      'eaux australiennes et sur le registre australien.';
  state.lastQuestion = question;
  if (!quiet) {
    const box = $('#result');
    if (box) {
      box.replaceChildren(
        el('p', { class: 'empty', text: 'Calcul de la réponse à partir des données chargées…' }),
      );
    }
  }
  try {
    const result = answerNauticalQuestion(question, {
      records: state.records,
      register: REGISTER_FIXTURE,
      dataState: state.dataState,
    });
    renderResult(result);
  } catch (error) {
    renderError(error);
  }
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

function boot() {
  renderStatic();
  renderExtractMeta();
  renderDataSource();
  renderCatalogue();
  renderQuestions();
  showView(currentView());
  window.addEventListener('hashchange', () => showView(currentView()));

  const form = $('#ask-form');
  const input = $('#ask-input');
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    ask(input?.value);
  });
  for (const chip of document.querySelectorAll('[data-question]')) {
    chip.addEventListener('click', () => {
      if (input) input.value = chip.dataset.question || '';
      ask(chip.dataset.question);
    });
  }

  loadLive();
}

boot();
