/* ATLAS — fiche du lieu augmentée.
 *
 * Au clic sur un lieu (ou via une recherche par nom / adresse / fait), la fiche
 * affiche quatre blocs : pivot et clés, couches jointes (source, date, chemin
 * d'association, confiance), flux live du point avec heure de lecture, et
 * chronologie tirée des seules dates présentes dans les données.
 */
(function (root) {
  'use strict';
  const place = root.ATLAS_PLACE;
  if (!place) return;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = raw => {
    try {
      const url = new URL(String(raw));
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
      if (url.username || url.password) return '';
      return url.href;
    } catch { return ''; }
  };
  const link = (raw, label) => {
    const href = safeUrl(raw);
    if (!href) return '';
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(label || 'Source lue')} ↗</a>`;
  };
  const time = value => {
    if (!value) return 'date inconnue';
    if (typeof value === 'string' && /^\d{4}(-\d\d){0,2}$/.test(value)) return value;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date) + ' UTC';
  };
  const pct = value => Number.isFinite(Number(value)) ? Math.round(Number(value) * 100) + ' %' : '—';
  const MODES = {
    'cle': 'clé normalisée',
    'geometrie': 'géométrie',
    'geocodage': 'géocodage direct',
    'adresse-rattachee': 'adresse rattachée (sans géocodage)',
    'adresse-croisee': 'adresse croisée',
    'nom': 'résolution par nom',
    'nom-web': 'recherche web (page lue)',
    'nom-croise': 'nom croisé avec une couche chargée',
    'ia': 'associé par analyse IA',
  };
  const OP_LABEL = { contenance: 'point dans la géométrie', proximite: 'proximité déclarée', egalite: 'égalité normalisée' };
  const modeLabel = match => (MODES[match.mode] || match.mode) +
    (match.op && OP_LABEL[match.op] ? ' · ' + OP_LABEL[match.op] : '');
  const STATUS_LABEL = {
    ok: 'lu', empty: 'vide', outside: 'hors emprise', unavailable: 'indisponible',
    joined: 'associée', unjoinable: 'non joignable',
  };

  function currentLayers() {
    const live = root.ATLAS_LIVE;
    const catalog = live?.catalog?.() || [];
    const layers = [];
    const unloadedLabels = [];
    let unloadedCount = 0;
    for (const desc of catalog) {
      const entry = live?.entry?.(desc.id);
      if (entry?.status === 'chargée' && Array.isArray(entry.records)) {
        layers.push({
          id: desc.id,
          label: entry.desc?.label || desc.label || desc.id,
          records: entry.records,
          readAt: entry.readAt || desc.readAt || null,
          provider: entry.provider || desc.provider || desc.source || desc.label || desc.id || null,
          license: entry.license || desc.license || null,
          sourceUrl: entry.sourceUrl || desc.sourceUrl || null,
          desc: entry.desc || desc,
          kind: entry.kind,
        });
      } else {
        unloadedCount += 1;
        if (unloadedLabels.length < 10) unloadedLabels.push(desc.label || desc.id);
      }
    }
    return { layers, unloaded: { count: unloadedCount, sample: unloadedLabels } };
  }

  function renderPivot(pivot) {
    const keys = pivot.keys || [];
    const keyHtml = keys.length
      ? `<ul class="pl-keys">${keys.map(key => `<li><b>${esc(key.value)}</b><span>${esc(key.type)}${key.shape ? ' · forme ' + esc(key.shape) : ''}${key.label && key.label !== key.value ? ' · ' + esc(key.label) : ''}</span></li>`).join('')}</ul>`
      : '<p class="pl-empty">Aucun identifiant de pivot renvoyé par les services pour ce point ; les jointures se rabattent sur la géométrie, les adresses et les noms.</p>';
    const services = (pivot.services || []).map(service =>
      `<li><b>${esc(service.label)}</b> <span class="pl-pill pl-${esc(service.status === 'ok' ? 'ok' : service.status === 'empty' ? 'empty' : 'off')}">${esc(STATUS_LABEL[service.status] || service.status)}</span> — ${esc(time(service.readAt))}${service.reason ? ' · ' + esc(service.reason) : ''}${service.sourceUrl ? ' · ' + link(service.sourceUrl, 'service') : ''}</li>`
    ).join('');
    return `<section class="pl-section" data-pl-section="pivot">
      <h4>Pivot du lieu</h4>
      <p class="pl-muted">Clés lues par les services de géocodage inverse (${esc(time(pivot.readAt))}).</p>
      ${keyHtml}
      <details class="pl-more"><summary>Services de pivot (${(pivot.services || []).length})</summary><ul class="pl-services">${services}</ul></details>
      <form class="pl-search" autocomplete="off">
        <label for="pl-query">Associer un nom, une adresse ou un fait d'actualité</label>
        <div class="pl-search-row">
          <input id="pl-query" name="q" type="search" placeholder="Ex. nom de lieu, adresse, titre d'actualité" maxlength="200">
          <button type="submit">Associer</button>
        </div>
      </form>
      <div class="pl-query" role="status" aria-live="polite"></div>
    </section>`;
  }

  function renderMatch(match) {
    const fields = (match.fields || []).slice(0, 6).map(f => `<span class="pl-field">${esc(f.key)} : ${esc(f.value)}</span>`).join('');
    return `<li class="pl-match">
      <div class="pl-match-head"><b>${esc(match.label)}</b><span class="pl-mode">${esc(modeLabel(match))}</span><span class="pl-conf">confiance ${esc(pct(match.confidence))}</span></div>
      <div class="pl-detail">${esc(match.detail || '')}</div>
      ${match.url ? `<div class="pl-link">${link(match.url, 'Page / service lu')}</div>` : ''}
      ${match.aiModel ? `<div class="pl-muted">Modèle ${esc(match.aiModel)} · proposition datée ${esc(time(match.aiReadAt))}</div>` : ''}
      ${fields ? `<div class="pl-fields">${fields}</div>` : ''}
    </li>`;
  }

  function renderLayers(summary) {
    const joined = summary.layers.filter(layer => layer.status === 'joined');
    const unavailable = summary.layers.filter(layer => layer.status === 'unavailable');
    const empty = summary.layers.filter(layer => layer.status !== 'joined' && layer.status !== 'unavailable');
    const counts = summary.counts || {};
    const declaredTotal = counts.declared ?? summary.layers.length;
    const loadedCount = counts.loaded ?? summary.layers.length;
    const unavailableCount = counts.unavailable ?? unavailable.length;
    const declaredDecisions = summary.unloaded?.declared?.decisions || [];
    const declaredRead = declaredDecisions.filter(d => d.status === 'lue').length;
    const declaredUnavailable = declaredDecisions.filter(d => d.status === 'indisponible' || d.status === 'sans-lecteur').length;
    const declaredOutside = declaredDecisions.filter(d => d.status === 'hors-emprise').length;
    const joinedHtml = joined.length ? joined.map(layer => `<details class="pl-layer" open>
      <summary><span>${esc(layer.label)}</span><span class="pl-badge">${esc(layer.matched)} associé(s)</span></summary>
      <div class="pl-layer-meta">source ${esc(layer.provider || 'non renseignée')}${layer.readAt ? ' · lecture ' + esc(time(layer.readAt)) : ''}${layer.license ? ' · ' + esc(layer.license) : ''}${layer.sourceUrl ? ' · ' + link(layer.sourceUrl, 'source') : ''}</div>
      <div class="pl-schema">schéma lu dans les données : ${esc(layer.schema.fields)} champs sur ${esc(layer.schema.inspected)}/${esc(layer.schema.total)} lignes${layer.schema.complete ? '' : ' (échantillon)'} · clés : ${esc(layer.schema.keys.map(k => k.field + ' (' + k.type + ')').join(', ') || 'aucune')} · géométrie : ${esc(layer.schema.spatial || 'aucune')} · rayon ${esc(layer.schema.proximityM)} m</div>
      ${(layer.notes || []).map(note => `<div class="pl-note">${esc(note)}</div>`).join('')}
      <ul class="pl-matches">${layer.matches.map(renderMatch).join('')}</ul>
      ${layer.attempts?.length ? `<details class="pl-more"><summary>Tentatives non abouties (${layer.attempts.length})</summary><ul class="pl-attempts">${layer.attempts.map(a => `<li>${esc(a.step)} · ${esc(a.service || 'service')} · ${esc(a.status)}${a.query ? ' · « ' + esc(a.query) + ' »' : ''}${a.reason ? ' — ' + esc(a.reason) : ''}</li>`).join('')}</ul></details>` : ''}
    </details>`).join('')
      : '<p class="pl-empty">Aucune couche chargée n’a d’enregistrement associé à ce point. Le détail des couches vides et non joignables est ci-dessous.</p>';
    const unavailableHtml = unavailable.length ? `<details class="pl-layer-group" open><summary>Couches indisponibles pour ce point (${unavailable.length})</summary>${unavailable.map(layer => `<div class="pl-layer-row">
      <b>${esc(layer.label)}</b> <span class="pl-pill pl-off">indisponible</span>
      <div class="pl-detail">${esc(layer.reason || 'lecture impossible')}</div>
      <div class="pl-schema">schéma : ${esc(layer.schema.fields)} champs · clés : ${esc(layer.schema.keys.map(k => k.field).join(', ') || 'aucune')} · géométrie : ${esc(layer.schema.spatial || 'aucune')}</div>
    </div>`).join('')}</details>` : '';
    const emptyHtml = empty.length ? `<details class="pl-layer-group"><summary>Couches sans association ou non joignables (${empty.length})</summary>${empty.map(layer => `<div class="pl-layer-row">
      <b>${esc(layer.label)}</b> ${layer.status === 'unjoinable' ? '<span class="pl-pill pl-off">non joignable</span>' : '<span class="pl-pill pl-empty">vide</span>'}
      <div class="pl-detail">${esc(layer.reason || 'aucune correspondance')}</div>
      ${layer.attempts?.length ? `<ul class="pl-attempts">${layer.attempts.map(a => `<li>${esc(a.step)} · ${esc(a.service || 'service')} · ${esc(a.status)}${a.query ? ' · « ' + esc(a.query) + ' »' : ''}${a.reason ? ' — ' + esc(a.reason) : ''}</li>`).join('')}</ul>` : ''}
      <div class="pl-schema">schéma : ${esc(layer.schema.fields)} champs · clés : ${esc(layer.schema.keys.map(k => k.field).join(', ') || 'aucune')} · géométrie : ${esc(layer.schema.spatial || 'aucune')}</div>
    </div>`).join('')}</details>` : '';
    return `<section class="pl-section" data-pl-section="layers">
      <h4>Ce que disent les couches (${counts.joined ?? joined.length} jointe(s) / ${loadedCount} lue(s) sur ${declaredTotal} déclarée(s))</h4>
      <p class="pl-muted">${summary.layers.length ? `Schéma lu dans les données de chaque couche ; ${counts.joined ?? joined.length} jointe(s), ${counts.empty ?? empty.length} vide(s), ${counts.unjoinable ?? 0} non joignable(s), ${unavailableCount} indisponible(s).` : 'Aucune couche chargée dans le catalogue.'}${summary.unloaded?.declared ? ` Index déclaré : ${declaredRead} couche(s) lue(s) sur ${declaredDecisions.length} déclarée(s) (${declaredUnavailable} indisponible(s), ${declaredOutside} hors-emprise).` : ''}${summary.unloaded?.count ? ` ${summary.unloaded.count} couche(s) du catalogue non chargée(s) ne sont pas jointes.` : ''}</p>
      ${declaredDecisions.length ? `<details class="pl-more"><summary>Index déclaré : décisions par couche (${declaredDecisions.length})</summary><ul class="pl-attempts">${declaredDecisions.map(d => `<li><b>${esc(d.label)}</b> · ${esc(d.status)}${d.mode ? ' · ' + esc(d.mode) : ''}${d.matchedTypes?.length ? ' (' + esc(d.matchedTypes.join(', ')) + ')' : ''}${d.count != null ? ' · ' + esc(d.count) + ' enregistrement(s)' : ''}${d.reason ? ' — ' + esc(d.reason) : ''}</li>`).join('')}</ul></details>` : ''}
      ${summary.unloaded?.count ? `<details class="pl-more"><summary>Couches du catalogue non chargées (${summary.unloaded.count})</summary><div class="pl-detail">${esc((summary.unloaded.sample || []).join(', '))}${summary.unloaded.count > (summary.unloaded.sample || []).length ? ' …' : ''}</div></details>` : ''}
      ${joinedHtml}
      ${unavailableHtml}
      ${emptyHtml}
    </section>`;
  }

  function renderLive(live) {
    if (!live?.length) return '<section class="pl-section" data-pl-section="live"><h4>Flux live du lieu</h4><p class="pl-empty">Aucun fournisseur de flux live enregistré.</p></section>';
    const lines = live.map(provider => {
      const items = (provider.items || []).map(item => `<li>
        <b>${esc(item.title || '')}</b>${item.detail ? ' — ' + esc(item.detail) : ''}
        ${item.date ? `<span class="pl-date">${esc(time(item.date))}</span>` : ''}
        ${item.url ? ' ' + link(item.url, 'source') : ''}
      </li>`).join('');
      const coverage = provider.coverage?.kind === 'bbox' && Array.isArray(provider.coverage.bbox)
        ? `${provider.coverage.label || 'emprise déclarée'} [${provider.coverage.bbox.map(v => Number(v).toFixed(2)).join(', ')}]`
        : provider.coverage?.kind === 'world' ? 'emprise mondiale' : 'emprise non déclarée';
      const pulse = provider.status === 'ok' ? 'ok' : provider.status === 'empty' || provider.status === 'outside' ? 'empty' : 'off';
      return `<li class="pl-live-row">
        <div class="pl-match-head"><b>${esc(provider.label)}</b><span class="pl-pill pl-${pulse}">${esc(STATUS_LABEL[provider.status] || provider.status)}</span><span class="pl-date">lu ${esc(time(provider.readAt))}</span></div>
        <div class="pl-detail">${esc(provider.summary || '')}${provider.reason ? (provider.summary ? ' · ' : '') + esc(provider.reason) : ''}</div>
        <div class="pl-schema">${esc(coverage)}${provider.sourceUrl ? ' · ' + link(provider.sourceUrl, 'flux') : ''}</div>
        ${items ? `<ul class="pl-live-items">${items}</ul>` : ''}
      </li>`;
    }).join('');
    return `<section class="pl-section" data-pl-section="live">
      <h4>Flux live du lieu</h4>
      <p class="pl-muted">Chaque flux est interrogé pour le point ; heure de lecture et emprise sont affichées, un flux indisponible reste écrit.</p>
      <ul class="pl-live">${lines}</ul>
    </section>`;
  }

  function renderTimeline(timeline) {
    if (!timeline?.length) {
      return `<section class="pl-section" data-pl-section="timeline"><h4>Chronologie du lieu</h4><p class="pl-empty">Aucune date présente dans les enregistrements associés ; aucune date n’est inventée.</p></section>`;
    }
    const items = timeline.map(entry => `<li>
      <span class="pl-date-badge">${esc(entry.date)}</span>
      <div><b>${esc(entry.label)}</b><div class="pl-muted">${esc(entry.layerLabel)} · source ${esc(entry.source || 'non renseignée')}${entry.readAt ? ' · lecture ' + esc(time(entry.readAt)) : ''} · chemin ${esc(MODES[entry.mode] || entry.mode)}</div></div>
    </li>`).join('');
    return `<section class="pl-section" data-pl-section="timeline">
      <h4>Chronologie du lieu (${timeline.length})</h4>
      <p class="pl-muted">Dates lues telles quelles dans les enregistrements associés, dans l’ordre.</p>
      <ol class="pl-timeline">${items}</ol>
    </section>`;
  }

  function renderSummary(summary) {
    return `<div class="pl-summary">
      <p class="pl-muted">Lecture du ${esc(time(summary.readAt))} · ${esc(summary.notes[0] || '')}</p>
      ${summary.notes.slice(1).map(note => `<p class="pl-note">${esc(note)}</p>`).join('')}
      ${renderPivot(summary.pivot)}
      ${renderLayers(summary)}
      ${renderLive(summary.live)}
      ${renderTimeline(summary.timeline)}
    </div>`;
  }

  function renderAiAnalysis(ai) {
    if (!ai) return '';
    if (!ai.available) {
      return `<p class="pl-note">Analyse IA : indisponible — ${esc(ai.reason || 'raison inconnue')}. La résolution par nom reste active par géocodage, recherche web, actualités, croisement des couches chargées et chemins déterministes.</p>`;
    }
    const mode = ai.mode || ai.state || null;
    const modeLabel = mode === 'keyless' ? 'sans clé (keyless)' : mode === 'key' ? 'à clé (key)' : null;
    const provider = ai.providerLabel || ai.provider || null;
    const head = `Analyse IA : disponible${ai.model ? ' (modèle ' + esc(ai.model) + ')' : ''}${provider ? ' · fournisseur ' + esc(provider) : ''}${modeLabel ? ' · ' + esc(modeLabel) : ''} — proposition datée le ${esc(time(ai.readAt))}`;
    const a = ai.analysis;
    const coord = (lat, lon) => Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))
      ? `${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}` : null;
    let body = '';
    if (a) {
      const confidence = Number.isFinite(Number(a.confidence)) ? Math.round(Number(a.confidence)) + ' %' : '—';
      const point = coord(a.lat, a.lon);
      body = `<div class="pl-ai-proposal">
        <div class="pl-match-head"><b>${esc(a.name || 'proposition IA')}</b>${a.type ? `<span class="pl-mode">${esc(a.type)}</span>` : ''}<span class="pl-conf">confiance ${esc(confidence)}</span></div>
        <div class="pl-detail">${point ? 'coordonnées proposées ' + esc(point) : 'coordonnées non fournies par le modèle'}${ai.extraction ? ' · lecture ' + esc(ai.extraction) + ' du JSON' : ''}</div>
        <div class="pl-detail">Justification : ${esc(a.justification || 'absente')}</div>
        <div class="pl-detail">Source lue : ${a.sourceUrl ? link(a.sourceUrl, a.source || 'source citée') : esc(a.source || 'aucune source lue')}</div>
      </div>`;
    } else if (ai.proposals?.length) {
      body = `<div class="pl-detail">${esc(ai.proposals.length)} proposition(s) datée(s) le ${esc(time(ai.readAt))}${ai.sourceUrl ? ' · ' + link(ai.sourceUrl, 'source lue') : ''}</div>`;
    } else {
      body = `<div class="pl-detail">Aucune proposition pour cette requête.</div>`;
    }
    const disagreements = (ai.disagreements || []).map(d => {
      const aiPoint = coord(d.ai?.lat, d.ai?.lon);
      const detPoint = coord(d.deterministic?.lat, d.deterministic?.lon);
      return `<p class="pl-note pl-disagreement"><b>Désaccord affiché (non arbitré)</b> — ${esc(d.reason || 'l’IA et un chemin déterministe diffèrent')} · IA ${aiPoint ? esc(aiPoint) : 'sans coordonnées'} · déterministe « ${esc(d.deterministic?.label || '')} » ${detPoint ? esc(detPoint) : ''} (${esc(d.deterministic?.step || '')} · ${esc(d.deterministic?.source || '')})${d.deterministic?.url ? ' · ' + link(d.deterministic.url, 'page lue') : ''}</p>`;
    }).join('');
    return `<div class="pl-ai"><p class="pl-note">${head}</p>${body}${disagreements ? `<div class="pl-disagreements">${disagreements}</div>` : ''}</div>`;
  }

  function renderQueryResult(result) {
    const steps = result.steps.map(step => `<li>
      <b>${esc(step.service)}</b> <span class="pl-pill pl-${step.status === 'ok' ? 'ok' : step.status === 'vide' ? 'empty' : 'off'}">${esc(step.status === 'vide' ? 'vide' : step.status === 'indisponible' ? 'indisponible' : step.status === 'rejet' ? 'rejeté' : step.status === 'ok' ? 'lu' : step.status)}</span>
      ${step.count != null ? ' · ' + esc(step.count) + ' résultat(s)' : ''}${step.at ? ' · ' + esc(time(step.at)) : ''}${step.reason ? ' · ' + esc(step.reason) : ''}${step.url ? ' · ' + link(step.url, 'appel lu') : ''}
    </li>`).join('');
    const ai = renderAiAnalysis(result.ai);
    const candidates = result.candidates.length
      ? `<ul class="pl-candidates">${result.candidates.slice(0, 10).map(candidate => `<li>
          <div class="pl-match-head"><b>${esc(candidate.label)}</b><span class="pl-mode">${esc(MODES[candidate.step === 'recherche-web' ? (candidate.source?.includes('IA') ? 'ia' : 'nom-web') : candidate.step === 'croisement' ? 'nom-croise' : candidate.step === 'ia' ? 'ia' : 'geocodage'] || candidate.step)}</span><span class="pl-conf">confiance ${esc(pct(candidate.confidence))}</span></div>
          <div class="pl-detail">${esc(candidate.source || '')}${candidate.distanceM != null ? ' · à ' + Math.round(candidate.distanceM) + ' m du pivot' : ''} · ${esc(candidate.lat.toFixed(5) + ', ' + candidate.lon.toFixed(5))}${candidate.url ? ' · ' + link(candidate.url, 'page lue') : ''}</div>
          ${candidate.extract ? `<div class="pl-detail">${esc(candidate.extract)}</div>` : ''}
          <button type="button" class="pl-open" data-pl-open data-lat="${esc(candidate.lat)}" data-lon="${esc(candidate.lon)}" data-name="${esc(candidate.label)}">Afficher la fiche de ce lieu</button>
        </li>`).join('')}</ul>${result.candidates.length > 10 ? `<p class="pl-more-note">${result.candidates.length} candidat(s) trouvés, 10 affichés (plafond d’affichage déclaré).</p>` : ''}`
      : `<p class="pl-empty">Aucun lieu associé à « ${esc(result.query)} ». Les services interrogés et leurs raisons sont listés ci-dessous ; ${result.ai?.available ? 'l’IA n’a rendu aucune proposition géolocalisée' : 'l’analyse IA est indisponible (' + esc(result.ai?.reason || 'non branchée') + ')'}.</p>`;
    return `<div class="pl-steps">${ai}<details class="pl-more" open><summary>Services interrogés et sources lues (${result.steps.length})</summary><ul class="pl-service-steps">${steps}</ul></details></div>${candidates}`;
  }

  function openPlace({ lat, lon, name, attributes, keys, source, keysLabel, keysUrl } = {}) {
    const nlat = Number(lat), nlon = Number(lon);
    if (!Number.isFinite(nlat) || !Number.isFinite(nlon)) return false;
    if (typeof root.atlasInfoCard !== 'function') return false;
    const payload = {
      kind: 'place',
      nature: 'real',
      name: name || 'Lieu cliqué',
      id: 'place:' + nlat.toFixed(5) + ',' + nlon.toFixed(5),
      lat: nlat,
      lon: nlon,
      geometry: 'point',
      source: source || 'Pivot du lieu',
      readAt: new Date().toISOString(),
    };
    if (attributes && typeof attributes === 'object') payload.attributes = attributes;
    if (Array.isArray(keys) && keys.length) {
      payload.placeKeys = keys;
      payload.placeKeysLabel = keysLabel || source || 'Données attachées au point';
      if (keysUrl) payload.placeKeysUrl = keysUrl;
    }
    return root.atlasInfoCard(payload);
  }

  function nearbyPlacesFromLayers(layers, lat, lon, radiusM = 1500) {
    if (!Array.isArray(layers) || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
    const out = [];
    const seen = new Set();
    for (const layer of layers) {
      if (!Array.isArray(layer?.records)) continue;
      for (const record of layer.records) {
        if (!record || typeof record !== 'object') continue;
        const rlat = Number(record.lat ?? record.latitude);
        const rlon = Number(record.lon ?? record.longitude ?? record.lng);
        if (!Number.isFinite(rlat) || !Number.isFinite(rlon)) continue;
        const distanceM = Math.hypot((rlon - lon) * kx, (rlat - lat) * ky);
        if (distanceM > radiusM) continue;
        const name = String(record.label || record.nom || record.name || record.stopName || record.stop_name || record.title || '').trim();
        if (!name) continue;
        const key = name.toLowerCase() + '|' + rlat.toFixed(4) + '|' + rlon.toFixed(4);
        if (seen.has(key)) continue;
        seen.add(key);
        const attributes = {};
        let attrCount = 0;
        for (const [k, v] of Object.entries(record)) {
          if (attrCount >= 8) break;
          if (['string', 'number', 'boolean'].includes(typeof v) && String(v).length <= 120 && !/^(lat|lon|latitude|longitude|geometry)$/i.test(k)) {
            attributes[k] = v;
            attrCount += 1;
          }
        }
        out.push({
          qid: null,
          label: name,
          description: '',
          lat: rlat,
          lon: rlon,
          distanceM: Math.round(distanceM),
          source: layer.provider || layer.label || layer.id || 'Couche déclarée',
          layerId: layer.id || null,
          layerName: layer.label || layer.id || '',
          attributes,
        });
      }
    }
    out.sort((a, b) => a.distanceM - b.distanceM);
    return out.slice(0, 24);
  }

  async function attach(cardEl, targetPlace) {
    if (!cardEl || !targetPlace) return;
    const host = cardEl.querySelector?.('[data-ic-place]') || cardEl.querySelector?.('.atlas-infocard');
    if (!host) return;
    let resolveReady;
    cardEl._plReady = new Promise(resolve => { resolveReady = resolve; });
    if (!host.dataset.plBound) {
      host.dataset.plBound = '1';
      host.addEventListener('click', event => {
        const button = event.target.closest?.('[data-pl-open]');
        if (!button) return;
        event.preventDefault();
        const lat = Number(button.dataset.lat), lon = Number(button.dataset.lon);
        const name = button.dataset.name || 'Lieu associé';
        if (Number.isFinite(lat) && Number.isFinite(lon)) openPlace({ lat, lon, name });
      });
      host.addEventListener('submit', async event => {
        const form = event.target.closest?.('form.pl-search');
        if (!form) return;
        event.preventDefault();
        const input = form.querySelector('input[name="q"]');
        const query = String(input?.value || '').trim();
        const out = host.querySelector('.pl-query');
        if (!query) { if (out) out.innerHTML = '<p class="pl-empty">Saisissez un nom, une adresse ou un fait à associer.</p>'; return; }
        if (out) out.innerHTML = `<p class="pl-muted">Recherche de « ${esc(query)} » par géocodage, pages web, couches chargées et analyse IA…</p>`;
        try {
          const result = await place.resolveQuery(query, {
            pivot: host._plPivot || null,
            crossLookup: host._plCross?.lookup || null,
          });
          if (out) out.innerHTML = renderQueryResult(result);
        } catch (error) {
          if (out) out.innerHTML = `<p class="pl-empty">Résolution impossible : ${esc(String(error?.message || error).slice(0, 180))}</p>`;
        }
      });
    }
    host._plToken = (host._plToken || 0) + 1;
    const token = host._plToken;
    host.innerHTML = `<section class="pl-section"><h4>Pivot du lieu</h4><p class="pl-muted">Lecture du géocodage inverse et des couches chargées…</p></section>`;
    try {
      const pivot = await place.resolvePivot(targetPlace.lat, targetPlace.lon, {
        keys: targetPlace.keys,
        keysLabel: targetPlace.keysLabel,
        keysUrl: targetPlace.keysUrl,
      });
      host._plPivot = pivot;
      if (token !== host._plToken) { resolveReady(null); return; }
      const snapshot = currentLayers();
      const declaredIndex = root.ATLAS_PLACE_LAYERS || null;
      host.innerHTML = renderPivot(pivot) + `<section class="pl-section"><h4>Ce que disent les couches</h4><p class="pl-muted">Rapprochement générique sur ${snapshot.layers.length} couche(s) chargée(s), l’index déclaré et les flux live…</p></section>`;
      const declared = declaredIndex && typeof place.loadDeclaredLayers === 'function'
        ? await place.loadDeclaredLayers({ index: declaredIndex, pivot, timeoutMs: 18000 })
        : { layers: [], decisions: [] };
      if (token !== host._plToken) { resolveReady(null); return; }
      const knownIds = new Set(snapshot.layers.map(layer => layer.id));
      for (const layer of declared.layers || []) {
        if (knownIds.has(layer.id)) continue;
        snapshot.layers.push(layer);
        knownIds.add(layer.id);
      }
      const decisions = declared.decisions || [];
      snapshot.unloaded = {
        ...snapshot.unloaded,
        declared: { selected: decisions.filter(d => d.status === 'lue').length, decisions },
      };
      const layersWithSchema = snapshot.layers.map(layer => ({ ...layer, schema: place.schemaFor(layer.records, layer) }));
      host._plCross = place.buildCrossIndex(layersWithSchema);
      const summary = await place.summarize({
        pivot,
        layers: snapshot.layers,
        unloaded: snapshot.unloaded,
      });
      if (token !== host._plToken) { resolveReady(null); return; }
      host.innerHTML = renderSummary(summary);
      host._plSummary = summary;
      const nearbyPlaces = nearbyPlacesFromLayers(snapshot.layers, Number(targetPlace.lat), Number(targetPlace.lon), 1500);
      cardEl._plNearbyPlaces = nearbyPlaces;
      resolveReady({ summary, nearbyPlaces });
    } catch (error) {
      if (token !== host._plToken) { resolveReady(null); return; }
      host.innerHTML = `<section class="pl-section"><h4>Lecture du lieu</h4><p class="pl-empty">Lecture impossible : ${esc(String(error?.message || error).slice(0, 200))}</p></section>`;
      resolveReady(null);
    }
  }

  async function openByName(text, options = {}) {
    const result = await place.resolveQuery(text, {
      pivot: options.pivot || null,
      crossLookup: options.crossLookup || null,
    });
    const candidate = result.candidates[0];
    if (!candidate) return result;
    openPlace({ lat: candidate.lat, lon: candidate.lon, name: candidate.title || candidate.label });
    return result;
  }

  place.attach = attach;
  place.open = openPlace;
  place.openByName = openByName;
  async function reverseCommuneName(lat, lon) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const url = 'https://geo.api.gouv.fr/communes?lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lon) + '&fields=nom&format=json';
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return '';
      const rows = await response.json();
      return Array.isArray(rows) && rows[0]?.nom ? String(rows[0].nom).trim() : '';
    } catch {
      return '';
    } finally {
      clearTimeout(timer);
    }
  }
  root.atlasPlaceAt = async (lat, lon, name) => {
    let label = String(name || '').trim();
    if (!label || label === 'Lieu cliqué') {
      const commune = await reverseCommuneName(lat, lon);
      if (commune) label = commune;
    }
    return openPlace({ lat, lon, name: label || 'Lieu cliqué' });
  };
})(typeof window !== 'undefined' ? window : globalThis);
