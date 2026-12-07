import * as Cesium from 'cesium';
import { msg, t } from '../i18n/index.js';

/**
 * Generic globe probe: one hover tooltip and one detail card for every layer
 * that stamps a pickable object, so a reader can inspect a company, a macro
 * region, a flight or a camera without opening that layer's own panel.
 *
 * The probe reads what the layer already published on the picked object:
 *  - a Cesium Entity's `properties` bag (businesses, installations, …);
 *  - a primitive's `id` carrying a plain record (macro points, …).
 * It invents no value and formats only what it finds. Layers that publish
 * nothing pickable (imagery, terrain, tilesets) resolve to no descriptor and
 * leave the pointer alone.
 */

const HOVER_INTERVAL_MS = 90;
const HOVER_FACT_LIMIT = 4;
const CARD_FACT_LIMIT = 80;
const MAX_TEXT = 220;
// The card opens at the object that was clicked, flipped to the side that
// leaves room, and never leaves the viewport. A phone keeps the bottom sheet.
const CARD_GAP = 16;
const CARD_MARGIN = 12;
const CARD_SHEET_MAX_WIDTH = 720;
const INTERNAL_KEY = /^(__gev|_|gev[A-Z])/;
const SKIPPED_KEY = new Set(['id', 'demo']);

function clean(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function displayKey(key) {
  return clean(
    String(key)
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2'),
  ).replace(/^./, (letter) => letter.toUpperCase());
}

function formatValue(value) {
  if (typeof value === 'number')
    return Number.isFinite(value)
      ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(
          value,
        )
      : '—';
  if (typeof value === 'boolean') return value ? 'oui' : 'non';
  const string = clean(value);
  if (!string) return '';
  return string.length > MAX_TEXT
    ? `${string.slice(0, MAX_TEXT - 1)}…`
    : string;
}

function usable(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (typeof value === 'string') return clean(value).length > 0;
  return false;
}

function pushFact(facts, key, value, suffix = '') {
  if (!usable(value)) return;
  if (facts.some((fact) => fact.key === key)) return;
  facts.push({
    key: clean(key),
    label: suffix ? `${displayKey(key)} (${suffix})` : displayKey(key),
    value: formatValue(value),
  });
}

function propertyValue(property, time) {
  if (property === null || property === undefined) return undefined;
  try {
    if (typeof property.getValue === 'function') return property.getValue(time);
  } catch {
    return undefined;
  }
  return property;
}

function entityDescriptor(entity, time) {
  const facts = [];
  const bag = entity?.properties;
  const names =
    bag && typeof bag === 'object' && Array.isArray(bag.propertyNames)
      ? bag.propertyNames
      : [];
  for (const name of names) {
    if (INTERNAL_KEY.test(name) || SKIPPED_KEY.has(name)) continue;
    pushFact(facts, name, propertyValue(bag[name], time));
  }
  const title =
    clean(entity?.name) ||
    facts.find((fact) =>
      ['name', 'label', 'title', 'company', 'callsign'].includes(
        fact.key.toLowerCase(),
      ),
    )?.value ||
    clean(entity?.id);
  return {
    title,
    subtitle: '',
    facts,
    lat: null,
    lon: null,
  };
}

function recordDescriptor(record) {
  const facts = [];
  for (const [key, value] of Object.entries(record || {})) {
    if (INTERNAL_KEY.test(key) || SKIPPED_KEY.has(key)) continue;
    if (key === 'values' && value && typeof value === 'object') {
      for (const [indicator, entry] of Object.entries(value)) {
        const reported = entry?.value ?? entry;
        const year = entry?.year ? `${entry.year}` : '';
        pushFact(facts, indicator, reported, year);
      }
      continue;
    }
    if (value && typeof value === 'object') continue;
    pushFact(facts, key, value);
  }
  const findFact = (...keys) =>
    facts.find((fact) => keys.includes(fact.key.toLowerCase()))?.value || '';
  return {
    title:
      findFact('name', 'label', 'title', 'callsign', 'company') ||
      clean(record?.internationalName) ||
      clean(record?.id) ||
      '',
    subtitle: [findFact('city'), findFact('country')]
      .filter(Boolean)
      .join(' · '),
    facts,
    lat: Number.isFinite(record?.lat) ? record.lat : null,
    lon: Number.isFinite(record?.lon) ? record.lon : null,
  };
}

function coordinatesOf(entity, time) {
  try {
    const position = propertyValue(entity?.position, time);
    if (!position) return { lat: null, lon: null };
    const cartographic = Cesium.Cartographic.fromCartesian(position);
    if (!cartographic) return { lat: null, lon: null };
    return {
      lat: Cesium.Math.toDegrees(cartographic.latitude),
      lon: Cesium.Math.toDegrees(cartographic.longitude),
    };
  } catch {
    return { lat: null, lon: null };
  }
}

function describePicked(picked, time) {
  if (!picked) return null;
  const candidate =
    picked.id && typeof picked.id === 'object'
      ? picked.id
      : picked.primitive?.id && typeof picked.primitive.id === 'object'
        ? picked.primitive.id
        : null;
  if (!candidate) return null;
  if (candidate instanceof Cesium.Entity) {
    const descriptor = entityDescriptor(candidate, time);
    const coordinates = coordinatesOf(candidate, time);
    const merged = { ...descriptor, ...coordinates };
    return merged.title || merged.facts.length ? merged : null;
  }
  const descriptor = recordDescriptor(candidate);
  return descriptor.title || descriptor.facts.length ? descriptor : null;
}

function coordinateText(descriptor) {
  if (!Number.isFinite(descriptor.lat) || !Number.isFinite(descriptor.lon))
    return '';
  return `${descriptor.lat.toFixed(4)}, ${descriptor.lon.toFixed(4)}`;
}

// A picked object rarely holds one kind of data: a company has an identity, a
// contact block and the facts the agents attached. The card pages them instead
// of printing one long list.
const FACT_GROUPS = [
  {
    id: 'fiche',
    label: msg('Fiche'),
    keys: [
      'name',
      'title',
      'label',
      'company',
      'callsign',
      'sector',
      'industry',
      'activity',
      'description',
      'employees',
      'revenue',
      'revenuebasis',
      'completeness',
    ],
  },
  {
    id: 'contact',
    label: msg('Contact'),
    keys: [
      'phone',
      'email',
      'website',
      'address',
      'city',
      'country',
      'postal',
      'postcode',
      'zip',
    ],
  },
  {
    id: 'geo',
    label: 'Géo',
    keys: ['lat', 'lon', 'latitude', 'longitude', 'altitude', 'height'],
  },
];

function groupFacts(facts) {
  const groups = FACT_GROUPS.map((group) => ({ ...group, facts: [] }));
  const others = { id: 'autres', label: msg('Autres'), facts: [] };
  for (const fact of facts) {
    const key = String(fact.key || '').toLowerCase();
    const group = groups.find((entry) => entry.keys.includes(key));
    (group || others).facts.push(fact);
  }
  return [...groups, others].filter((group) => group.facts.length);
}

function createTooltip() {
  const element = document.createElement('div');
  element.className = 'wp-tip';
  element.setAttribute('role', 'tooltip');
  element.hidden = true;
  const title = document.createElement('strong');
  const subtitle = document.createElement('span');
  subtitle.className = 'wp-tip-sub';
  const list = document.createElement('ul');
  element.append(title, subtitle, list);
  return { element, title, subtitle, list };
}

function createCard() {
  const element = document.createElement('section');
  element.className = 'wp-card';
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-label', t('Fiche de données'));
  element.hidden = true;
  const header = document.createElement('header');
  const title = document.createElement('strong');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'wp-card-close';
  close.setAttribute('aria-label', t('Fermer la fiche'));
  close.textContent = '×';
  header.append(title, close);
  const subtitle = document.createElement('p');
  subtitle.className = 'wp-card-sub';
  const coordinates = document.createElement('p');
  coordinates.className = 'wp-card-coords';
  const tabs = document.createElement('div');
  tabs.className = 'wp-card-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.hidden = true;
  const list = document.createElement('dl');
  list.className = 'wp-card-facts';
  element.append(header, subtitle, coordinates, tabs, list);
  return { element, title, close, subtitle, coordinates, tabs, list };
}

/**
 * Put the card next to the clicked pixel, flipping left/up when it would leave
 * the viewport. It used to be pinned bottom-left under the command dock, where
 * the rest of the chrome covered it.
 */
function placeCard(element, position, canvas) {
  element.style.left = '';
  element.style.top = '';
  element.style.right = '';
  element.style.bottom = '';
  if (window.innerWidth <= CARD_SHEET_MAX_WIDTH) return;
  const rect = canvas.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  const width = box.width || 320;
  const height = box.height || 260;
  const pointerX = (position?.x || 0) + rect.left;
  const pointerY = (position?.y || 0) + rect.top;
  let left = pointerX + CARD_GAP;
  if (left + width > window.innerWidth - CARD_MARGIN)
    left = pointerX - CARD_GAP - width;
  let top = pointerY + CARD_GAP;
  if (top + height > window.innerHeight - CARD_MARGIN)
    top = pointerY - CARD_GAP - height;
  element.style.left = `${Math.round(
    Math.max(
      CARD_MARGIN,
      Math.min(left, window.innerWidth - width - CARD_MARGIN),
    ),
  )}px`;
  element.style.top = `${Math.round(
    Math.max(
      CARD_MARGIN,
      Math.min(top, window.innerHeight - height - CARD_MARGIN),
    ),
  )}px`;
}

function fillCard(card, descriptor) {
  card.title.textContent = descriptor.title || t('Donnée');
  card.subtitle.textContent = descriptor.subtitle || '';
  card.subtitle.hidden = !descriptor.subtitle;
  const coordinates = coordinateText(descriptor);
  card.coordinates.textContent = coordinates;
  card.coordinates.hidden = !coordinates;
  const paint = (facts) => {
    card.list.replaceChildren();
    for (const fact of facts.slice(0, CARD_FACT_LIMIT)) {
      const term = document.createElement('dt');
      term.textContent = fact.label;
      const value = document.createElement('dd');
      value.textContent = fact.value;
      card.list.append(term, value);
    }
    if (!facts.length) {
      const note = document.createElement('dd');
      note.className = 'wp-card-empty';
      note.textContent = t('Cet objet ne publie aucun champ.');
      card.list.append(note);
    }
  };

  const groups = groupFacts(descriptor.facts);
  card.tabs.replaceChildren();
  card.tabs.hidden = groups.length < 2;
  if (!descriptor.facts.length) {
    paint([]);
    return;
  }
  if (groups.length < 2) {
    paint(descriptor.facts);
    return;
  }
  for (const [index, group] of groups.entries()) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'wp-card-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(index === 0));
    tab.textContent = `${group.label} ${group.facts.length}`;
    tab.addEventListener('click', () => {
      for (const other of card.tabs.children)
        other.setAttribute('aria-selected', String(other === tab));
      paint(group.facts);
    });
    card.tabs.append(tab);
  }
  paint(groups[0].facts);
}

