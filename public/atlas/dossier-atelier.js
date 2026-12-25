/* Étape 71 — le dossier projet vit à l'écran : panneau latéral (desktop) / tiroir (mobile),
 * sélecteur d'indicateurs posés sur le globe, film du débat des agents avec pause/avance/sortie.
 * Aucun chiffre n'est calculé ici : tout vient de l'écran structuré produit par l'équipe d'agents. */
(function () {
  'use strict';
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const exp = () => window.ATLAS_EXPERIENCE;
  const desktop = () => window.innerWidth > 900;

  const state = {
    ecran: null, action: null, activeInd: null, panelOpen: false, sheetOpen: false,
    film: { on: false, index: 0, playing: false, timer: null, steps: [] },
    tickTimer: null,
  };

  function ensureUI() {
    if ($('#atlasDossierRoot')) return;
    const root = document.createElement('div');
    root.id = 'atlasDossierRoot';
    root.innerHTML = `
      <aside id="atlasDossierPanel" class="adp-panel" aria-label="Dossier projet" aria-hidden="true">
        <header class="adp-head" id="adpHead"></header>
        <div class="adp-body" id="adpBody" tabindex="0"></div>
      </aside>
      <nav id="atlasDossierTabs" class="adp-tabs" aria-label="Accès carte, chat, dossier">
        <button type="button" data-adp-tab="carte">Carte</button>
        <button type="button" data-adp-tab="chat">Chat</button>
        <button type="button" data-adp-tab="dossier">Dossier</button>
      </nav>
      <section id="atlasFilmBar" class="adp-film" aria-live="polite" aria-hidden="true">
        <div class="adp-film-head">
          <span class="adp-film-badge">FILM DU DÉBAT</span>
          <span class="adp-film-count" id="adpFilmCount"></span>
          <span class="adp-film-controls">
            <button type="button" id="adpFilmPrev" aria-label="Étape précédente">◀ Préc.</button>
            <button type="button" id="adpFilmPlay" aria-label="Pause ou lecture">⏸ Pause</button>
            <button type="button" id="adpFilmNext" aria-label="Étape suivante">Suiv. ▶</button>
            <button type="button" id="adpFilmExit" aria-label="Quitter le film">✕ Sortir</button>
          </span>
        </div>
        <strong id="adpFilmTitle"></strong>
        <p id="adpFilmText"></p>
      </section>`;
    document.body.append(root);

    $('#adpHead').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-adp-close]');
      if (btn) setPanel(false);
    });
    $('#adpBody').addEventListener('click', (e) => {
      const indBtn = e.target.closest('[data-ind-id]');
      if (indBtn) { selectIndicator(indBtn.dataset.indId, { focus: true }); return; }
      const filmBtn = e.target.closest('[data-adp-play-film]');
      if (filmBtn) { playFilm(); return; }
      const stepBtn = e.target.closest('[data-adp-film-step]');
      if (stepBtn) { playFilm(); if (state.film.on) goFilm(Number(stepBtn.dataset.adpFilmStep), { manual: true }); return; }
      const simBtn = e.target.closest('[data-adp-sim]');
      if (simBtn) {
        stopFilm({ silent: true });
        const action = state.action;
        if (action?.simulation?.active) {
          window.ATLAS_AI_WORKSPACE?.close?.();
          exp()?.enterSimulationMode?.(action.simulation, action);
          window.toast?.(`Mode simulation terrain : ${action.simulation.site?.nom || 'site'}`);
        }
        return;
      }
      const invBtn = e.target.closest('[data-adp-invest]');
      if (invBtn) { lancerInvestissement(); return; }
    });
    $('#atlasDossierTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-adp-tab]');
      if (tab) onTab(tab.dataset.adpTab);
    });
    $('#adpFilmPlay').addEventListener('click', () => toggleFilmPlay());
    $('#adpFilmNext').addEventListener('click', () => { if (state.film.on) goFilm(Math.min(state.film.steps.length - 1, state.film.index + 1), { manual: true }); });
    $('#adpFilmPrev').addEventListener('click', () => { if (state.film.on) goFilm(Math.max(0, state.film.index - 1), { manual: true }); });
    $('#adpFilmExit').addEventListener('click', () => stopFilm());
  }

  function setPanel(open) {
    state.panelOpen = Boolean(open);
    document.body.classList.toggle('adp-panel-open', state.panelOpen);
    $('#atlasDossierPanel')?.setAttribute('aria-hidden', state.panelOpen ? 'false' : 'true');
    if (desktop() && !state.panelOpen) document.body.classList.remove('adp-sheet-open');
  }

  function setSheet(open) {
    state.sheetOpen = Boolean(open);
    document.body.classList.toggle('adp-sheet-open', state.sheetOpen);
    if (state.sheetOpen) {
      state.panelOpen = true;
      $('#atlasDossierPanel')?.setAttribute('aria-hidden', 'false');
    } else if (desktop()) {
      state.panelOpen = false;
      document.body.classList.remove('adp-panel-open');
    }
  }

  function onTab(tab) {
    if (tab === 'carte') {
      window.ATLAS_AI_WORKSPACE?.close?.();
      setSheet(false);
      return;
    }
    if (tab === 'chat') {
      setSheet(false);
      window.ATLAS_AI_WORKSPACE?.open?.();
      if (state.film.on) setTimeout(renderFilmReading, 300);
      return;
    }
    if (tab === 'dossier') {
      window.ATLAS_AI_WORKSPACE?.close?.();
      if (desktop()) setPanel(true); else setSheet(true);
    }
  }

  /* ---------- Indicateurs sur le globe ---------- */
  function colorFor(v, min, max) {
    const t = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0.5;
    const stops = [[126, 200, 255], [139, 226, 189], [221, 255, 147], [242, 191, 117], [255, 139, 107]];
    const pos = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(pos)), f = pos - i;
    const c = stops[i].map((x, k) => Math.round(x + (stops[i + 1][k] - x) * f));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  }

  function indicatorById(id) {
    return (state.ecran?.indicateurs || []).find((i) => i.id === id) || null;
  }

  function showIndicator(ind, { focus = true } = {}) {
    if (!ind) return;
    const ex = exp();
    if (!ex) return;
    if (ex.isSimulationMode?.()) ex.exitSimulationMode?.({ silent: true });
    const vals = (ind.valeurs || []).filter((v) => Number.isFinite(Number(v.lat)) && Number.isFinite(Number(v.lon)));
    if (!vals.length) return;
    const nums = vals.map((v) => Number(v.valeur)).filter((n) => Number.isFinite(n));
    const min = Math.min(...nums), max = Math.max(...nums);
    const points = vals.map((v) => ({
      lat: Number(v.lat), lon: Number(v.lon), kind: 'indicateur', label: v.lieu,
      affiche: v.affiche, value: Number(v.valeur),
      color: colorFor(Number(v.valeur), min, max), radius: 7.5,
    }));
    const communes = vals.flatMap((v) => (Array.isArray(v.contours) ? v.contours : []).filter((r) => Array.isArray(r) && r.length >= 4).slice(0, 6).map((r, i) => ({
      nom: String(v.lieu || 'Périmètre').replace(/^QPV\s+/i, ''), centre: { lat: Number(v.lat), lon: Number(v.lon) }, contour: r, retenue: true, ring: i,
    }))).slice(0, 60);
    const traces = vals.filter((v) => Array.isArray(v.trace) && v.trace.length >= 2).slice(0, 10).map((v) => ({
      label: String(v.lieu || 'Tracé'), points: v.trace, color: '#ffb06b',
    }));
    const minV = vals.find((v) => Number(v.valeur) === min), maxV = vals.find((v) => Number(v.valeur) === max);
    const ok = ex.showDossierOverlay?.({
      type: 'dossierOverlay', points, communes, traces,
      label: `${ind.label} — ${ind.agentNom}`,
      source: `Source : ${ind.source}${ind.date ? ` (${ind.date})` : ''} · agent ${ind.agentNom}`,
      legend: communes.length
        ? [{ couleur: colorFor(max, min, max), label: `Périmètre officiel (${ind.unite || 'géométrie'}) — ${communes.length} contour(s) posés sur la carte` }]
        : [
        { couleur: colorFor(min, min, max), label: `min — ${minV?.lieu || ''} : ${minV?.affiche || ''}` },
        { couleur: colorFor(max, min, max), label: `max — ${maxV?.lieu || ''} : ${maxV?.affiche || ''}` },
      ],
      bbox: [Math.min(...vals.map((v) => v.lon)), Math.min(...vals.map((v) => v.lat)), Math.max(...vals.map((v) => v.lon)), Math.max(...vals.map((v) => v.lat))],
    });
    if (ok === false) return;
    if (focus) {
      const lat = vals.reduce((n, v) => n + Number(v.lat), 0) / vals.length;
      const lon = vals.reduce((n, v) => n + Number(v.lon), 0) / vals.length;
      const span = Math.max(Math.max(...vals.map((v) => v.lat)) - Math.min(...vals.map((v) => v.lat)), Math.max(...vals.map((v) => v.lon)) - Math.min(...vals.map((v) => v.lon)));
      const zoom = span > 0.5 ? 12.5 : span > 0.15 ? 13.2 : 13.8;
      ex.focusZone?.({ lat, lon, zoom, label: `Indicateur — ${ind.label}` });
    }
    updatePanelSelection();
  }

  function selectIndicator(id, opts = {}) {
    const ind = indicatorById(id);
    if (!ind) return;
    if (state.film.on) stopFilm({ silent: true });
    state.activeInd = ind.id;
    showIndicator(ind, opts);
    renderIndicatorDetail();
  }

  /* ---------- Rendu du panneau ---------- */
  function poserCarteDossier(carte) {
    const ex = window.ATLAS_EXPERIENCE;
    if (!carte || !ex?.showDossierOverlay) return false;
    const points = [];
    for (const p of carte.parcelles || []) {
      const retenue = p.role === 'retenue';
      points.push({
        lat: p.lat, lon: p.lon, kind: retenue ? 'indicateur' : 'arret', color: retenue ? '#c9ff9a' : '#7ec8ff', radius: retenue ? 8 : 5,
        label: `Parcelle ${p.id}`, affiche: `${p.surface ?? '?'} m² — ${retenue ? 'retenue' : 'écartée'}`,
        role: retenue ? 'Parcelle retenue' : 'Parcelle écartée', source: p.source, date: p.date, valeur: p.valeur,
        detail: [p.verdict ? `Verdict : ${p.verdict}` : null, p.zone ? `Zone : ${p.zone}` : null, p.raison ? p.raison : null].filter(Boolean).join(' · '),
      });
    }
    for (const c of carte.contraintes || []) {
      const zonage = c.type === 'zonage';
      points.push({
        lat: c.lat, lon: c.lon, kind: 'site', color: zonage ? '#d5a6ff' : '#ff6b6b',
        label: `${zonage ? 'Zonage' : (c.libelle || c.type)} — ${c.type}`, role: zonage ? 'Zonage GPU' : 'Contrainte',
        source: c.source, date: c.date, valeur: c.valeur, sourceUrl: c.sourceUrl || null,
        detail: (c.parcelles || []).length ? `Parcelles concernées : ${(c.parcelles || []).slice(0, 8).join(', ')}` : '',
      });
    }
    if (carte.faitNouveau) {
      const f = carte.faitNouveau;
      points.push({
        lat: f.lat, lon: f.lon, kind: 'cible', color: '#ffd166', radius: 7,
        label: `Fait nouveau — ${f.avant} → ${f.apres}`, role: 'Fait nouveau (bascule)', source: f.source, date: f.date,
        valeur: f.valeur, sourceUrl: 'https://www.data.gouv.fr/api/1/datasets/demandes-de-valeurs-foncieres-geolocalisees/',
        detail: f.libelle,
      });
    }
    if (!points.length) return false;
    const ok = ex.showDossierOverlay({
      type: 'dossierOverlay', points, label: carte.label,
      source: `Source : ${carte.source}`,
      legend: [
        { couleur: '#c9ff9a', label: `Parcelle retenue${carte.parcelleRetenue ? ` — ${carte.parcelleRetenue}` : ''}` },
        { couleur: '#7ec8ff', label: `Parcelle(s) écartée(s) — ${(carte.parcelles || []).filter((p) => p.role !== 'retenue').length}` },
        { couleur: '#ff6b6b', label: `Contraintes du dossier — ${(carte.contraintes || []).length} (PPR, sites, monuments, zonage)` },
        ...(carte.faitNouveau ? [{ couleur: '#ffd166', label: `Fait nouveau ${carte.faitNouveau.type === 'dvf' ? 'DVF' : ''} à son emplacement` }] : []),
      ],
      bbox: carte.bbox,
    });
    if (ok && carte.centre) {
      const span = Math.max((carte.bbox?.[2] ?? 0) - (carte.bbox?.[0] ?? 0), (carte.bbox?.[3] ?? 0) - (carte.bbox?.[1] ?? 0));
      // Zoom calculé sur l'emprise réelle : R = baseR × zoom, donc une commune (0,1°) a besoin d'un zoom ≈ plusieurs centaines pour que ses parcelles se voient et se cliquent.
      const baseR = Number(window.__atlasCam?.baseR) || Math.min(window.innerWidth, window.innerHeight) * 0.42;
      const ciblePx = Math.min(window.innerWidth, window.innerHeight) * 0.46;
      const zoomCarte = Math.max(1, Math.min(20000, ciblePx / (Math.max(span * Math.PI / 180, 1e-6) * baseR)));
      ex.focusZone?.({ lat: carte.centre.lat, lon: carte.centre.lon, zoom: zoomCarte, label: carte.label });
    }
    return ok;
  }
  window.ATLAS_POSER_CARTE_DOSSIER = poserCarteDossier;
  if (window.__atlasCarteEnAttente) { const c = window.__atlasCarteEnAttente; delete window.__atlasCarteEnAttente; setTimeout(() => poserCarteDossier(c), 60); }

  function htmlInvestissement(inv) {
    if (!inv?.tours?.length) return '';
    const couvLine = `<p class="adp-small" data-adp-couverture><b>État de couverture</b> : ${esc(inv.couverture?.ligne || 'inventaire de couverture indisponible')}</p>`;
    return couvLine + inv.tours.map((t) => `<article class="adp-card" data-adp-invest-tour="${t.tour}"><strong>Tour ${t.tour} — ${esc(t.titre || '')}</strong>
      <ul class="adp-list">${(t.faits || []).map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${t.decision ? `<p class="adp-small"><b>Décision</b> : ${esc(t.decision.parcelle || 'aucune')}${t.decision.surface ? ` (${esc(String(t.decision.surface))} m²)` : ''} — ${esc(t.decision.motif || '')}</p>` : ''}
      ${t.changement ? `<p class="adp-small" style="color:#b3261e"><b>Bascule</b> : ${esc(t.changement.avant)} → ${esc(t.changement.apres)} — ${esc(t.changement.raison || '')} (source ${esc(t.changement.source || '?')}, ${esc(t.changement.date || '?')})</p>` : ''}
      ${(t.faitsReels || []).length ? `<div class="adp-small"><b>Faits réels (source, date, URL)</b><ul class="adp-list">${t.faitsReels.slice(0, 8).map((f) => `<li>${esc(f.libelle)} — ${esc(f.source || '')} — ${esc(f.date || '?')}${f.url ? ` — <a href="${esc(f.url)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('')}</ul></div>` : ''}
      ${(t.hypotheses || []).length ? `<div class="adp-small"><b>Hypothèses [H]</b><ul class="adp-list">${t.hypotheses.map((h) => `<li>${esc(h.marque || '[H]')} ${esc(h.code || '')} ${esc(h.texte || '')}</li>`).join('')}</ul></div>` : ''}
      ${(t.blocages || []).length ? `<p class="adp-small adp-err"><b>Blocages datés</b> : ${esc(t.blocages.map((b) => `${b.source || 'source'} : ${b.raison} (${b.date || inv.date})`).join(' ; '))}</p>` : ''}
    </article>`).join('') + `<p class="adp-small"><b>Rôle</b> : ${esc(inv.role || '')} — critères : ${esc((inv.criteres || []).join(', '))} · métier : ${esc(inv.metier || '')}.</p>` + ((inv.faitsReels || []).length ? `<div class="adp-card"><strong>Faits réels du dossier (source, date, URL)</strong><ul class="adp-list">${inv.faitsReels.slice(-12).map((f) => `<li>[R] ${esc(f.libelle)} — ${esc(f.source || '')} — ${esc(f.date || '?')}${f.url ? ` — <a href="${esc(f.url)}" target="_blank" rel="noopener">source</a>` : ''}</li>`).join('')}</ul></div>` : '') + ((inv.hypotheses || []).length ? `<div class="adp-card"><strong>Hypothèses [H]</strong><ul class="adp-list">${inv.hypotheses.map((h) => `<li>${esc(h.marque || '[H]')} ${esc(h.code || '')} ${esc(h.texte || '')}</li>`).join('')}</ul></div>` : '') + `<p class="adp-small"><b>Relances enregistrées</b> : ${esc(String((inv.relances || []).length))} · ${esc((inv.relances || []).map((r) => r.texte).join(' | '))}</p>` + `<p class="adp-small"><b>Mémoire du dossier</b> : ${esc(inv.cache || 'non')} · ${esc(String(inv.tours.length))}/3 tour(s) · comptes ${esc(String(inv.sousRequetes ?? '?'))} / ${esc(String(inv.comptes?.plafond ?? 10))}.</p>`;
  }

  async function lancerInvestissement() {
    const cb = state.ecran?.constructibilite;
    const body = $('#adpInvestBody');
    if (!cb || !body) return;
    const c = cb.commune || {};
    const dossier = { bestCode: c.code, dept: c.dept, rows: [{ code: c.code, nom: c.nom, dept: c.dept, centre: { lat: c.lat, lon: c.lon } }] };
    body.innerHTML = '<p class="adp-small">Calcul des trois tours (terrain, chiffrage, fait nouveau)…</p>';
    let data = null;
    try {
      for (const tour of [1, 2, 3]) {
        const res = await fetch('/api/ai/investissement', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dossier, tour, budgetFoncier: 21000 }) });
        const j = await res.json();
        if (!res.ok || j.ok === false) { body.innerHTML = `<p class="adp-small adp-err">${esc(j.texte || j.error || `HTTP ${res.status}`)}</p>`; return; }
        data = j;
      }
      state.ecran.investissement = data;
      body.innerHTML = htmlInvestissement(data);
      if (data?.carte) poserCarteDossier(data.carte);
    } catch (e) { body.innerHTML = `<p class="adp-small adp-err">${esc(String(e.message || e))}</p>`; }
  }

  function startElapsedTimer() {
    clearInterval(state.tickTimer); state.tickTimer = null;
    const tick = () => {
      document.querySelectorAll('[data-adp-ecoule]').forEach((el) => {
        const debut = Number(el.dataset.debut) || Date.now();
        el.textContent = `${((Date.now() - debut) / 1000).toFixed(1)} s`;
      });
    };
    tick();
    if (document.querySelector('[data-adp-ecoule]')) state.tickTimer = setInterval(tick, 150);
  }

  function renderPanel() {
    ensureUI();
    const e = state.ecran;
    if (!e) return;
    const head = $('#adpHead');
    head.innerHTML = `
      <div class="adp-head-top"><span class="adp-kicker">DOSSIER PROJET · TOUR ${esc(e.tours || 1)}</span>
        <button type="button" class="adp-close" data-adp-close aria-label="Masquer le dossier">✕</button></div>
      <strong class="adp-title">${esc(e.nom)}</strong>
      <p class="adp-question">${esc(e.question || '')}</p>
      <div class="adp-meta"><span>${esc(e.scenarioLabel || e.scenario || 'Dossier')}</span><span>${esc((e.lieu || []).join(' · '))}</span><span>consulté le ${esc(e.consult || '')}</span></div>`;
    const body = $('#adpBody');
    const inds = e.indicateurs || [];
    const film = e.film || [];
    const parts = [];

    parts.push(`<section class="adp-sec" id="adpSecInd">
      <h3>Indicateurs produits <span class="adp-count">${inds.length}</span></h3>
      <p class="adp-hint">Cliquez un indicateur : sa visualisation se pose sur le globe avec source, date et agent.</p>
      <div class="adp-ind-list">${inds.map((i) => `<button type="button" class="adp-ind" data-ind-id="${esc(i.id)}"><strong>${esc(i.label)}</strong><small>${esc(i.agentNom)} · ${esc(i.source)}${i.date ? ` · ${esc(i.date)}` : ''}</small></button>`).join('') || '<p class="adp-empty">Aucun indicateur chiffré produit pour cette demande.</p>'}</div>
      <div id="adpIndDetail" class="adp-ind-detail"></div>
    </section>`);

    parts.push(`<section class="adp-sec">
      <h3>Film du débat <span class="adp-count">${film.length} étapes</span></h3>
      <button type="button" class="adp-btn adp-btn-film" data-adp-play-film>▶ Rejouer le film du débat</button>
      <ol class="adp-steps">${film.map((s, i) => `<li><button type="button" data-adp-film-step="${i}"><span>${esc(s.titre)}</span><small>${s.tour === 2 ? 'Tour 2' : s.tour === 1 ? 'Tour 1' : 'Demande'} · ${esc(s.agent)}</small></button></li>`).join('')}</ol>
    </section>`);

    const sim = state.action?.simulation;
    if (sim?.active) parts.push(`<section class="adp-sec"><h3>Vue simulation terrain</h3><p class="adp-note">${esc(sim.label || '')} — site au centre de ${esc(sim.site?.nom || '')}, ${(sim.points || []).filter((p) => p.kind === 'concurrent').length} concurrent(s), ${(sim.flux || []).length} flux.</p><button type="button" class="adp-btn" data-adp-sim>Voir le scénario sur le terrain</button></section>`);

    const sc = e.scenarios || [];
    parts.push(`<section class="adp-sec"><h3>Scénarios simulés <span class="adp-count">${sc.length}</span></h3>
      ${sc.map((s) => `<article class="adp-card"><strong>${esc(s.id)} — ${esc(s.titre)}</strong>
        <p class="adp-small"><b>Déclenché par (mesuré)</b> : ${esc(s.declencheur || '')}</p>
        <p class="adp-small"><b>Hypothèses [H]</b> : ${(s.hypotheses || []).map((h) => `${esc(h.code)} ${esc(h.texte)} (${esc(h.valeur)})`).join(' ; ')}</p>
        <p class="adp-small"><b>Base mesurée [R]</b> : ${(s.base || []).map((b) => `${esc(b.libelle)} = ${esc(typeof b.valeur === 'number' ? b.valeur.toLocaleString('fr-FR') : b.valeur)} ${esc(b.unite || '')} [${esc(b.source || '')}${b.date ? `, ${esc(b.date)}` : ''}]`).join(' ; ')}</p>
        <p class="adp-small"><b>Calculs [C]</b> : ${(s.calculs || []).map((c) => `${esc(c.libelle)} = ${esc(typeof c.valeur === 'number' ? c.valeur.toLocaleString('fr-FR') : c.valeur)} ${esc(c.unite || '')} (${esc(c.formule || '')})`).join(' ; ')}</p>
        <p class="adp-small"><b>Incertitudes</b> : ${esc((s.incertitudes || []).join(' '))}</p></article>`).join('') || '<p class="adp-empty">Aucun scénario chiffrable : chiffres de base manquants, aucune hypothèse inventée.</p>'}
    </section>`);

    // Étape 75 — contexte décisif (6 spécialistes) et simulation en masse (50 000 tirages).
    const cx = e.contexte;
    if (cx) {
      const dims = cx.dimensions || [];
      const specs = cx.specialistes || [];
      parts.push(`<section class="adp-sec" id="adpSecContexte"><h3>Contexte décisif <span class="adp-count">${dims.length} dimensions</span></h3>
        <p class="adp-note">Troisième temps de chaque demande : six spécialistes décident de leurs questions à partir du lieu, du métier et de la date. Chaque fait porte source, date, URL, portée et agent ; ce qui n’est pas trouvé est dit.</p>
        ${cx.couverture ? `<p class="adp-small"><b>Couverture (officiel / presse / manquant)</b> : ${esc(String(cx.couverture.resume?.officiel ?? 0))} officiel(s), ${esc(String(cx.couverture.resume?.presse ?? 0))} presse/web, ${esc(String(cx.couverture.resume?.manquant ?? 0))} manquant(s) sur ${esc(String(cx.couverture.resume?.dimensions ?? 0))} dimensions — ${esc(Object.entries(cx.couverture.parDimension || {}).map(([id, c]) => `${id} ${c.statut} (${c.officiel}/${c.presse}/${c.manquant})`).join(' ; '))}</p>` : ''}
        <details class="adp-details"><summary><b>Questions et raisonnement des spécialistes (${specs.length})</b></summary>
          <ul class="adp-list">${specs.map((s) => `<li><b>${esc(s.nom)}</b> — « ${esc(s.question)} »<br><small>${esc(s.raisonnement)}</small></li>`).join('')}</ul>
        </details>
        ${dims.map((d) => `<article class="adp-card"><strong>${esc(d.nom)} — ${esc(d.statut)}</strong>
          ${(d.faits || []).length ? `<ul class="adp-list">${d.faits.map((f) => `<li><b>${esc(f.libelle)}</b> : ${esc(f.valeur)}<br><small>${esc(f.source)}${f.date ? ` · ${esc(f.date)}` : ''} · portée ${esc(f.portee || '')} · ${esc(f.agent || '')}${f.url ? ` · <a href="${esc(f.url)}" target="_blank" rel="noopener">source</a>` : ''}</small></li>`).join('')}</ul>` : '<p class="adp-small adp-err">Non trouvé.</p>'}
          ${d.manque ? `<p class="adp-small"><b>Manque / source cherchée</b> : ${esc(d.manque)}</p>` : ''}</article>`).join('')}
        ${e.comptesContexte ? `<p class="adp-small"><b>Comptes contexte (invocation 3)</b> : ${esc(String(e.comptesContexte.total))} / ${esc(String(e.comptesContexte.plafond))} sous-requête(s) — ${esc((e.comptesContexte.parSource || []).map((s) => `${s.source} ${s.appels}`).join(' ; ') || 'aucun appel')}</p>` : ''}
      </section>`);
    }
    // Étape 79 — constructibilité parcellaire : agrégat précalculé, détail parcellaire, zonage GPU,
    // contraintes réelles sourcées/datées et changement de classement quand la meilleure parcelle est exclue.
    const cb = e.constructibilite;
    if (cb) {
      const cbi = cb.commune || {};
      const pc = cb.parcelles || {};
      const zb = cb.zones || {};
      const fmtN = (v) => (v == null || !Number.isFinite(Number(v)) ? '?' : Math.round(Number(v)).toLocaleString('fr-FR'));
      let svg = '';
      try {
        const polys = (cb.polygones?.parcelles || []).map((c) => ({ ...c, ring: c.polygone }));
        const pts = [];
        for (const c of polys) for (const pt of c.ring || []) if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) pts.push([Number(pt[0]), Number(pt[1])]);
        for (const ct of cb.contraintes || []) if (ct.lat != null && ct.lon != null) pts.push([Number(ct.lon), Number(ct.lat)]);
        if (pts.length >= 2) {
          const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
          const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
          const W = 320, H = 190, pad = 14;
          const sx = (x) => pad + ((x - minX) / (maxX - minX || 1e-6)) * (W - 2 * pad);
          const sy = (y) => H - pad - ((y - minY) / (maxY - minY || 1e-6)) * (H - 2 * pad);
          const bg = '#f3f1ea', strokeGood = '#1f7a4d', strokeBad = '#b3261e', strokeOther = '#8a877d';
          const bestId = cb.changement?.apres?.id || cb.classement?.[0]?.id;
          const shape = polys.map((c) => {
            const d = (c.ring || []).map((pt, i) => `${i ? 'L' : 'M'}${sx(Number(pt[0])).toFixed(1)},${sy(Number(pt[1])).toFixed(1)}`).join(' ') + ' Z';
            const col = c.exclue ? strokeBad : (c.id === bestId ? strokeGood : strokeOther);
            const fill = c.exclue ? 'rgba(179,38,30,0.20)' : (c.id === bestId ? 'rgba(31,122,77,0.18)' : 'rgba(138,135,125,0.10)');
            return `<path d="${d}" fill="${fill}" stroke="${col}" stroke-width="${c.id === bestId || c.exclue ? 2 : 1}"/>`;
          }).join('');
          const marks = (cb.contraintes || []).filter((ct) => ct.lat != null && ct.lon != null).slice(0, 8).map((ct) => `<circle cx="${sx(Number(ct.lon)).toFixed(1)}" cy="${sy(Number(ct.lat)).toFixed(1)}" r="4" fill="#b3261e"/><text x="${(sx(Number(ct.lon)) + 6).toFixed(1)}" y="${(sy(Number(ct.lat)) - 5).toFixed(1)}" font-size="8" fill="#b3261e">${esc(String(ct.type || 'contrainte'))}</text>`).join('');
          svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Carte des parcelles candidates et contraintes" style="width:100%;max-width:420px;height:auto;border:1px solid #d8d4c8;border-radius:8px;background:${bg}">${shape}${marks}</svg><p class="adp-small">Carte : parcelles candidates (vert = retenue, rouge = exclue) et contraintes réelles (points rouges). Échelle parcellaire, coordonnées WGS84.</p>`;
        }
      } catch (_) { svg = ''; }
      const dimLabels = { commune: 'Commune', parcellaire: 'Parcellaire', zonage: 'Zonage', ppr: 'PPR', monuments: 'Monuments', sites: 'Sites', verdicts: 'Verdicts' };
      const dims = cb.dimensions || {};
      const fmtAge = (ms) => {
        if (ms == null || !Number.isFinite(Number(ms))) return 'âge ?';
        const sec = Math.max(0, Math.round(Number(ms) / 1000));
        if (sec < 60) return `${sec} s`;
        const min = Math.floor(sec / 60);
        if (min < 60) return `${min} min ${sec % 60} s`;
        return `${Math.floor(min / 60)} h ${min % 60} min`;
      };
      const fmtCache = (info) => {
        if (!info) return '';
        const lu = info.luLe ? `${String(info.luLe).replace('T', ' ').slice(0, 19)} UTC` : 'date inconnue';
        const ttl = info.ttlMs ? `${Math.round(Number(info.ttlMs) / 3600000)} h` : '?';
        const origine = info.origine === 'R2' ? 'cache R2' : String(info.origine || 'source').startsWith('calcul') ? 'calcul' : String(info.origine || 'source');
        const bits = [`${origine} lu le ${lu}`, `âge ${fmtAge(info.ageMs)}`, `TTL ${ttl}`];
        if (info.relecture) bits.push('relu après TTL');
        if (info.frais === false) bits.push('périmé');
        return bits.join(' · ');
      };
      const dimSource = (id, d = {}) => {
        if (id === 'commune') return `commune publiée / geo.api${d.date ? ` · ${d.date}` : ''}`;
        if (id === 'parcellaire') return `${pc.source || d.resume?.source || 'Etalab cadastre'}${pc.date || d.resume?.date ? ` · ${pc.date || d.resume?.date}` : ''}`;
        if (id === 'zonage') return `${zb.source || d.source || 'GPU / pack constructibilité'}${zb.date || d.date ? ` · ${zb.date || d.date}` : ''}`;
        if (id === 'ppr') return `${cb.ppr?.source || d.source || 'packs PPR'}${cb.ppr?.date || d.date ? ` · ${cb.ppr?.date || d.date}` : ''}`;
        if (id === 'monuments') return `${d.source || cb.monuments?.source || 'Base Mérimée / inventaire publié'}${d.date || cb.monuments?.date ? ` · ${d.date || cb.monuments?.date}` : ''}`;
        if (id === 'sites') return `${d.source || (cb.sites?.sites ? 'Sites classés et inscrits' : 'Sites classés/inscrits')}${d.date || cb.sites?.date ? ` · ${d.date || cb.sites?.date}` : ''}`;
        if (id === 'verdicts') return `calcul parcellaire sourcé${cb.date ? ` · ${cb.date}` : ''}`;
        return d.source || '';
      };
      const dimRows = ['commune', 'parcellaire', 'zonage', 'ppr', 'monuments', 'sites', 'verdicts'].map((id) => {
        const d = dims[id] || {};
        const etat = d.etat || (cb.enCours ? 'en_cours' : 'ok');
        const badge = etat === 'en_cours' ? '<span class="adp-dim-badge en-cours">en cours</span>'
          : etat === 'erreur' ? '<span class="adp-dim-badge err">erreur</span>'
          : etat === 'bloque' ? '<span class="adp-dim-badge err">bloqué</span>'
          : '<span class="adp-dim-badge ok">✓</span>';
        const elapsed = etat === 'en_cours' ? ` · <span data-adp-ecoule data-debut="${Number(d.debutMs) || Date.now()}">0.0 s</span>` : '';
        const raison = (etat === 'bloque' || etat === 'erreur') ? ` — ${esc(d.raison || cb.erreur || 'blocage daté')}${d.date ? ` (${esc(d.date)})` : ''}` : '';
        const cacheTxt = fmtCache(d.cache || cb.cacheDimensions?.[id]);
        return `<div class="adp-dim-row" data-adp-dim="${esc(id)}" data-etat="${esc(etat)}"><strong>${esc(dimLabels[id] || id)}</strong> ${badge}${elapsed}${raison}<br><small>${esc(dimSource(id, d))}${cacheTxt ? ` · ${esc(cacheTxt)}` : ''}</small></div>`;
      }).join('');
      const progLine = cb.enCours
        ? `Chargement progressif — premier écran utile à ${cb.premierEcranMs != null ? `${esc(String(cb.premierEcranMs))} ms` : '…'} · chaque dimension se pose dès qu’elle est lue`
        : `Dossier complet${cb.premierEcranMs != null ? ` — premier écran utile à ${esc(String(cb.premierEcranMs))} ms` : ''}${cb.totalMs != null ? ` · dossier complet à ${esc(String(cb.totalMs))} ms` : ''}`;
      const couvProg = cb.couverture?.ligne || e.couverture?.ligne || '';
      const parcellesLigne = pc.total != null
        ? `<b>Parcellaire</b> : ${fmtN(pc.total)} parcelle(s) · médiane ${fmtN(pc.medianeM2)} m² · plus grand tènement ${fmtN(pc.maxM2)} m² · ${fmtN(pc.auDessusSeuil)} ≥ seuil ${fmtN(pc.seuil || cb.seuil)} m²${pc.source ? ` — ${esc(pc.source)}` : ''}${pc.date ? ` · date ${esc(pc.date)}` : ''}`
        : `<b>Parcellaire</b> : en cours de lecture <span data-adp-ecoule data-debut="${Date.now()}">0.0 s</span>`;
      parts.unshift(`<section class="adp-sec adp-sec-instant" id="adpSecInstant"><h3>Premier écran utile <span class="adp-count">${esc((cbi.nom || '') + ' · ' + (cbi.dept || ''))}</span></h3>
        <article class="adp-card adp-instant" data-adp-premier-ecran data-en-cours="${cb.enCours ? '1' : '0'}">
          <strong>${esc(cbi.nom || '?')} (${esc(cbi.code || '?')}) — ${cbi.population != null ? `${fmtN(cbi.population)} hab.` : 'population ?'}${cbi.lat != null && cbi.lon != null ? ` · position ${Number(cbi.lat).toFixed(4)}, ${Number(cbi.lon).toFixed(4)}` : ''}</strong>
          <p class="adp-small" data-adp-progression>${progLine}</p>
          ${couvProg ? `<p class="adp-small" data-adp-couverture-progressive><b>État de couverture</b> : ${esc(couvProg)}</p>` : ''}
          <p class="adp-small" data-adp-parcelles-resume>${parcellesLigne}</p>
          <div class="adp-dims">${dimRows}</div>
        </article>
        </section>`);
      parts.push(`<section class="adp-sec" id="adpSecConstructibilite"><h3>Constructibilité parcellaire <span class="adp-count">${esc((cbi.nom || '') + ' · ' + (cbi.dept || ''))}</span></h3>
        <p class="adp-note">Réponse de métier : agrégat parcellaire précalculé hors requête, détail cadastral complet lu à la demande (cache R2 ${esc(cb.cache || (cb.enCours ? 'en cours' : 'non'))}), zonage GPU et contraintes réelles sourcées et datées. Échelle : parcelle cadastrale (Etalab / DGFiP) et zone de règlement (GPU / IGN).</p>
        <article class="adp-card"><strong>Parcellaire — ${fmtN(pc.total)} parcelle(s) · médiane ${fmtN(pc.medianeM2)} m² · plus grand tènement ${fmtN(pc.maxM2)} m²</strong>
          <p class="adp-small">${fmtN(pc.auDessusSeuil)} parcelle(s) ≥ seuil ${fmtN(pc.seuil || cb.seuil)} m² (${fmtN(pc.totalM2)} m² cadastrés). Source : ${esc(pc.source || 'Etalab cadastre')}${pc.date ? ` · date ${esc(pc.date)}` : ''}${pc.url ? ` · <a href="${esc(pc.url)}" target="_blank" rel="noopener">archive communale</a>` : ''}${pc.chemin ? ` · chemin : ${esc(pc.chemin)}` : ''}${pc.error ? ` · <b>erreur : ${esc(pc.error)}</b>` : ''}</p>
          ${zb.publie ? `<p class="adp-small"><b>Zonage PLU/GPU publié</b> : U ${fmtN(zb.repartition?.U?.parcelles)} · AU ${fmtN(zb.repartition?.AU?.parcelles)} · A ${fmtN(zb.repartition?.A?.parcelles)} · N ${fmtN(zb.repartition?.N?.parcelles)} parcelle(s) ; ${fmtN(zb.parcellesAssignees)} rattachée(s). Source : ${esc(zb.source || 'API Carto GPU (IGN) — WFS zone_urba')}${zb.date ? ` · date ${esc(zb.date)}` : ''}${zb.tronque ? ' · lecture tronquée (> 1 000 polygones)' : ''}</p>` : `<p class="adp-small adp-err"><b>Zonage non publié pour cette commune</b> : ${esc(zb.raison || 'aucun polygone GPU retourné')}${zb.date ? ` — constat du ${esc(zb.date)}` : ''}${zb.repli ? ` — repli : ${esc(zb.repli)}` : ''}</p>`}</article>
        ${cb.changement ? `<article class="adp-card" style="border-left:4px solid #b3261e"><strong>Changement de décision — la meilleure parcelle ${esc(cb.changement.avant.id)} (${fmtN(cb.changement.avant.contenance)} m², ${esc(cb.changement.avant.zone || 'zone ?')}) est exclue</strong>
          <p class="adp-small"><b>Raison sourcée et datée</b> : ${esc(cb.changement.raison)}</p>
          <p class="adp-small"><b>Nouveau classement</b> : ${cb.changement.apres ? `${esc(cb.changement.apres.id)} — ${fmtN(cb.changement.apres.contenance)} m² (${esc(cb.changement.apres.zone || 'zone ?')})` : 'aucune parcelle de repli éligible en zone U/AU'}.</p></article>` : ''}
        ${svg}
        <article class="adp-card"><strong>Parcelles candidates au seuil (${(cb.classementAvant || []).length} affichées)</strong>
          <ul class="adp-list">${(cb.classementAvant || []).map((c, i) => `<li><b>${i + 1}. ${esc(c.id)}</b> — ${fmtN(c.contenance)} m² · zone ${esc(c.zone || 'non publiée')}${c.zoneLibelleLong ? ` (${esc(c.zoneLibelleLong)})` : ''}${c.exclue ? ` · <b style="color:#b3261e">EXCLUE : ${esc((c.contraintes || []).map((x) => `${x.type} ${x.libelle}${x.distanceM != null ? ` à ${x.distanceM} m` : ''}`).join(' ; '))}</b>` : ' · éligible'}</li>`).join('') || '<li>Aucune parcelle au-dessus du seuil.</li>'}</ul></article>
        <article class="adp-card"><strong>Contraintes réelles (${(cb.contraintes || []).length} parcellaire(s), ${(cb.contraintesCommune || []).length} communale(s))</strong>
          <ul class="adp-list">${(cb.contraintes || []).slice(0, 10).map((ct) => `<li><b>${esc(ct.type)}</b> : ${esc(ct.libelle)}${ct.distanceM != null ? ` (${fmtN(ct.distanceM)} m, rayon ${ct.rayonM || 500} m)` : ''} — ${esc(ct.source)}${ct.date ? ` · ${esc(ct.date)}` : ''}${ct.chemin ? ` · chemin : ${esc(ct.chemin)}` : ''}${ct.parcelles?.length ? ` · ${ct.parcelles.length} parcelle(s)` : ''}</li>`).join('') || '<li>Aucune contrainte parcellaire trouvée dans les référentiels interrogés.</li>'}</ul>
          ${(cb.contraintesCommune || []).length ? `<p class="adp-small"><b>Géorisques GASPAR (commune, sans géométrie parcellaire)</b> : ${esc((cb.contraintesCommune || []).slice(0, 8).map((r) => r.libelle).join(' · '))} — ${esc(cb.contraintesCommune[0].source)} · ${esc(cb.contraintesCommune[0].date || '')} · chemin : ${esc(cb.contraintesCommune[0].chemin)}</p>` : ''}</article>
        ${(cb.blocages || []).length ? `<details class="adp-details"><summary><b>Limites et blocages datés (${cb.blocages.length})</b></summary><ul class="adp-list">${cb.blocages.map((b) => `<li>${esc(b.source || b.type)} : ${esc(b.raison)}${b.date ? ` — ${esc(b.date)}` : ''}</li>`).join('')}</ul></details>` : ''}
        ${cb.ppr ? `<p class="adp-small"><b>PPR approuvés (WFS Géorisques, couche ${esc(cb.ppr.couche || '?')})</b> : ${esc(cb.ppr.note || cb.ppr.raison || '?')}${cb.ppr.url ? ` · <a href="${esc(cb.ppr.url)}" target="_blank" rel="noopener">service WFS</a>` : ''} · date ${esc(cb.ppr.date || '')}</p>` : ''}
        ${(cb.classement || []).length ? `<p class="adp-small"><b>Verdicts par parcelle</b> : ${esc((cb.classement || []).slice(0, 5).map((c2) => `${c2.id} — ${c2.verdict?.libelle || 'contraintes non publiées'}${c2.verdict?.raison ? ` (${c2.verdict.raison})` : ''}`).join(' ; '))}</p>` : ''}
        <p class="adp-small"><b>Comptes constructibilité (invocation 4)</b> : ${esc(String(cb.sousRequetes ?? cb.comptes?.utilises ?? '?'))} / ${esc(String(cb.comptes?.plafond ?? 10))} sous-requête(s) — détail ${esc(cb.cache || 'non')}.</p>
      </section>`);
      parts.push(`<section class="adp-sec" id="adpSecInvestissement"><h3>Décision d’investissement — 3 tours</h3>
        <p class="adp-note">Tour 1 : terrain et verdicts de contraintes. Tour 2 : chiffrage DVF réel, taxe foncière réelle et hypothèses explicites [H]. Tour 3 : un fait nouveau (vente DVF) fait basculer le choix. Le dossier est gardé en mémoire R2.</p>
        <button type="button" class="adp-btn" data-adp-invest>Dérouler les 3 tours</button>
        <div id="adpInvestBody">${e.investissement ? htmlInvestissement(e.investissement) : ''}</div>
      </section>`);
    }
    const sm = e.scenariosMasse;
    if (sm) {
      const maxBin = Math.max(1, ...(sm.histogramme || []).map((b) => b.count));
      parts.push(`<section class="adp-sec" id="adpSecMasse"><h3>Simulation en masse — ${esc(String(sm.n))} scénarios <span class="adp-count">graine ${esc(String(sm.graine))}</span></h3>
        <p class="adp-note">${esc(String(sm.n))} tirages locaux en ${esc(String(sm.tempsMs))} ms, aucun LLM par scénario, graine fixe rejouable (${esc(sm.graineTexte || '')}).</p>
        <article class="adp-card"><strong>Médiane ${esc(String(sm.mediane))} · P10 ${esc(String(sm.p10))} · P90 ${esc(String(sm.p90))}</strong>
          <p class="adp-small">Pire ${esc(String(sm.min))} · meilleur ${esc(String(sm.max))} · moyenne ${esc(String(sm.moyenne))} · seuil ${esc(String(sm.seuil))} (base sans contexte) · probabilité sous le seuil : ${esc(String(sm.probabiliteSousSeuil))} %.</p>
          <p class="adp-small"><b>Métrique</b> : ${esc(sm.metrique || '')}. ${esc(sm.note || '')}</p>
          <h4>Histogramme (20 classes)</h4>
          <ul class="adp-list">${(sm.histogramme || []).map((b) => `<li>${esc(String(b.min))}–${esc(String(b.max))} : <progress max="${maxBin}" value="${b.count}"></progress> ${esc(String(b.count))}</li>`).join('')}</ul>
          <h4>Sensibilité — ce qui fait le plus basculer le résultat</h4>
          <ul class="adp-list">${(sm.sensibilite || []).map((x) => `<li><b>${esc(x.nom)}</b> : ${esc(String(x.swingPct))} % (${esc(x.plage || '')}) — ${esc(x.source || '')}</li>`).join('') || '<li>aucun paramètre connu : résultat non calculé</li>'}</ul>
          <h4>Paramètres tirés (plages sourcées)</h4>
          <ul class="adp-list">${(sm.parametres || []).map((p) => `<li><b>${esc(p.nom)}</b> : ${p.used ? `plage ${esc(String(p.min))} → ${esc(String(p.max))} ${esc(p.unite || '')} — ${esc(p.source || '')}${p.date ? ` (${esc(p.date)})` : ''}${p.hypothesis ? ` — ${esc(p.hypothesis)}` : ''}` : `inconnu — ${esc(p.unknown || 'non trouvé : paramètre inconnu, sort du tirage')}`}</li>`).join('')}</ul>
          <h4>Avant / après contexte</h4>
          <ul class="adp-list">${(sm.avantApres || []).map((a) => `<li>${esc(a.libelle)} : <b>${esc(String(a.valeur))}</b>${a.variationPct != null ? ` (${esc(String(a.variationPct))} %)` : ''} — ${esc(a.source || '')}</li>`).join('')}</ul>
          <h4>5 scénarios extrêmes sourcés</h4>
          <ul class="adp-list">${(sm.extremes || []).map((x) => `<li>${esc(x.rang)} : <b>${esc(String(x.valeur))}</b> (${esc(x.part || '')})</li>`).join('')}</ul>
        </article>
      </section>`);
    }

    const series = e.passe?.series || [];
    const ouvertures = e.passe?.ouvertures || [];
    parts.push(`<section class="adp-sec"><h3>Passé — séries datées</h3>
      <p class="adp-note">${esc(e.passe?.note || '')}</p>
      ${series.map((s) => `<article class="adp-card"><strong>${esc(s.indicateur)} — ${esc(s.lieu)}</strong><small>${esc(s.source)}${s.date ? ` · ${esc(s.date)}` : ''}</small><ul class="adp-pts">${(s.points || []).map((p) => `<li><span>${esc(p.date)}</span><b>${esc(p.affiche)}</b></li>`).join('')}</ul>${s.note ? `<p class="adp-small">${esc(s.note)}</p>` : ''}</article>`).join('') || '<p class="adp-empty">Aucune série datée disponible dans les sources lues.</p>'}
      ${ouvertures.map((s) => `<article class="adp-card"><strong>${esc(s.indicateur)} — ${esc(s.lieu)}</strong><small>${esc(s.source)}${s.date ? ` · ${esc(s.date)}` : ''}</small><ul class="adp-pts">${(s.points || []).map((p) => `<li><span>${esc(p.date)}</span><b>${esc(p.affiche)}</b></li>`).join('')}</ul></article>`).join('')}
    </section>`);

    const fu = e.futur || {};
    parts.push(`<section class="adp-sec"><h3>Futur — projets, annonces, tendances</h3>
      <h4>Projets et annonces datés <span class="adp-count">${(fu.projets || []).length}</span></h4>
      ${(fu.projets || []).map((p) => `<article class="adp-card"><strong>${esc(p.titre)}</strong><small>${esc(p.date)} · ${esc(p.source || 'source ?')} · agent ${esc(p.agent || '')}</small>${p.requete ? `<p class="adp-small">Requête : « ${esc(p.requete)} »</p>` : ''}${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.url)}</a>` : ''}</article>`).join('') || '<p class="adp-empty">Aucun projet daté trouvé dans les articles lus — rien n’est inventé.</p>'}
      <h4>Tendances calculées <span class="adp-count">${(fu.tendances || []).length}</span></h4>
      ${(fu.tendances || []).map((t) => `<article class="adp-card"><strong>${esc(t.indicateur)} — ${esc(t.lieu)} : ${esc(t.pentePctAn)} %</strong><small>${esc(t.source)}</small><p class="adp-small">Base : ${(t.base || []).map((b) => `${esc(b.date)} ${esc(b.affiche)}`).join(' → ')}</p><p class="adp-small">${esc(t.methode)}</p><p class="adp-small"><b>Hypothèse [H]</b> : ${esc(t.hypothese)}</p></article>`).join('') || '<p class="adp-empty">Aucune tendance calculable : un seul millésime par série (pas de tendance inventée).</p>'}
      ${(fu.hypotheses || []).length ? `<details class="adp-details"><summary>Hypothèses des scénarios [H] (${fu.hypotheses.length})</summary><ul class="adp-list">${fu.hypotheses.map((h) => `<li><b>${esc(h.scenario)} · ${esc(h.code)}</b> — ${esc(h.texte)} (${esc(h.valeur)})</li>`).join('')}</ul></details>` : ''}
    </section>`);

    const act = e.actualites;
    const ra = e.recherchesAgent || [];
    // Recherche locale (ou départementale après descente) : cache du jour et descente affichés tels quels.
    parts.push(`<section class="adp-sec"><h3>Actualité et recherches par métier</h3>
      ${act ? `<article class="adp-card"><strong>Recherche ${act.niveau === 'departement' ? 'départementale' : act.niveau === 'arrondissement' ? 'arrondissement' : act.niveau === 'canton' ? 'cantonale' : 'locale'} « ${esc(act.query)} »${act.niveau && act.niveau !== 'commune' ? ` <small>— descente : ${esc(act.niveau)}</small>` : ''}</strong><small>${esc(act.source || 'source ?')} · lue le ${esc((act.readAt || '').slice(0, 10))}${act.cache?.hit ? ` · cache du jour (${esc(act.cache.stockage || 'cache')}, aucun appel réseau)` : ''}${act.ok ? '' : ' · échec'}${act.url ? ` · <a href="${esc(act.url)}" target="_blank" rel="noopener">requête</a>` : ''}</small>
        ${act.descendu ? `<p class="adp-small adp-note">${esc(act.descendu)}</p>` : ''}
        ${(act.niveaux || []).length ? `<ul class="adp-list">${(act.niveaux || []).map((n) => `<li><b>${esc(n.niveau)}</b>${n.territoire ? ` ${esc(n.territoire)}` : ''}${n.requete ? ` — « ${esc(n.requete)} »` : ''} : ${esc(n.statut || '')}${n.articles != null ? ` (${esc(String(n.articles))} article(s))` : ''}${n.source ? ` · ${esc(n.source)}` : ''}${n.luLe ? ` · ${esc(n.luLe)}` : ''}${n.raison ? ` — ${esc(n.raison)}` : ''}${(n.urls || []).length ? `<br>${(n.urls || []).map((u) => `${esc(u.date || 'date non fournie')} — <a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.url)}</a>`).join(' ; ')}` : ''}</li>`).join('')}</ul>` : ''}
        ${!act.ok ? `<p class="adp-small">Échec : ${esc(act.reason || 'sources indisponibles')} — aucune actualité inventée.</p>` : ''}
        ${(act.articles || []).map((a) => `<div class="adp-art"><span>${esc((a.date || '').slice(0, 10) || 'date non fournie')} · ${esc(a.domaine || '')}</span><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.titre)}</a></div>`).join('') || (act.ok ? '<p class="adp-small">0 article trouvé pour cette requête.</p>' : '')}
        ${(act.echecs || []).length ? `<p class="adp-small adp-err">Sources en échec : ${(act.echecs || []).map((x) => `${esc(x.source)} (${esc(x.code || 'ECHEC')} — ${esc(x.raison)})`).join(' ; ')}</p>` : ''}</article>` : '<p class="adp-empty">Aucune recherche d’actualité lancée.</p>'}
      ${act?.bodacc ? `<article class="adp-card"><strong>BODACC officiel — annonces commerciales datées (${esc(act.bodacc.source || '')})</strong><small>lue le ${esc((act.bodacc.readAt || '').slice(0, 10))}${act.bodacc.ok ? '' : ` · échec [${esc(act.bodacc.code || 'ECHEC')}]`}</small>
        ${act.bodacc.ok ? ((act.bodacc.faits || []).map((f) => `<div class="adp-art"><span>${esc(f.date || 'date ?')} · ${esc(f.type || '')}${f.dateEffet ? ` · effet ${esc(f.dateEffet)}` : ''}</span>${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.commercant || 'annonce')} — ${esc(f.ville || '')}</a>` : esc(f.commercant || '')}</div>`).join('') || '<p class="adp-small">0 annonce depuis 2025.</p>') : `<p class="adp-small adp-err">Échec BODACC : ${esc(act.bodacc.echec || 'source indisponible')} [${esc(act.bodacc.code || 'ECHEC')}]</p>`}</article>` : ''}
      ${ra.map((r) => `<article class="adp-card"><strong>${esc(r.agentNom)} — « ${esc(r.requete)} »</strong><small>${esc(r.source || 'source ?')} · lue le ${esc((r.date || '').slice(0, 10))}${r.cache?.hit ? ` · cache du jour (${esc(r.cache.stockage || 'cache')}, aucun appel réseau)` : ''}${r.ok ? '' : ` · échec [${esc(r.code || 'ECHEC')}]`}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">requête</a>` : ''}</small>
        ${r.ok ? ((r.articles || []).map((a) => `<div class="adp-art"><span>${esc((a.date || '').slice(0, 10) || 'date non fournie')} · ${esc(a.domaine || '')}</span><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.titre)}</a></div>`).join('') || '<p class="adp-small">0 article daté pour cette requête.</p>') : `<p class="adp-small adp-err">Échec : ${esc(r.echec || 'source indisponible')} [${esc(r.code || 'ECHEC')}].</p>`}
        ${(r.tried || []).filter((t) => !t.ok).length ? `<p class="adp-small adp-err">Sources en échec : ${(r.tried || []).filter((t) => !t.ok).map((t) => `${esc(t.source)} [${esc(t.code || 'ECHEC')}]`).join(' ; ')}</p>` : ''}
      </article>`).join('')}
    </section>`);

    const ac = e.acces;
    if (ac?.appels?.length) {
      parts.push(`<section class="adp-sec"><h3>Accès routier — matrice OSRM découpée <span class="adp-count">${ac.appels.length} appel(s)</span></h3>
        <p class="adp-note">${esc(ac.note || '')}</p>
        ${ac.appels.map((a) => `<article class="adp-card"><strong>Appel ${esc(String(a.lot))} — ${esc(String(a.destinations?.length || 0))} destination(s)</strong><small>${a.ok ? `${esc(String(a.ms ?? a.wallMs ?? '?'))} ms · ${esc(String(a.sousRequetes || 0))} sous-requête(s)` : `échec [${esc(a.error || 'ECHEC')}]`}</small><p class="adp-small">${esc((a.destinations || []).join(', '))}</p></article>`).join('')}
        ${(ac.nonMesures || []).length ? `<p class="adp-small adp-err">Non mesurées : ${esc((ac.nonMesures || []).map((n) => `${n.nom} (${n.raison})`).join(' ; '))}</p>` : ''}
      </section>`);
    }

    const cp = e.comptes;
    if (cp) {
      const ps = cp.parSource || [];
      const pa = cp.parAgent || [];
      parts.push(`<section class="adp-sec"><h3>Comptes de sous-requêtes — équipe seule <span class="adp-count">${esc(String(cp.total))} / ${esc(String(cp.plafond))}</span></h3>
        <p class="adp-note">Une lecture qui sert plusieurs agents n’est comptée qu’une fois ; le cache lieu/jour et la mémoire du Worker sont montrés à 0 appel.</p>
        <ul class="adp-list">${ps.map((s) => `<li><b>${esc(s.source)}</b> : ${esc(String(s.appels))} appel(s)${s.caches?.length ? ` · cache : ${esc(s.caches.join(' / '))}` : ''}${s.echecs?.length ? ` · échec : ${esc(s.echecs.join(' / '))}` : ''}${s.agents?.length ? ` · agents : ${esc(s.agents.join(', '))}` : ''}</li>`).join('') || '<li>aucun appel</li>'}</ul>
        <h4>Par agent</h4>
        <ul class="adp-list">${pa.map((a) => `<li><b>${esc(a.nom)}</b> : ${(a.sources || []).length ? (a.sources || []).map((s) => `${esc(s.source)} ${esc(String(s.appels))}${s.cache ? ` (cache ${esc(s.cache)})` : ''}`).join(' ; ') : 'aucune lecture propre (chiffres du dossier moteur)'}</li>`).join('')}</ul>
      </section>`);
    }

    const agents = e.agents || [];
    parts.push(`<section class="adp-sec"><h3>Ce qui a été mesuré, par agent <span class="adp-count">${agents.length}</span></h3>
      ${agents.map((a) => `<details class="adp-details"><summary><b>${esc(a.nom)}</b>${a.activePar ? ` <small>(allumé par : ${esc(a.activePar)})</small>` : ''}</summary>
        ${(a.questions || []).length ? `<p class="adp-small"><b>Questions (${esc(a.questionsSource || '')})</b> : ${a.questions.map((q) => `« ${esc(q)} »`).join(' · ')}</p>` : ''}
        <ul class="adp-list">${(a.mesures || []).map((m) => `<li>${esc(m.libelle)} : <b>${esc(m.valeur)}</b><br><small>${esc(m.source)}${m.date ? ` · ${esc(m.date)}` : ''}</small></li>`).join('') || '<li>aucune mesure</li>'}</ul>
        ${a.tour2 ? `<p class="adp-small"><b>Tour 2</b> : ${esc(a.tour2)}</p>` : ''}
        ${(a.echecs || []).length ? `<p class="adp-small adp-err"><b>Échecs</b> : ${a.echecs.map(esc).join(' ; ')}</p>` : ''}
      </details>`).join('')}
    </section>`);

    if (e.outreMer) {
      parts.push(`<section class="adp-sec"><h3>Outre-mer — trous par source <span class="adp-count">${esc(e.outreMer.nom)}</span></h3>
        <ul class="adp-list">${(e.outreMer.lignes || []).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      </section>`);
    }

    parts.push(`<section class="adp-sec"><h3>Ce qui reste cassé ou limité</h3>
      ${(e.echecs || []).length ? `<ul class="adp-list adp-err">${e.echecs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="adp-note">Aucun échec signalé sur ce tour.</p>'}
      <p class="adp-small">Modèle : ${e.modele?.disponibles ? `${esc([e.modele.provider, e.modele.model].filter(Boolean).join(' · '))} — ${e.modele.ok}/${e.modele.calls} appel(s) réussi(s)` : 'indisponible — questions dérivées des chiffres'}. Les chiffres portent source et date ; les hypothèses sont marquées [H].</p>
      ${(e.modele?.erreurs || []).length ? `<p class="adp-small adp-err">${e.modele.erreurs.map(esc).join(' ; ')}</p>` : ''}
    </section>`);

    body.innerHTML = parts.join('');
    if (body.scrollTop) body.scrollTop = 0;
    startElapsedTimer();
    renderIndicatorDetail();
    updatePanelSelection();
  }

  function renderIndicatorDetail() {
    const box = $('#adpIndDetail');
    if (!box) return;
    const ind = indicatorById(state.activeInd);
    if (!ind) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="adp-ind-detail-head"><strong>${esc(ind.label)}</strong><button type="button" class="adp-mini" data-ind-id="${esc(ind.id)}">Recentrer sur la carte</button></div>
      <p class="adp-small"><b>Agent</b> : ${esc(ind.agentNom)} · <b>Source</b> : ${esc(ind.source)} · <b>Date</b> : ${esc(ind.date || 'non renseignée')}</p>
      <table class="adp-table"><thead><tr><th>Lieu</th><th>Valeur</th></tr></thead><tbody>${(ind.valeurs || []).map((v) => `<tr><td>${esc(v.lieu)}${v.note ? ` <small>(${esc(v.note)})</small>` : ''}</td><td>${esc(v.affiche)}</td></tr>`).join('')}</tbody></table>
      ${ind.note ? `<p class="adp-small adp-note">${esc(ind.note)}</p>` : ''}
      <p class="adp-small"><b>A servi à</b> :</p><ul class="adp-used">${(ind.usedIn || []).map((u) => `<li>${esc(u)}</li>`).join('')}</ul>`;
  }

  function updatePanelSelection() {
    document.querySelectorAll('#adpBody .adp-ind').forEach((b) => {
      const on = b.dataset.indId === state.activeInd;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* ---------- Film du débat ---------- */
  function renderFilmReading() {
    if (!state.film.on) return;
    const step = state.film.steps[state.film.index];
    const host = $('#aiw-messages');
    if (!host || !step) return;
    let el = $('#atlasFilmReading', host);
    if (!el) { el = document.createElement('div'); el.id = 'atlasFilmReading'; el.className = 'atlas-film-reading'; el.setAttribute('role', 'status'); host.append(el); }
    el.innerHTML = `<div class="atlas-film-reading-head"><span>FILM DU DÉBAT</span><b>Étape ${state.film.index + 1}/${state.film.steps.length} · ${esc(step.tour === 2 ? 'Tour 2' : step.tour === 1 ? 'Tour 1' : 'Demande')} · ${esc(step.agent)}</b></div><strong>${esc(step.titre)}</strong><p>${esc(step.texte)}</p>${step.echec ? `<p class="adp-err">Échec montré tel quel : ${esc(step.echec)}</p>` : ''}`;
    host.scrollTop = host.scrollHeight;
  }

  function clearFilmReading() {
    const el = $('#atlasFilmReading');
    if (el) el.remove();
  }

  function updateFilmBar() {
    const bar = $('#atlasFilmBar');
    if (!bar) return;
    bar.setAttribute('aria-hidden', state.film.on ? 'false' : 'true');
    const count = $('#adpFilmCount'), title = $('#adpFilmTitle'), text = $('#adpFilmText'), play = $('#adpFilmPlay');
    if (!state.film.on) { count.textContent = ''; title.textContent = ''; text.textContent = ''; return; }
    const step = state.film.steps[state.film.index];
    if (!step) return;
    count.textContent = `${state.film.index + 1} / ${state.film.steps.length}`;
    title.textContent = `${step.titre} — ${step.agent}`;
    text.textContent = step.texte + (step.echec ? `\nÉchec montré tel quel : ${step.echec}` : '');
    if (play) play.textContent = state.film.index >= state.film.steps.length - 1 && !state.film.playing ? '↻ Relire' : state.film.playing ? '⏸ Pause' : '▶ Lecture';
    document.querySelectorAll('#adpBody [data-adp-film-step]').forEach((b) => b.classList.toggle('active', Number(b.dataset.adpFilmStep) === state.film.index));
  }

  function filmView(step) {
    const ex = exp();
    if (!ex) return;
    const sim = state.action?.simulation;
    if (step.terrain && sim?.active) {
      ex.enterSimulationMode?.(sim, state.action);
      return;
    }
    if (ex.isSimulationMode?.()) ex.exitSimulationMode?.({ silent: true });
    let shown = false;
    if (step.indicateurId) {
      const ind = indicatorById(step.indicateurId);
      if (ind) { state.activeInd = ind.id; showIndicator(ind, { focus: false }); renderIndicatorDetail(); shown = true; }
    }
    if (!shown) ex.clearDossierOverlay?.();
    if (step.focus && Number.isFinite(Number(step.focus.lat)) && Number.isFinite(Number(step.focus.lon))) {
      const baseZoom = Number(step.focus.zoom) || 12.5;
      const mobileZoom = !desktop() ? Math.min(14.5, baseZoom + 0.85) : baseZoom;
      ex.focusZone?.({ lat: step.focus.lat, lon: step.focus.lon, zoom: mobileZoom, label: `Film — ${step.titre}`.slice(0, 120) });
    }
  }

  function goFilm(index, { manual = false } = {}) {
    if (!state.film.on) return;
    const steps = state.film.steps;
    if (!steps.length) return;
    state.film.index = Math.max(0, Math.min(steps.length - 1, index));
    if (manual) scheduleFilm();
    updateFilmBar();
    renderFilmReading();
    filmView(steps[state.film.index]);
    if (state.film.index >= steps.length - 1 && !state.film.playing) { clearTimeout(state.film.timer); updateFilmBar(); }
  }

  function scheduleFilm() {
    clearTimeout(state.film.timer);
    if (!state.film.on || !state.film.playing) return;
    if (state.film.index >= state.film.steps.length - 1) { state.film.playing = false; updateFilmBar(); return; }
    state.film.timer = setTimeout(() => {
      if (!state.film.on || !state.film.playing) return;
      goFilm(state.film.index + 1);
    }, 6500);
  }

  function startFilm() {
    const steps = state.ecran?.film || [];
    if (!steps.length) { window.toast?.('Aucune étape de débat à rejouer.'); return; }
    if (state.film.on) stopFilm({ silent: true });
    state.film = { on: true, index: 0, playing: true, timer: null, steps };
    document.body.classList.add('adp-film-on');
    if (desktop()) { window.ATLAS_AI_WORKSPACE?.open?.(); } else { window.ATLAS_AI_WORKSPACE?.close?.(); setSheet(false); }
    updateFilmBar();
    setTimeout(() => { renderFilmReading(); }, 320);
    filmView(steps[0]);
    scheduleFilm();
  }

  function playFilm() {
    if (state.film.on) return;
    startFilm();
  }

  function toggleFilmPlay() {
    if (!state.film.on || !state.film.steps.length) return;
    if (!state.film.playing && state.film.index >= state.film.steps.length - 1) {
      state.film.index = 0; state.film.playing = true;
      goFilm(0);
      scheduleFilm();
      return;
    }
    state.film.playing = !state.film.playing;
    if (state.film.playing) scheduleFilm(); else clearTimeout(state.film.timer);
    updateFilmBar();
  }

  function stopFilm({ silent = false, keepFilmBar = false } = {}) {
    if (!state.film.on) return;
    clearTimeout(state.film.timer);
    const wasTerrain = Boolean(state.film.steps[state.film.index]?.terrain);
    state.film = { on: false, index: 0, playing: false, timer: null, steps: state.film.steps || [] };
    document.body.classList.remove('adp-film-on');
    clearFilmReading();
    updateFilmBar();
    const ex = exp();
    if (ex?.isSimulationMode?.()) ex.exitSimulationMode?.({ silent: false });
    else if (wasTerrain) ex?.exitSimulationMode?.({ silent: false });
    if (state.ecran) {
      const ind = indicatorById(state.activeInd) || state.ecran.indicateurs?.[0] || null;
      if (ind) { state.activeInd = ind.id; showIndicator(ind, { focus: false }); }
      const a = state.action || {};
      let lat = Number(a.lat), lon = Number(a.lon);
      if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && Array.isArray(a.bbox) && a.bbox.length === 4) {
        lon = (Number(a.bbox[0]) + Number(a.bbox[2])) / 2; lat = (Number(a.bbox[1]) + Number(a.bbox[3])) / 2;
      }
      const zoom = a.bbox ? 9 : (Number(a.zoom) > 0 ? Number(a.zoom) : 9);
      if (Number.isFinite(lat) && Number.isFinite(lon)) ex?.focusZone?.({ lat, lon, zoom, label: state.ecran.nom });
      renderIndicatorDetail();
    }
    if (!silent && keepFilmBar) updateFilmBar();
  }

  /* ---------- API appelée par ai-workspace ---------- */
  function load(ecran, action) {
    ensureUI();
    if (!ecran) return;
    const wasSame = Boolean(state.ecran && ecran.code && state.ecran.code === ecran.code);
    state.ecran = ecran;
    state.action = action || null;
    document.body.classList.add('adp-has-dossier');
    if (state.film.on) stopFilm({ silent: true });
    renderPanel();
    if (desktop()) setPanel(true);
    const first = (ecran.indicateurs || [])[0] || null;
    if (!wasSame || !state.activeInd) {
      state.activeInd = first?.id || null;
      if (first) showIndicator(first, { focus: false });
    }
    updatePanelSelection();
  }

  function clear() {
    if (state.film.on) stopFilm({ silent: true });
    state.ecran = null; state.action = null; state.activeInd = null;
    document.body.classList.remove('adp-has-dossier', 'adp-panel-open', 'adp-sheet-open');
    $('#atlasDossierPanel')?.setAttribute('aria-hidden', 'true');
    const body = $('#adpBody'); if (body) body.innerHTML = '';
    const head = $('#adpHead'); if (head) head.innerHTML = '';
  }

  ensureUI();
  window.ATLAS_DOSSIER = {
    load, clear, playFilm, stopFilm, selectIndicator, open: () => setPanel(true), close: () => setPanel(false),
    getState: () => ({ loaded: Boolean(state.ecran), activeInd: state.activeInd, film: { on: state.film.on, index: state.film.index, total: state.film.steps.length, playing: state.film.playing }, tours: state.ecran?.tours || 0, indicateurs: state.ecran?.indicateurs?.length || 0 }),
  };
})();
