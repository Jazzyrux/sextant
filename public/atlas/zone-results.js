/* ATLAS — résultats par zone B2B (étape 12).
 *
 * Pour la couche par zone affichée (7 flux + zones nbval), ce module rend un
 * panneau lisible dans le style existant : preuve de zone (bbox, source, date,
 * compteur exact), blocages chiffrés, liste des champs réels, filtres NAF et
 * effectif (référentiels lus à la source), export CSV daté, plan de tournée
 * (ordre par proximité géographique réelle puis matrice réelle, plafond 6
 * points affiché sans troncature silencieuse) et calibrage RH sans
 * extrapolation. Aucune bibliothèque nouvelle.
 */
(function () {
  'use strict';

  const PANEL_KEY = 'zone-results';
  const MAX_TOUR_POINTS = 50; // même plafond que DEFAULT_MAX_MATRIX_POINTS côté serveur
  const PAGE_ROWS = 80;
  const RAD = Math.PI / 180;
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
  const ni = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtInt = (n) => (n == null || n === '' || !Number.isFinite(Number(n)) ? '—' : ni.format(Number(n)));
  const fmtBytes = (n) => {
    const v = Number(n) || 0;
    return v >= 1048576 ? `${nf.format(v / 1048576)} Mo` : v >= 1024 ? `${nf.format(v / 1024)} Ko` : `${v} o`;
  };
  const fmtDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('fr-FR') : String(iso);
  };
  const round6 = (n) => Math.round(Number(n) * 1e6) / 1e6;
  const normalizeText = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const state = {
    layerId: null,
    open: false,
    selected: new Map(), // id -> { id, name, lat, lon, source }
    mapPick: false,
    tour: null,
    busy: false,
    visibleLimit: PAGE_ROWS,
    refs: {
      naf: { status: 'idle', data: null, error: null, search: '' },
      effectif: { status: 'idle', data: null, error: null, search: '' },
    },
    rhCache: new Map(),
  };

  function haversineKm(a, b) {
    const lat1 = Number(a[1]) * RAD;
    const lat2 = Number(b[1]) * RAD;
    const dLat = lat2 - lat1;
    const dLon = (Number(b[0]) - Number(a[0])) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function validPoint(p) {
    return p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon))
      && Math.abs(Number(p.lat)) <= 90 && Math.abs(Number(p.lon)) <= 180;
  }

  const liveApi = () => window.ATLAS_LIVE || null;
  const fluxApi = () => window.ATLAS_ZONE_FLUX || null;

  function propsOf(record) {
    const out = {};
    for (const source of [record?.properties, record?.attributes, record]) {
      if (!source || typeof source !== 'object') continue;
      for (const [key, value] of Object.entries(source)) {
        if (['lat', 'lon', 'latitude', 'longitude', 'geometry', 'coordinates', 'parts', 'bounds', 'properties', 'attributes'].includes(key)) continue;
        if (['string', 'number', 'boolean'].includes(typeof value) && value !== '') out[key] = value;
      }
    }
    return out;
  }

  const COLUMN_PRIORITY = {
    'fr-entreprises': [/^nom_complet$/i, /^nom_commercial$/i, /^siret$/i, /^naf$/i, /^naf_label$/i, /^tranche_effectif$/i, /^adresse$/i, /^etat_administratif$/i, /^siren$/i, /^commune$/i, /^code_postal$/i],
    'fr-population-communes': [/^nom$/i, /^code_insee$/i, /^population$/i, /^population_municipale$/i, /^millesime$/i, /^departement$/i],
    'fr-permis-construire': [/^type_autorisation$/i, /^numero_dossier$/i, /^date_autorisation$/i, /^demandeur$/i, /^adresse$/i, /^adresse_geocodee$/i, /^methode_localisation$/i, /^commune_nom$/i, /^commune_insee$/i, /^millesime$/i, /^NB_LGT_TOT_CREES$/i, /^DENOM_DEM$/i, /^DATE_REELLE_AUTORISATION$/i],
    'fr-ban-adresses': [/^label$/i, /^numero$/i, /^nom_voie$/i, /^code_postal$/i, /^nom_commune$/i, /^citycode$/i, /^id$/i],
    'fr-cadastre-parcels': [/^commune_flux$/i, /^section$/i, /^numero$/i, /^contenance$/i, /^id$/i],
    'fr-dvf-sales': [/^date_mutation$/i, /^valeur_fonciere$/i, /^prixM2$/i, /^surface_reelle_bati$/i, /^type_local$/i, /^adresse$/i, /^commune_flux$/i],
    'fr-georisques-risks': [/^title$/i, /^type$/i, /^risque$/i, /^libelle$/i, /^commune$/i],
  };

  function columnsFor(id, rows) {
    const scalarKeys = [];
    for (const row of rows) {
      for (const key of Object.keys(row.properties || {})) {
        if (!scalarKeys.includes(key)) scalarKeys.push(key);
      }
    }
    const limit = id === 'fr-entreprises' ? 8 : 6;
    const out = [];
    for (const pattern of COLUMN_PRIORITY[id] || []) {
      const key = scalarKeys.find((k) => pattern.test(k) && !out.includes(k));
      if (key) out.push(key);
      if (out.length >= limit) break;
    }
    for (const key of scalarKeys) {
      if (out.length >= limit) break;
      if (out.includes(key)) continue;
      if (/^(id|gid|cleabs|geometry|lat|lon|raw)$/i.test(key)) continue;
      out.push(key);
    }
    return out.slice(0, limit);
  }

  function makeRow(record, index) {
    const properties = propsOf(record);
    const lat = Number(record?.lat ?? record?.latitude);
    const lon = Number(record?.lon ?? record?.longitude ?? record?.lng);
    const hasPoint = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const title = String(record?.title || record?.name || properties.nom_complet || properties.label || properties.nom || properties.title || properties.adresse || properties.id || `Objet ${index + 1}`);
    return {
      id: String(record?.id ?? `row:${index}`),
      title,
      lat: hasPoint ? lat : null,
      lon: hasPoint ? lon : null,
      hasPoint,
      properties,
      record,
    };
  }

  function blocksKey(bbox) {
    return (bbox || []).map((n) => Number(n).toFixed(5)).join(',');
  }

  function sameBbox(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.length === 4 && b.length === 4
      && a.every((v, i) => Math.abs(Number(v) - Number(b[i])) < 1e-4);
  }

  function context() {
    const id = state.layerId;
    const live = liveApi();
    const flux = fluxApi();
    const entry = live?.entry?.(id) || null;
    const layer = flux?.layer?.(id) || null;
    const enabled = Boolean(live?.isOn?.(id));
    const meta = entry?.fluxMeta || null;
    const zoneData = entry?.zone ? live?.zones?.(id) : null;
    return { id, entry, layer, enabled, meta, zoneData };
  }

  function activeFilters(ctx) {
    const liveFilters = liveApi()?.zoneFilters?.(ctx.id) || {};
    const metaFilters = ctx.meta?.filters || {};
    const codes = (liveValue, metaValue) => {
      const fromLive = liveValue ? String(liveValue).split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
      if (fromLive.length) return fromLive;
      const metaCodes = metaValue?.codes || (Array.isArray(metaValue) ? metaValue : []);
      return metaCodes.map((s) => String(s).trim().toUpperCase()).filter(Boolean);
    };
    return {
      nafCodes: codes(liveFilters.naf, metaFilters.naf),
      effectifCodes: codes(liveFilters.effectif, metaFilters.effectif),
      nafRaw: liveFilters.naf || '',
      effectifRaw: liveFilters.effectif || '',
      nafLabels: metaFilters.naf?.labels || {},
      fromMeta: Boolean(metaFilters.naf || metaFilters.effectif),
    };
  }

  function labelFor(kind, code, metaLabels = {}) {
    if (metaLabels && metaLabels[code]) return metaLabels[code];
    const ref = state.refs[kind];
    const found = ref?.data?.categories?.find((c) => String(c.code).toUpperCase() === String(code).toUpperCase());
    return found?.label || null;
  }

  function filterDescription(active) {
    const parts = [];
    if (active.nafCodes.length) {
      parts.push(`NAF ${active.nafCodes.map((code) => `${code}${labelFor('naf', code, active.nafLabels) ? ` — ${labelFor('naf', code, active.nafLabels)}` : ''}`).join(', ')}`);
    }
    if (active.effectifCodes.length) {
      parts.push(`effectif ${active.effectifCodes.map((code) => `${code}${labelFor('effectif', code) ? ` — ${labelFor('effectif', code)}` : ''}`).join(', ')}`);
    }
    if (!parts.length) return 'Aucun filtre NAF ou effectif appliqué.';
    return `Filtres appliqués : ${parts.join(' · ')}. Le filtre effectif est appliqué côté client (l’API géographique l’ignore) et les exclusions sont comptées.`;
  }

  function findField(props, patterns) {
    for (const pattern of patterns) {
      for (const [key, value] of Object.entries(props || {})) {
        if (pattern.test(key) && ['string', 'number', 'boolean'].includes(typeof value) && String(value).trim() !== '') return value;
      }
    }
    return null;
  }

  function rowMatches(row, active) {
    if (active.nafCodes.length) {
      const value = findField(row.properties, [/^naf$/i, /^code.*naf/i, /activite.*principale/i, /^ape$/i]);
      if (value != null && !active.nafCodes.includes(String(value).trim().toUpperCase())) return false;
    }
    if (active.effectifCodes.length) {
      const value = findField(row.properties, [/^tranche_effectif$/i, /tranche.*effectif/i, /^effectif$/i]);
      if (value != null && !active.effectifCodes.includes(String(value).trim().toUpperCase())) return false;
    }
    return true;
  }

  function buildModel(ctx) {
    const active = activeFilters(ctx);
    if (ctx.entry?.zone && ctx.zoneData) {
      const zones = (ctx.zoneData.zones || []).filter((z) => Number(z.nbval) > 0);
      const hasMetric = Boolean(ctx.zoneData.metric);
      const metricKey = ctx.zoneData.metric?.key || ctx.zoneData.metric?.id || 'value';
      const rows = zones.map((z, i) => {
        const props = { w: z.w, s: z.s, e: z.e, n: z.n, nbval: z.nbval };
        if (hasMetric && z.value != null) props[metricKey] = z.value;
        if (z.value != null && props.value == null) props.value = z.value;
        return {
          id: `zone:${i + 1}`,
          title: `Zone ${i + 1} (${fmtInt(z.nbval)} nbval)`,
          lat: null,
          lon: null,
          hasPoint: false,
          properties: props,
          record: z,
        };
      });
      return {
        active,
        total: rows.length,
        rows,
        columns: columnsFor(ctx.id, rows),
        zones: true,
        nbvalTotal: ctx.entry.zoneStats?.nbvalTotal ?? rows.reduce((sum, r) => sum + Number(r.properties.nbval || 0), 0),
        metricKey: hasMetric ? metricKey : null,
      };
    }
    const records = Array.isArray(ctx.entry?.records) ? ctx.entry.records : [];
    const allRows = records.map((record, index) => makeRow(record, index));
    const columns = columnsFor(ctx.id, allRows);
    const rows = allRows.filter((row) => rowMatches(row, active));
    return {
      active,
      total: allRows.length,
      rows,
      columns,
      zones: false,
      excludedByFront: allRows.length - rows.length,
    };
  }

  /* ---------- référentiels NAF et effectif (lus à la source) ---------- */
  function ensureRefs() {
    for (const name of ['naf', 'effectif']) {
      const ref = state.refs[name];
      if (ref.status !== 'idle') continue;
      ref.status = 'loading';
      Promise.resolve()
        .then(() => fetch(`/api/atlas/zone-referentials?name=${encodeURIComponent(name)}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        }))
        .then(async (response) => {
          const body = await response.json().catch(() => null);
          if (!response.ok || !body?.ok) {
            const error = new Error(body?.error || `HTTP ${response.status}`);
            error.blocked = body?.blocked || null;
            error.status = response.status;
            throw error;
          }
          return body;
        })
        .then((body) => {
          ref.data = body;
          ref.error = null;
          ref.status = 'ready';
        })
        .catch((error) => {
          ref.data = null;
          ref.error = { reason: String(error?.message || error), status: error?.status ?? null, blocked: error?.blocked || null };
          ref.status = 'error';
        })
        .then(() => {
          if (state.open && state.layerId) render();
        });
    }
  }

  function filteredNafCategories() {
    const ref = state.refs.naf;
    if (!ref.data) return [];
    const query = normalizeText(ref.search);
    return (ref.data.categories || []).filter((c) => !query || normalizeText(`${c.code} ${c.label}`).includes(query));
  }

  function nafOptionsHtml(selectedCode) {
    const ref = state.refs.naf;
    if (!ref.data) return '<option value="">Chargement du référentiel NAF…</option>';
    const list = filteredNafCategories();
    const options = [`<option value="">Tous les codes NAF (${fmtInt(ref.data.count)})</option>`];
    const selected = selectedCode || '';
    if (selected && !list.some((c) => String(c.code).toUpperCase() === selected.toUpperCase())) {
      const found = (ref.data.categories || []).find((c) => String(c.code).toUpperCase() === selected.toUpperCase());
      if (found) options.push(`<option value="${esc(found.code)}">${esc(found.code)} — ${esc(found.label)}</option>`);
    }
    for (const category of list) {
      options.push(`<option value="${esc(category.code)}" ${String(category.code).toUpperCase() === selected.toUpperCase() ? 'selected' : ''}>${esc(category.code)} — ${esc(category.label)}</option>`);
    }
    return options.join('');
  }

  function nafCountText() {
    const ref = state.refs.naf;
    if (!ref.data) return ref.status === 'error' ? 'Référentiel NAF indisponible.' : 'Chargement du référentiel NAF…';
    const list = filteredNafCategories();
    const source = ref.data.source || {};
    return `${fmtInt(list.length)} / ${fmtInt(ref.data.count)} catégories NAF${ref.search ? ` pour « ${ref.search} »` : ''} · ${source.name || 'référentiel NAF'} · ${fmtInt(ref.data.bytes)} o · ${fmtInt(ref.data.latencyMs)} ms${ref.data.cached ? ' · cache' : ''}`;
  }

  function effectifOptionsHtml(selectedCode) {
    const ref = state.refs.effectif;
    if (!ref.data) return `<option value="">${ref.status === 'error' ? 'Référentiel des effectifs indisponible' : 'Chargement du référentiel des effectifs…'}</option>`;
    const selected = String(selectedCode || '').toUpperCase();
    const options = [`<option value="">Tous les effectifs (${fmtInt(ref.data.count)})</option>`];
    for (const category of ref.data.categories || []) {
      options.push(`<option value="${esc(category.code)}" ${String(category.code).toUpperCase() === selected ? 'selected' : ''}>${esc(category.code)} — ${esc(category.label)}</option>`);
    }
    return options.join('');
  }

  function updateRefControls(body) {
    if (!body?.querySelector) return;
    const select = body.querySelector('#zrNafSelect');
    if (select) {
      const selected = liveApi()?.zoneFilters?.(state.layerId)?.naf || '';
      select.innerHTML = nafOptionsHtml(selected);
      if (selected) select.value = selected;
    }
    const count = body.querySelector('#zrNafCount');
    if (count) count.textContent = nafCountText();
  }

  function blockedInline(block) {
    if (!block) return '';
    const parts = [];
    if (block.responseStatus != null) parts.push(`HTTP ${block.responseStatus}`);
    if (block.objectsRead != null) parts.push(`objets lus ${fmtInt(block.objectsRead)}${block.matched != null ? `/${fmtInt(block.matched)}` : ''}`);
    if (block.pages != null) parts.push(`${fmtInt(block.pages)} page(s)`);
    if (block.bytes != null) parts.push(`${fmtInt(block.bytes)} o`);
    if (block.latencyMs != null) parts.push(`${fmtInt(block.latencyMs)} ms`);
    if (block.limit && typeof block.limit === 'object') {
      parts.push(`plafond ${Object.entries(block.limit).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    }
    return parts.join(' · ');
  }

  function blockageItem(block) {
    if (!block || typeof block !== 'object') return '';
    const parts = blockedInline(block);
    return `<div class="item"><strong>${esc(block.reason || 'Blocage')}</strong>`
      + `${parts ? `<small>${esc(parts)}</small>` : ''}`
      + `${block.response ? `<small>${esc(String(block.response).slice(0, 300))}</small>` : ''}`
      + `${block.request ? `<small>${esc(String(block.request))}</small>` : ''}</div>`;
  }

  function excludedHtml(meta) {
    const bits = [];
    const add = (label, value) => {
      if (value != null && Number.isFinite(Number(value)) && Number(value) > 0) bits.push(`${label}=${fmtInt(value)}`);
    };
    const excluded = meta?.excluded || {};
    for (const key of Object.keys(excluded)) add(key, excluded[key]);
    if (Array.isArray(meta?.missingCommunes) && meta.missingCommunes.length) bits.push(`missingCommunes=${fmtInt(meta.missingCommunes.length)}`);
    if (Number(meta?.unplaced) > 0) bits.push(`unplaced=${fmtInt(meta.unplaced)}`);
    return bits.length ? `<small class="muted">Exclusions comptées : ${esc(bits.join(' · '))}</small>` : '';
  }

  function proofHtml(ctx) {
    const meta = ctx.meta || {};
    const entry = ctx.entry || {};
    const source = meta.source || {};
    const label = ctx.layer?.label || entry.desc?.label || ctx.id;
    const unit = meta.unit || ctx.layer?.unit || entry.desc?.unit || 'objets';
    const exact = meta.objects ?? entry.count ?? entry.records?.length ?? 0;
    const bbox = Array.isArray(meta.bbox) ? meta.bbox : null;
    const zoom = meta.zoom != null ? ` · zoom ${nf.format(meta.zoom)}` : '';
    const exactBits = [
      `lu ${fmtInt(meta.objectsRead ?? entry.count ?? exact)}`,
      meta.matched != null ? `annoncé ${fmtInt(meta.matched)}` : null,
      meta.unplaced != null ? `non placés ${fmtInt(meta.unplaced)}` : null,
    ].filter(Boolean).join(' · ');
    const extras = [];
    if (meta.millesime) extras.push(`millésime ${meta.millesime}`);
    if (meta.dataset) extras.push(`jeu ${meta.dataset}`);
    if (meta.populationMeasure) extras.push(`mesure ${meta.populationMeasure}`);
    if (Array.isArray(meta.communes)) extras.push(`${fmtInt(meta.communes.length)} commune(s) interrogée(s)`);
    if (meta.localization) {
      const l = meta.localization;
      const bm = l.byMethod || {};
      const ban = l.banIndex || {};
      extras.push(`localisation ${fmtInt(l.localized)}/${fmtInt(l.total)} (${l.rate != null ? `${(l.rate * 100).toFixed(1)} %` : '—'}) · source=${fmtInt(bm.source || 0)} · BAN=${fmtInt(bm.ban || 0)} · cadastre=${fmtInt(bm.cadastre || 0)} · géocodage=${fmtInt(bm.geocode || 0)} · non localisés=${fmtInt(l.nonLocalized || 0)} · hors bbox=${fmtInt(l.outsideBbox || 0)} · index BAN zone ${ban.available ? `${fmtInt(ban.records || 0)} adresse(s), ${fmtInt(ban.matched ?? ban.records ?? 0)} lue(s)` : 'indisponible'}`);
    }
    if (meta.matrixMethod) extras.push(`matrice ${meta.matrixMethod === 'osrm-table' ? 'OSRM table (1 appel, régulée)' : 'Géoplateforme par paires (repli)'}${meta.limit?.maxPoints != null ? ` · plafond ${fmtInt(meta.limit.maxPoints)} points` : ''}`);
    if (meta.melodi) extras.push(`Melodi régulée : ${fmtInt(meta.melodi.requests ?? 0)} requête(s), intervalle min ${fmtInt(meta.melodi.minIntervalMs ?? 0)} ms (max ${fmtInt(meta.melodi.maxRequestsPerMinute ?? 0)}/min)`);
    return `<div class="tile zr-proof" id="zrProof">
      <div class="zr-head"><strong id="zrTitle">${esc(label)}</strong><span class="chip" id="zrCount">${fmtInt(exact)} ${esc(unit)}</span></div>
      <small>Compteur exact : ${fmtInt(exact)} ${esc(unit)}${exactBits ? ` (${exactBits})` : ''}</small>
      <small id="zrBbox">Zone : bbox ${bbox ? bbox.map((v) => Number(v).toFixed(5)).join(', ') : '—'}${esc(zoom)}</small>
      <small id="zrSource">Source : ${esc(source.name || entry.provider || ctx.layer?.source || '—')}${source.endpoint ? ` · <a href="${esc(source.endpoint)}" target="_blank" rel="noopener noreferrer">${esc(source.endpoint)}</a>` : ''} · ${esc(source.license || entry.license || '—')}</small>
      <small id="zrDate">Date : ${esc(fmtDate(meta.fetchedAt || entry.readAt))} · ${fmtInt(meta.pages)} page(s) · ${fmtInt(meta.bytes)} o · ${fmtInt(meta.latencyMs)} ms${meta.cached ? ' · cache' : ''}${meta.fallback ? ' · repli local' : ''}</small>
      ${extras.length ? `<small id="zrExtras">${esc(extras.join(' · '))}</small>` : ''}
    </div>`;
  }

  function blockagesHtml(ctx) {
    const meta = ctx.meta || {};
    const entry = ctx.entry || {};
    const list = [];
    if (meta.blocked) list.push(meta.blocked);
    if (Array.isArray(meta.blockages)) list.push(...meta.blockages);
    if (entry.error && !list.some((b) => String(entry.error).includes(String(b?.reason || '')) || String(b?.reason || '').includes(String(entry.error)))) {
      list.push({ reason: String(entry.error), responseStatus: null, objectsRead: null, pages: 0, bytes: 0, latencyMs: 0 });
    }
    const excluded = excludedHtml(meta);
    if (!list.length) {
      return `<div id="zrBlockages" class="zr-ok"><small class="muted">Aucun blocage signalé : lecture complète.</small>${excluded}</div>`;
    }
    return `<div class="tile zr-blocked" id="zrBlockages"><strong>Blocages chiffrés</strong>${list.map(blockageItem).join('')}${excluded}</div>`;
  }

  function refErrorHtml(name, ref) {
    if (!ref.error) return '';
    return `<small class="zr-warn">Référentiel ${esc(name)} indisponible : ${esc(ref.error.reason)}${ref.error.blocked ? ` · ${esc(blockedInline(ref.error.blocked))}` : ''}</small>`;
  }

  function filtersHtml(ctx, model) {
    const ref = state.refs;
    const active = liveApi()?.zoneFilters?.(ctx.id) || { naf: '', effectif: '' };
    const nafSelect = nafOptionsHtml(active.naf || '');
    const effSelect = effectifOptionsHtml(active.effectif || '');
    return `<div class="tile zr-filters" id="zrFilters">
      <strong>Filtres NAF et tranche d’effectif</strong>
      <label for="zrNafSearch">Rechercher un code ou un libellé NAF</label>
      <input id="zrNafSearch" type="search" placeholder="Ex. libellé ou code NAF…" value="${esc(ref.naf.search)}" autocomplete="off">
      <label for="zrNafSelect">Code NAF</label>
      <select id="zrNafSelect">${nafSelect}</select>
      <small id="zrNafCount">${esc(nafCountText())}</small>
      ${refErrorHtml('NAF', ref.naf)}
      <label for="zrEffectifSelect">Tranche d’effectif salarié</label>
      <select id="zrEffectifSelect">${effSelect}</select>
      <small id="zrEffectifInfo">${ref.effectif.data
        ? `${esc(ref.effectif.data.source?.name || 'référentiel des effectifs')} · ${fmtInt(ref.effectif.data.count)} tranche(s) · ${fmtInt(ref.effectif.data.bytes)} o · ${fmtInt(ref.effectif.data.latencyMs)} ms${ref.effectif.data.cached ? ' · cache' : ''}`
        : (ref.effectif.status === 'error' ? 'Référentiel des effectifs indisponible.' : 'Chargement du référentiel des effectifs…')}</small>
      ${refErrorHtml('des effectifs', ref.effectif)}
      <small class="zr-active" id="zrActiveFilters">${esc(filterDescription(model.active))}</small>
      ${model.excludedByFront > 0 ? `<small>Filtrage local de la liste : ${fmtInt(model.excludedByFront)} objet(s) retiré(s) côté client.</small>` : ''}
      <div class="row"><button data-zr-action="reset-filters" type="button">Effacer les filtres</button></div>
    </div>`;
  }

  function listHtml(ctx, model) {
    const total = model.zones ? model.nbvalTotal : (ctx.meta?.objects ?? ctx.entry?.count ?? model.total);
    const rows = model.rows;
    const visible = rows.slice(0, state.visibleLimit);
    const pointCount = rows.filter((r) => r.hasPoint).length;
    const heading = model.zones
      ? `${fmtInt(rows.length)} zone(s) affichée(s) · ${fmtInt(total)} nbval`
      : `${fmtInt(rows.length)} objet(s) affiché(s)${rows.length !== model.total ? ` sur ${fmtInt(model.total)} lu(s)` : ''} · compteur source ${fmtInt(total)}`;
    const rowsHtml = visible.map((row, index) => {
      const selected = state.selected.has(row.id);
      const coordinates = row.hasPoint ? `${row.lat.toFixed(5)}, ${row.lon.toFixed(5)}` : '—';
      const fields = model.columns.map((col) => {
        const value = row.properties[col];
        return `<span><b>${esc(col)}</b> ${esc(value == null || value === '' ? '—' : value)}</span>`;
      }).join(' · ');
      return `<div class="item zr-row" data-zr-row="${esc(row.id)}">
        <label class="zr-pick" title="${row.hasPoint ? 'Sélectionner pour la tournée' : 'Objet sans point sélectionnable'}">
          <input type="checkbox" data-zr-pick="${esc(row.id)}" ${selected ? 'checked' : ''} ${row.hasPoint ? '' : 'disabled'} aria-label="Sélectionner ${esc(row.title)}">
          <span>${index + 1}</span>
        </label>
        <div class="zr-row-content">
          <div class="t"><span>${esc(row.title)}</span></div>
          <small class="mono">${esc(coordinates)}</small>
          ${fields ? `<small class="zr-fields">${fields}</small>` : ''}
        </div>
      </div>`;
    }).join('');
    const remaining = rows.length - visible.length;
    return `<div class="zr-list-head" id="zrListHead">${esc(heading)}</div>
      <div class="row zr-toolbar">
        <button data-zr-action="csv" type="button">Exporter CSV (${fmtInt(rows.length)} ligne${rows.length > 1 ? 's' : ''})</button>
        ${pointCount ? `<button data-zr-action="select-all" type="button">Sélectionner les ${fmtInt(pointCount)} point${pointCount > 1 ? 's' : ''}</button>` : ''}
        ${state.selected.size ? `<button data-zr-action="clear-selection" type="button">Tout désélectionner (${fmtInt(state.selected.size)})</button>` : ''}
      </div>
      ${model.columns.length ? `<small class="muted">Colonnes réelles : ${esc(model.columns.join(', '))}</small>` : ''}
      <div class="scroll zr-list" id="zrList">${rowsHtml || '<p class="muted" id="zrEmpty">Aucun objet affiché pour cette zone et ces filtres.</p>'}</div>
      ${remaining > 0 ? `<button class="zr-more" data-zr-action="more" type="button">Afficher ${fmtInt(Math.min(PAGE_ROWS, remaining))} ligne(s) de plus · ${fmtInt(remaining)} restante(s)</button>` : ''}`;
  }

  function formatDistanceMeters(meters) {
    const m = Number(meters);
    if (!Number.isFinite(m)) return '—';
    return m >= 1000 ? `${nf.format(m / 1000)} km` : `${fmtInt(Math.round(m))} m`;
  }

  function formatDurationSeconds(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s)) return '—';
    if (s < 60) return `${nf.format(s)} s`;
    const h = Math.floor(s / 3600);
    const min = Math.floor((s % 3600) / 60);
    const rest = Math.round(s % 60);
    return h > 0 ? `${h} h ${String(min).padStart(2, '0')} min` : `${min} min ${String(rest).padStart(2, '0')} s`;
  }

  function orderByProximity(points) {
    const list = (Array.isArray(points) ? points : []).filter(validPoint).map((p) => ({ ...p, lat: Number(p.lat), lon: Number(p.lon) }));
    if (list.length <= 2) return list;
    const remaining = list.slice(1);
    const ordered = [list[0]];
    while (remaining.length) {
      const last = ordered[ordered.length - 1];
      let best = 0;
      let bestDistance = Infinity;
      for (let i = 0; i < remaining.length; i += 1) {
        const distance = haversineKm([last.lon, last.lat], [remaining[i].lon, remaining[i].lat]);
        if (distance < bestDistance - 1e-12) {
          bestDistance = distance;
          best = i;
        }
      }
      ordered.push(remaining.splice(best, 1)[0]);
    }
    return ordered;
  }

  function summarizeTour(response) {
    const distances = response?.matrix?.distances;
    const durations = response?.matrix?.durations;
    if (!Array.isArray(distances) || !Array.isArray(durations)) return null;
    const n = Number(response?.points?.length || distances.length || 0);
    const legs = [];
    let distanceMeters = 0;
    let durationSeconds = 0;
    for (let i = 0; i < n - 1; i += 1) {
      const distance = Number(distances[i]?.[i + 1]);
      const duration = Number(durations[i]?.[i + 1]);
      if (!Number.isFinite(distance) || !Number.isFinite(duration)) return null;
      legs.push({ from: i, to: i + 1, distanceMeters: distance, durationSeconds: duration });
      distanceMeters += distance;
      durationSeconds += duration;
    }
    return { legs, distanceMeters, durationSeconds };
  }

  function tourHtml() {
    const selected = [...state.selected.values()];
    const pointRows = buildModel(context()).rows.filter((r) => r.hasPoint).length;
    const over = selected.length > MAX_TOUR_POINTS;
    const capWarning = over
      ? `<div class="zr-warn" id="zrTourCap">Plafond dépassé : ${fmtInt(selected.length)} points sélectionnés pour ${MAX_TOUR_POINTS} maximum. Aucune tournée tronquée : retirez ${fmtInt(selected.length - MAX_TOUR_POINTS)} point(s) ou videz la sélection.</div>`
      : '';
    const selectedHtml = selected.length ? selected.map((p, index) => `<div class="item zr-sel">
      <div class="t"><span>${index + 1}. ${esc(p.name)}</span><button data-zr-action="tour-remove" data-zr-id="${esc(p.id)}" type="button">Retirer</button></div>
      <small class="mono">${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}${p.source === 'carte' ? ' · point carte' : ''}</small>
    </div>`).join('') : '';
    let resultHtml = '';
    const tour = state.tour;
    if (tour?.pending) {
      resultHtml = `<div id="zrTourPending" class="zr-tour-result"><small>Calcul de l’ordre par proximité puis de la matrice réelle API Géoplateforme pour ${fmtInt(tour.ordered?.length || 0)} points…</small></div>`;
    } else if (tour?.error) {
      const err = tour.error;
      const detail = [];
      if (err.httpStatus != null) detail.push(`HTTP ${err.httpStatus}`);
      if (err.blocked) detail.push(blockedInline(err.blocked));
      if (err.limit) detail.push(`plafond ${Object.entries(err.limit).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      resultHtml = `<div id="zrTourError" class="zr-warn"><strong>Tournée non calculée</strong><br>${esc(err.reason || 'Erreur inconnue')}${detail.filter(Boolean).length ? ` · ${esc(detail.filter(Boolean).join(' · '))}` : ''}</div>`;
    } else if (tour?.response) {
      const summary = summarizeTour(tour.response);
      if (!summary) {
        resultHtml = `<div id="zrTourError" class="zr-warn"><strong>Tournée non calculée</strong><br>Réponse de matrice incomplète ou invalide.</div>`;
      } else {
        const ordered = tour.ordered || [];
        const list = ordered.map((p, i) => {
          const leg = summary.legs[i - 1];
          return `<li>${esc(p.name)} <small class="mono">(${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)})</small>${leg ? ` · trajet depuis le point ${i} : ${esc(formatDistanceMeters(leg.distanceMeters))} · ${esc(formatDurationSeconds(leg.durationSeconds))}` : ''}</li>`;
        }).join('');
        const source = tour.response.source || {};
        resultHtml = `<div id="zrTourResult" class="zr-tour-result">
          <strong id="zrTourTotals">Distance totale : ${esc(formatDistanceMeters(summary.distanceMeters))} · Durée totale : ${esc(formatDurationSeconds(summary.durationSeconds))}</strong>
          <small>Ordre de passage : proximité géographique réelle (distance haversine) depuis le 1er point sélectionné, puis temps de trajet réels de la matrice API Géoplateforme par paires.</small>
          <ol>${list}</ol>
          <small>Source : ${esc(source.name || 'API Géoplateforme — Calcul d’itinéraire')}${source.endpoint ? ` · <a href="${esc(source.endpoint)}" target="_blank" rel="noopener noreferrer">${esc(source.endpoint)}</a>` : ''}${tour.response.matrixMethod ? ` · ${tour.response.matrixMethod === 'osrm-table' ? 'OSRM table (1 appel, régulée)' : 'paires Géoplateforme (repli)'}` : ''}${tour.response.limit?.maxPoints != null ? ` · plafond ${fmtInt(tour.response.limit.maxPoints)} points` : ''} · ${fmtInt(tour.response.pairs)} paire(s) · ${fmtInt(tour.response.pages)} page(s) · ${fmtInt(tour.response.bytes)} o · ${fmtInt(tour.response.latencyMs)} ms${tour.cache ? ` · cache ${esc(tour.cache)}` : ''}</small>
        </div>`;
      }
    }
    return `<div class="tile zr-tour" id="zrTour">
      <strong>Plan de tournée</strong>
      <small>Sélection : ${fmtInt(selected.length)} point(s) · plafond ${MAX_TOUR_POINTS} points par tournée (matrice réelle OSRM table ou paires)${pointRows ? ` · ${fmtInt(pointRows)} point(s) dans la liste` : ''}.</small>
      ${capWarning}
      <div class="row">
        <button data-zr-action="tour-toggle-pick" type="button">${state.mapPick ? 'Terminer la sélection sur la carte' : 'Choisir des points sur la carte'}</button>
        <button data-zr-action="tour-compute" type="button">Calculer la tournée (${fmtInt(selected.length)} point${selected.length > 1 ? 's' : ''})</button>
        ${selected.length || state.tour ? '<button data-zr-action="tour-clear" type="button">Vider</button>' : ''}
      </div>
      ${state.mapPick ? '<small class="accent" id="zrPickHint">Mode carte : cliquez un point affiché sur la carte pour l’ajouter à la tournée. Cliquez « Terminer la sélection sur la carte » pour sortir.</small>' : ''}
      ${selectedHtml}
      ${resultHtml}
    </div>`;
  }

  /* ---------- calibrage RH simple, sans extrapolation ---------- */
  function rhKey(layerId, bbox, filters) {
    const f = filters || {};
    return `${layerId}|${blocksKey(bbox)}|${f.naf || ''}|${f.effectif || ''}`;
  }

  function populationValue(props) {
    for (const pattern of [/^population_municipale$/i, /^population$/i, /^pop.*municipale$/i, /population/i]) {
      for (const [key, value] of Object.entries(props || {})) {
        if (!pattern.test(key)) continue;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
      }
    }
    return null;
  }

  function findRhData(ctx, layerId) {
    const bbox = ctx.meta?.bbox;
    if (!Array.isArray(bbox)) return null;
    if (ctx.id === layerId && ctx.entry?.status === 'chargée' && ctx.meta) {
      return { records: ctx.entry.records || [], meta: ctx.meta };
    }
    const entry = liveApi()?.entry?.(layerId);
    if (entry?.status === 'chargée' && entry.fluxMeta?.bbox && sameBbox(entry.fluxMeta.bbox, bbox)) {
      return { records: entry.records || [], meta: entry.fluxMeta };
    }
    const filters = layerId === 'fr-entreprises' ? (liveApi()?.zoneFilters?.(layerId) || {}) : {};
    const cache = state.rhCache.get(rhKey(layerId, bbox, filters));
    if (cache?.loading) return { loading: true };
    if (cache?.error) return { error: cache.error };
    if (cache?.data) return cache.data;
    return null;
  }

  function rhHtml(ctx, model) {
    const bbox = ctx.meta?.bbox;
    if (!Array.isArray(bbox)) return '';
    if (ctx.id === 'fr-entreprises' || ctx.id === 'fr-population-communes') ensureRefs();
    const population = ctx.id === 'fr-population-communes'
      ? { records: ctx.entry.records || [], meta: ctx.meta }
      : findRhData(ctx, 'fr-population-communes');
    let enterprises;
    if (ctx.id === 'fr-entreprises') {
      enterprises = { rows: model.rows, meta: ctx.meta, active: model.active };
    } else {
      const ent = findRhData(ctx, 'fr-entreprises');
      if (ent?.error) enterprises = { error: ent.error };
      else if (ent?.loading) enterprises = { loading: true };
      else if (ent?.records) {
        const active = activeFilters({ id: 'fr-entreprises', meta: ent.meta });
        const rows = ent.records.map((r, i) => makeRow(r, i)).filter((row) => rowMatches(row, active));
        enterprises = { rows, meta: ent.meta, active };
      } else enterprises = null;
    }
    let popBlock = '';
    if (population?.error) {
      popBlock = `<div class="zr-rh-block"><strong>Population des communes</strong><small class="zr-warn">Population non chargée : ${esc(population.error.reason || 'erreur')}${population.error.blocked ? ` · ${esc(blockedInline(population.error.blocked))}` : ''}</small></div>`;
    } else if (population?.loading) {
      popBlock = '<div class="zr-rh-block"><strong>Population des communes</strong><small>Chargement de la population de la zone…</small></div>';
    } else if (population?.records) {
      const items = population.records.map((record, i) => {
        const props = propsOf(record);
        const name = String(props.nom || props.nom_officiel || props.commune_nom || record?.title || `Commune ${i + 1}`);
        return { name, value: populationValue(props), millesime: props.millesime ?? population.meta?.millesime ?? null };
      });
      const withValue = items.filter((item) => item.value != null);
      const total = withValue.reduce((sum, item) => sum + item.value, 0);
      const years = [...new Set(withValue.map((item) => item.millesime).filter((v) => v != null))];
      const missing = Array.isArray(population.meta?.missingCommunes) ? population.meta.missingCommunes.length : 0;
      const source = population.meta?.source || {};
      popBlock = `<div class="zr-rh-block" id="zrRhPopulation" data-zr-rh="population">
        <strong>Population des communes</strong>
        <small>Population cumulée : ${fmtInt(total)} habitant(s) · ${fmtInt(withValue.length)} commune(s) avec valeur${years.length ? ` · millésime ${esc(years.join(', '))}` : ''}${missing ? ` · ${fmtInt(missing)} commune(s) sans valeur (voir blocages)` : ''}</small>
        <small>Source : ${esc(source.name || 'INSEE Melodi')}${source.endpoint ? ` · ${esc(source.endpoint)}` : ''} · aucune extrapolation.</small>
        ${withValue.length ? `<ul class="zr-rh-list">${withValue.map((item) => `<li><span>${esc(item.name)}</span><b>${fmtInt(item.value)} hab.</b></li>`).join('')}</ul>` : '<small class="muted">Aucune commune avec population dans la zone.</small>'}
      </div>`;
    } else if (ctx.id === 'fr-population-communes') {
      popBlock = '<div class="zr-rh-block"><strong>Population des communes</strong><small>Aucune population lue.</small></div>';
    } else {
      popBlock = `<div class="zr-rh-block" id="zrRhPopulation"><strong>Population des communes</strong><small class="muted">Population de la zone non chargée pour cette bbox.</small><div class="row"><button data-zr-action="load-rh" data-zr-layer="fr-population-communes" type="button">Charger la population de la zone</button></div></div>`;
    }

    let entBlock = '';
    if (enterprises?.error) {
      entBlock = `<div class="zr-rh-block"><strong>Établissements et effectifs</strong><small class="zr-warn">Établissements non chargés : ${esc(enterprises.error.reason || 'erreur')}${enterprises.error.blocked ? ` · ${esc(blockedInline(enterprises.error.blocked))}` : ''}</small></div>`;
    } else if (enterprises?.loading) {
      entBlock = '<div class="zr-rh-block"><strong>Établissements et effectifs</strong><small>Chargement des établissements de la zone…</small></div>';
    } else if (enterprises?.rows) {
      const rows = enterprises.rows;
      const values = rows.map((row) => findField(row.properties, [/^tranche_effectif$/i, /tranche.*effectif/i, /^effectif$/i]));
      const present = values.filter((v) => v != null && String(v).trim() !== '').map((v) => String(v).trim().toUpperCase());
      const breakdown = new Map();
      for (const code of present) breakdown.set(code, (breakdown.get(code) || 0) + 1);
      const missing = rows.length - present.length;
      const active = enterprises.active;
      entBlock = `<div class="zr-rh-block" id="zrRhEntreprises" data-zr-rh="entreprises">
        <strong>Établissements et effectifs</strong>
        <small>Établissements visibles : ${fmtInt(rows.length)}${active?.nafCodes?.length || active?.effectifCodes?.length ? ` (${esc(filterDescription(active))})` : ' · sans filtre NAF/effectif'}.</small>
        <small>Tranche d’effectif renseignée : ${fmtInt(present.length)} / ${fmtInt(rows.length)}${missing ? ` · ${fmtInt(missing)} sans tranche` : ''}.</small>
        ${breakdown.size ? `<ul class="zr-rh-list">${[...breakdown.entries()].map(([code, count]) => `<li><span>${esc(code)}${labelFor('effectif', code) ? ` — ${esc(labelFor('effectif', code))}` : ''}</span><b>${fmtInt(count)}</b></li>`).join('')}</ul>` : ''}
        <small>Aucune extrapolation : les tranches d’effectif sont des intervalles de la source, pas un nombre de salariés.</small>
        <small>Source : ${esc(enterprises.meta?.source?.name || 'API Recherche d’Entreprises (SIRENE)')}${enterprises.meta?.millesime ? ` · millésime ${esc(enterprises.meta.millesime)}` : ''}.</small>
      </div>`;
    } else if (ctx.id === 'fr-entreprises') {
      entBlock = '<div class="zr-rh-block"><strong>Établissements et effectifs</strong><small>Aucun établissement lu.</small></div>';
    } else {
      entBlock = `<div class="zr-rh-block" id="zrRhEntreprises"><strong>Établissements et effectifs</strong><small class="muted">Établissements de la zone non chargés pour cette bbox.</small><div class="row"><button data-zr-action="load-rh" data-zr-layer="fr-entreprises" type="button">Charger les établissements de la zone</button></div></div>`;
    }
    return `<div class="tile zr-rh" id="zrRh"><strong>Calibrage RH simple</strong>${popBlock}${entBlock}</div>`;
  }

  /* ---------- CSV ---------- */
  function csvEscape(value) {
    const s = value == null ? '' : String(value);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toCsv(columns, rows) {
    const body = (rows || []).map((row) => (Array.isArray(row) ? row : columns.map((col) => row?.[col])).map(csvEscape).join(','));
    return `\uFEFF${[columns.map(csvEscape).join(','), ...body].join('\r\n')}\r\n`;
  }

  function csvFilename(id, date = new Date()) {
    const safe = String(id || 'zone').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'zone';
    const iso = date.toISOString();
    return `atlas-zone-${safe}-${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 16).replace(':', '')}.csv`;
  }

  function csvTable(model) {
    const reserved = new Set(['id', 'title', 'lat', 'lon']);
    const columns = ['id', 'title', 'lat', 'lon', ...model.columns.filter((c) => !reserved.has(c))];
    const rows = model.rows.map((row) => columns.map((col) => {
      if (col === 'id') return row.id;
      if (col === 'title') return row.title;
      if (col === 'lat') return row.hasPoint ? row.lat : '';
      if (col === 'lon') return row.hasPoint ? row.lon : '';
      return row.properties[col] ?? '';
    }));
    return { columns, rows };
  }

  function downloadCsv(filename, text) {
    const B = window.Blob || Blob;
    const U = window.URL || URL;
    const doc = window.document || document;
    const blob = new B([text], { type: 'text/csv;charset=utf-8' });
    const url = typeof U.createObjectURL === 'function' ? U.createObjectURL(blob) : null;
    const anchor = doc.createElement('a');
    anchor.href = url || '';
    anchor.download = filename;
    (doc.body || doc.documentElement)?.append?.(anchor);
    anchor.click?.();
    anchor.remove?.();
    if (url) setTimeout(() => U.revokeObjectURL?.(url), 500);
  }

  function exportCurrentCsv() {
    const ctx = context();
    const model = buildModel(ctx);
    const table = csvTable(model);
    const text = toCsv(table.columns, table.rows);
    const filename = csvFilename(ctx.id, new Date());
    downloadCsv(filename, text);
    return { filename, text, columns: table.columns, rows: table.rows };
  }

  /* ---------- actions ---------- */
  async function applyFilters(partial) {
    const id = state.layerId;
    if (!id) return;
    const current = liveApi()?.zoneFilters?.(id) || { naf: '', effectif: '' };
    const next = { naf: current.naf || '', effectif: current.effectif || '', ...partial };
    state.busy = true;
    state.selected.clear();
    state.tour = null;
    state.visibleLimit = PAGE_ROWS;
    render();
    try {
      await liveApi()?.setZoneFilters?.(id, next);
    } catch (error) {
      console.warn('ATLAS résultats zone filtres', error);
    } finally {
      state.busy = false;
      render();
    }
  }

  async function loadRhLayer(layerId) {
    const ctx = context();
    const bbox = ctx.meta?.bbox;
    if (!Array.isArray(bbox) || !layerId) return;
    const filters = layerId === 'fr-entreprises' ? (liveApi()?.zoneFilters?.(layerId) || {}) : {};
    const key = rhKey(layerId, bbox, filters);
    state.rhCache.set(key, { loading: true });
    render();
    try {
      const snapshot = await fluxApi()?.read?.(layerId, { zoom: layerId === 'fr-entreprises' ? 500 : 100 }, { bbox, filters });
      if (!snapshot) throw new Error('Lecture de la zone impossible');
      state.rhCache.set(key, { data: { records: snapshot.records || [], meta: snapshot.meta || null } });
    } catch (error) {
      state.rhCache.set(key, { error: { reason: String(error?.message || error), blocked: error?.blocked || null } });
    }
    render();
  }

  async function computeTour() {
    const points = [...state.selected.values()].filter(validPoint);
    if (points.length < 2) {
      state.tour = { ordered: points, error: { reason: 'Sélectionnez au moins 2 points pour calculer une tournée.', limit: { minPoints: 2 } } };
      render();
      return;
    }
    if (points.length > MAX_TOUR_POINTS) {
      state.tour = {
        ordered: points,
        error: {
          reason: `Plafond de tournée dépassé : ${fmtInt(points.length)} points sélectionnés pour ${MAX_TOUR_POINTS} maximum. La tournée n’est pas tronquée.`,
          limit: { maxPoints: MAX_TOUR_POINTS },
          selected: points.length,
        },
      };
      render();
      return;
    }
    const ordered = orderByProximity(points);
    state.tour = { ordered, pending: true };
    render();
    const pointsParam = ordered.map((p) => `${round6(p.lon)},${round6(p.lat)}`).join(';');
    const url = `/api/atlas/zone-travel?points=${encodeURIComponent(pointsParam)}`;
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || body.ok === false || body.mode !== 'matrix' || !body.matrix) {
        state.tour = {
          ordered,
          error: {
            reason: body?.error || `HTTP ${response.status}`,
            httpStatus: response.status,
            blocked: body?.blocked || null,
          },
        };
        render();
        return;
      }
      state.tour = {
        ordered,
        response: body,
        cache: response.headers?.get?.('x-zone-travel-cache') || null,
      };
      render();
    } catch (error) {
      state.tour = { ordered, error: { reason: String(error?.message || error), blocked: error?.blocked || null } };
      render();
    }
  }

  function onMapPick(hit) {
    if (!state.mapPick) return false;
    if (!hit || (hit.geometry && hit.geometry !== 'point')) {
      if (typeof window.toast === 'function') window.toast('Choisissez un point de la carte pour la tournée.');
      return true;
    }
    const lat = Number(hit.lat);
    const lon = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return true;
    const id = String(hit.id || `map:${lat.toFixed(5)},${lon.toFixed(5)}`);
    const name = String(hit.name || hit.attributes?.title || hit.attributes?.nom || 'Point de la carte');
    state.selected.set(id, { id, name, lat, lon, source: 'carte' });
    state.tour = null;
    render();
    if (typeof window.toast === 'function') window.toast(`Point ajouté à la tournée · ${state.selected.size} sélectionné(s)`);
    return true;
  }

  function currentRows() {
    return buildModel(context()).rows;
  }

  function selectAllPoints() {
    for (const row of currentRows()) {
      if (!row.hasPoint) continue;
      if (!state.selected.has(row.id)) state.selected.set(row.id, { id: row.id, name: row.title, lat: row.lat, lon: row.lon, source: 'liste' });
    }
    state.tour = null;
  }

  function runAsync(promise) {
    Promise.resolve(promise).catch((error) => console.warn('ATLAS résultats zone', error));
  }

  async function handleAction(action, button, event) {
    if (action === 'enable-layer') {
      await liveApi()?.toggle?.(state.layerId, true);
      render();
      return;
    }
    if (action === 'csv') {
      exportCurrentCsv();
      return;
    }
    if (action === 'tour-toggle-pick') {
      state.mapPick = !state.mapPick;
      render();
      return;
    }
    if (action === 'tour-compute') {
      await computeTour();
      return;
    }
    if (action === 'tour-clear') {
      state.selected.clear();
      state.tour = null;
      state.mapPick = false;
      render();
      return;
    }
    if (action === 'tour-remove') {
      state.selected.delete(button.dataset.zrId);
      state.tour = null;
      if (!state.selected.size) state.mapPick = false;
      render();
      return;
    }
    if (action === 'clear-selection') {
      state.selected.clear();
      state.tour = null;
      state.mapPick = false;
      render();
      return;
    }
    if (action === 'select-all') {
      selectAllPoints();
      render();
      return;
    }
    if (action === 'more') {
      state.visibleLimit += PAGE_ROWS;
      render();
      return;
    }
    if (action === 'reset-filters') {
      state.refs.naf.search = '';
      await applyFilters({ naf: '', effectif: '' });
      return;
    }
    if (action === 'load-rh') {
      await loadRhLayer(button.dataset.zrLayer);
      return;
    }
    return event;
  }

  function bind(body) {
    if (!body || body.__zrBound) return;
    body.__zrBound = true;
    body.addEventListener('click', (event) => {
      const target = event?.target?.closest?.('[data-zr-action]');
      if (!target) return;
      event.preventDefault?.();
      runAsync(handleAction(target.dataset.zrAction, target, event));
    });
    body.addEventListener('change', (event) => {
      const target = event?.target;
      if (!target) return;
      if (target.id === 'zrNafSelect') {
        runAsync(applyFilters({ naf: target.value || '' }));
        return;
      }
      if (target.id === 'zrEffectifSelect') {
        runAsync(applyFilters({ effectif: target.value || '' }));
        return;
      }
      const pickId = target.dataset?.zrPick;
      if (pickId) {
        if (target.checked) {
          const row = currentRows().find((r) => r.id === pickId);
          if (row?.hasPoint) state.selected.set(row.id, { id: row.id, name: row.title, lat: row.lat, lon: row.lon, source: 'liste' });
        } else {
          state.selected.delete(pickId);
        }
        state.tour = null;
        render();
      }
    });
    body.addEventListener('input', (event) => {
      const target = event?.target;
      if (target?.id === 'zrNafSearch') {
        state.refs.naf.search = target.value || '';
        updateRefControls(body);
      }
    });
  }

  function render() {
    if (!state.layerId) return null;
    const id = state.layerId;
    const layer = fluxApi()?.layer?.(id) || null;
    if (layer?.filters?.length) ensureRefs();
    const ctx = context();
    const html = htmlFor(ctx);
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    const existing = doc?.getElementById?.(`panel-${PANEL_KEY}`) || null;
    let scrollTop = 0;
    if (existing?.querySelector) {
      const oldBody = existing.querySelector('.body');
      if (oldBody) scrollTop = Number(oldBody.scrollTop) || 0;
    }
    const el = panel(PANEL_KEY, 'Résultats par zone', html);
    const body = el?.querySelector?.('.body') || el;
    if (body && scrollTop > 0) body.scrollTop = scrollTop;
    bind(body);
    return el;
  }

  function htmlFor(ctx) {
    const id = ctx.id;
    const label = ctx.layer?.label || ctx.entry?.desc?.label || id;
    if (!ctx.enabled) {
      return `<div class="zr-root"><div class="tile zr-proof"><div class="zr-head"><strong>${esc(label)}</strong><span class="chip">désactivée</span></div><p class="muted">Cette couche par zone n’est pas affichée. Activez-la pour lire la zone, ou utilisez le bouton ci-dessous.</p><div class="row"><button data-zr-action="enable-layer" type="button">Afficher la couche et lire la zone</button></div></div></div>`;
    }
    if (ctx.entry?.zone) {
      const model = buildModel(ctx);
      const stats = ctx.entry.zoneStats || {};
      const data = ctx.zoneData || {};
      const bbox = model.rows.reduce((acc, row) => {
        const p = row.properties;
        return acc ? [Math.min(acc[0], p.w), Math.min(acc[1], p.s), Math.max(acc[2], p.e), Math.max(acc[3], p.n)] : [p.w, p.s, p.e, p.n];
      }, null);
      const proof = `<div class="tile zr-proof" id="zrProof"><div class="zr-head"><strong id="zrTitle">${esc(label)}</strong><span class="chip" id="zrCount">${fmtInt(stats.nbvalTotal ?? model.nbvalTotal)} nbval</span></div>
        <small>Compteur exact : ${fmtInt(stats.nbvalTotal ?? model.nbvalTotal)} nbval · ${fmtInt(model.rows.length)} zone(s) affichée(s) · ${esc(data.mode === 'heatmap' ? 'heatmap par zones' : 'détail réel')} · maille ${esc(data.zonePas ?? '—')}° · niveau ${esc(data.level ?? '—')}</small>
        <small id="zrBbox">Zone : bbox ${bbox ? bbox.map((v) => Number(v).toFixed(5)).join(', ') : '—'}</small>
        <small id="zrSource">Source : ${esc(ctx.entry.desc?.sourceUrl || ctx.entry.provider || '—')} · ${esc(ctx.entry.license || '—')}</small>
        <small id="zrDate">Date : ${esc(fmtDate(ctx.entry.readAt))} · lecture locale</small></div>`;
      return `<div class="zr-root">${proof}<div id="zrBlockages" class="zr-ok"><small class="muted">Zones nbval : compteurs exacts, aucun blocage de lecture.</small></div>${listHtml(ctx, model)}${rhHtml(ctx, model)}</div>`;
    }
    if (ctx.entry?.error && !ctx.entry?.records?.length && !ctx.meta?.fetchedAt) {
      return `<div class="zr-root"><div class="tile zr-proof"><div class="zr-head"><strong>${esc(label)}</strong><span class="chip">échec</span></div><small class="muted">La lecture de la zone a échoué.</small></div>${blockagesHtml(ctx)}</div>`;
    }
    if (!ctx.entry || !ctx.meta) {
      const loading = !ctx.entry || ctx.entry.status === 'chargement…' || ctx.entry.status === 'chargée' && !ctx.meta;
      const errorHtml = ctx.entry?.error ? blockagesHtml(ctx) : '';
      if (ctx.entry?.error) {
        return `<div class="zr-root"><div class="tile zr-proof"><div class="zr-head"><strong>${esc(label)}</strong><span class="chip">échec</span></div><small class="muted">La lecture de la zone a échoué.</small></div>${errorHtml}</div>`;
      }
      return `<div class="zr-root"><div class="tile zr-proof"><div class="zr-head"><strong>${esc(label)}</strong><span class="chip">${ctx.entry?.status === 'chargée' ? 'lecture' : 'chargement'}</span></div><p class="muted">${loading ? 'Lecture de la zone en cours…' : 'Aucune donnée lue pour le moment.'}</p></div></div>`;
    }
    const model = buildModel(ctx);
    const proof = proofHtml(ctx);
    const blocks = blockagesHtml(ctx);
    const showFilters = Boolean(ctx.layer?.filters?.length);
    const loadingLine = state.busy ? '<div id="zrBusy" class="tile"><small class="muted">Nouvelle lecture de la zone avec les filtres appliqués…</small></div>' : '';
    return `<div class="zr-root">
      ${proof}
      ${blocks}
      ${loadingLine}
      ${showFilters ? filtersHtml(ctx, model) : ''}
      ${listHtml(ctx, model)}
      ${tourHtml()}
      ${rhHtml(ctx, model)}
    </div>`;
  }

  function open(id) {
    if (!id) return null;
    if (state.layerId !== id) {
      state.layerId = id;
      state.selected.clear();
      state.mapPick = false;
      state.tour = null;
      state.visibleLimit = PAGE_ROWS;
    }
    state.open = true;
    return render();
  }

  function entryChanged(id) {
    if (!state.open || state.layerId !== id) return;
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    if (doc?.getElementById && !doc.getElementById(`panel-${PANEL_KEY}`)) {
      state.open = false;
      return;
    }
    render();
  }

  window.ATLAS_ZONE_RESULTS = {
    open,
    render,
    entryChanged,
    applyFilters,
    computeTour,
    exportCsv: exportCurrentCsv,
    onMapPick,
    // fonctions pures, testées en VM
    haversineKm,
    orderByProximity,
    summarizeTour,
    formatDistanceMeters,
    formatDurationSeconds,
    csvEscape,
    toCsv,
    csvFilename,
    blockedInline,
    MAX_TOUR_POINTS,
  };
})();