/**
 * Attach the probe to a viewer's canvas.
 * @param {object} viewer Cesium viewer (or `{scene: {canvas}}` in tests)
 * @returns {() => void} detach
 */
export function installWorldProbe(viewer) {
  const canvas = viewer?.scene?.canvas;
  if (!canvas || typeof Cesium.ScreenSpaceEventHandler !== 'function')
    return () => {};
  const tooltip = createTooltip();
  const card = createCard();
  document.body.append(tooltip.element, card.element);
  const time = Cesium.JulianDate.now();
  let lastHoverAt = 0;
  let open = false;
  let lastPosition = null;

  const hideTooltip = () => {
    tooltip.element.hidden = true;
  };
  const hideCard = () => {
    card.element.hidden = true;
    open = false;
  };
  const onClose = () => hideCard();
  card.close.addEventListener('click', onClose);

  const pickAt = (position) => {
    const scene = viewer.scene;
    if (!position || typeof scene?.pick !== 'function') return null;
    try {
      const picked = scene.pick(new Cesium.Cartesian2(position.x, position.y));
      return describePicked(picked, time);
    } catch {
      return null;
    }
  };

  // Live points own a richer card (the live panel's infocard). The generic
  // probe steps aside so a click never stacks two cards for the same point.
  const pickedIsLive = (position) => {
    try {
      const picked = viewer.scene.pick(
        new Cesium.Cartesian2(position.x, position.y),
      );
      return Boolean(picked?.id?.properties?.gevLivePoint);
    } catch {
      return false;
    }
  };

  const onMove = (movement) => {
    const now = Date.now();
    if (now - lastHoverAt < HOVER_INTERVAL_MS) return;
    lastHoverAt = now;
    const position = movement?.endPosition || movement?.startPosition;
    if (pickedIsLive(position)) {
      hideTooltip();
      return;
    }
    const descriptor = pickAt(position);
    if (!descriptor) {
      hideTooltip();
      return;
    }
    tooltip.title.textContent = descriptor.title || t('Donnée');
    tooltip.subtitle.textContent = descriptor.subtitle || '';
    tooltip.subtitle.hidden = !descriptor.subtitle;
    tooltip.list.replaceChildren();
    for (const fact of descriptor.facts.slice(0, HOVER_FACT_LIMIT)) {
      const item = document.createElement('li');
      const label = document.createElement('span');
      label.textContent = fact.label;
      const value = document.createElement('b');
      value.textContent = fact.value;
      item.append(label, value);
      tooltip.list.append(item);
    }
    tooltip.list.hidden = !descriptor.facts.length;
    const rect = canvas.getBoundingClientRect();
    const left = Math.min(
      Math.max(12, (position?.x || 0) + rect.left + 14),
      window.innerWidth - 280,
    );
    const top = Math.min(
      Math.max(12, (position?.y || 0) + rect.top + 16),
      window.innerHeight - 160,
    );
    tooltip.element.style.left = `${left}px`;
    tooltip.element.style.top = `${top}px`;
    tooltip.element.hidden = false;
  };

  const onClick = (click) => {
    if (click?.position && pickedIsLive(click.position)) {
      hideCard();
      hideTooltip();
      return;
    }
    const descriptor = pickAt(click?.position);
    if (!descriptor) {
      hideCard();
      return;
    }
    fillCard(card, descriptor);
    card.element.hidden = false;
    lastPosition = click?.position || null;
    placeCard(card.element, lastPosition, canvas);
    open = true;
    hideTooltip();
  };

  const onResize = () => {
    if (open) placeCard(card.element, lastPosition, canvas);
  };

  const onKey = (event) => {
    if (event.key === 'Escape' && open) hideCard();
  };
  const onLeave = () => hideTooltip();

  const handler = new Cesium.ScreenSpaceEventHandler(canvas);
  handler.setInputAction(onMove, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  handler.setInputAction(onClick, Cesium.ScreenSpaceEventType.LEFT_CLICK);
  canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);

  return () => {
    try {
      handler.destroy();
    } catch {
      // The viewer may already be destroyed with the page.
    }
    canvas.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    card.close.removeEventListener('click', onClose);
    tooltip.element.remove();
    card.element.remove();
  };
}
