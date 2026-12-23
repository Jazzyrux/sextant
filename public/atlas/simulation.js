/* ATLAS — simulations paramétrables (pièce 2).
 *
 * Panneau `#panel-simulation`, rendu des 7 modes sur le globe, export CSV et
 * livrable texte. Le calcul et les chiffres viennent exclusivement de la route
 * `/api/atlas/simulation` (moteur partagé côté Worker) : ce module ne calcule
 * aucun score ni aucune donnée, il affiche, dessine et exporte le résultat réel.
 */
(function () {
  'use strict';

  const PANEL_KEY = 'simulation';
  const ROUTE = '/api/atlas/simulation';
  const RENDER_MODES = ['carte_choroplethe', 'isochrones', 'cercles', 'heatmap', 'reseau', 'tableau_classe', 'tournee'];
  const MODE_LABELS = {
    carte_choroplethe: 'Carte choroplèthe',
    isochrones: 'Isochrones',
    cercles: 'Cercles proportionnels',
    heatmap: 'Heatmap',
    reseau: 'Réseau',
    tableau_classe: 'Tableau classé',
    tournee: 'Tournée ordonnée',
  };
  const RAD = Math.PI / 180;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

  const state = {
    open: false,
    loading: false,
    error: null,
    result: null,
    caseItem: null,
    lastUrl: null,
    requestId: 0,
    globeActive: false,
    orchestre: false,
  };

  function fmt(value, digits = 1) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    const factor = 10 ** digits;
    return String(Math.round(number * factor) / factor).replace('.', ',');
  }

  function fmtInt(value) {
    const number = Number(value);
    return Number.isFinite(number) ? nf.format(number) : '—';
  }

  function bboxOf(result) {
    if (Array.isArray(result?.bbox) && result.bbox.length === 4) return result.bbox.map(Number);
    const cells = result?.rendu?.cellules || [];
    if (cells.length) {
      let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
      for (const cell of cells) {
        if (!Array.isArray(cell.bbox)) continue;
        w = Math.min(w, Number(cell.bbox[0]));
        s = Math.min(s, Number(cell.bbox[1]));
        e = Math.max(e, Number(cell.bbox[2]));
        n = Math.max(n, Number(cell.bbox[3]));
      }
      if ([w, s, e, n].every(Number.isFinite)) return [w, s, e, n];
    }
    return null;
  }

  function queryFromParams(params = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      if (typeof value === 'object') query.set(key, JSON.stringify(value));
      else query.set(key, String(value));
    }
    return query.toString();
  }

  function apiUrl(params = {}) {
    const qs = queryFromParams(params);
    return ROUTE + (qs ? `?${qs}` : '');
  }

  function blocagesHtml(result) {
    const list = Array.isArray(result?.blocages) ? result.blocages : [];
    if (!list.length) return '';
    return `<section class="sim-blockages" aria-label="Blocages chiffrés">
      <h3>${result.ok === false ? 'Simulation bloquée' : 'Avertissements chiffrés'}</h3>
      <ol>${list.map((entry) => {
        const chiffres = Object.entries(entry.chiffres || {})
          .map(([key, value]) => `<span class="sim-num"><b>${esc(key)}</b> ${esc(value ?? '—')}</span>`).join('');
        return `<li data-blockage-code="${esc(entry.code || '')}">
          <strong>${esc(entry.code || 'blocage')}</strong> · <span class="sim-src">${esc(entry.source || '—')}</span>
          <p>${esc(entry.raison || '—')}</p>
          <div class="sim-nums">${chiffres}</div>
        </li>`;
      }).join('')}</ol>
    </section>`;
  }

  function legendHtml(result) {
    const rendu = result?.rendu;
    if (!rendu) return '';
    const legend = rendu.legende;
    const classes = Array.isArray(legend?.classes) ? legend.classes : [];
    const classHtml = classes.length
      ? `<ul class="sim-legend-classes">${classes.map((entry) => `<li><i style="background:${esc(entry.couleur)}"></i><span>${esc(entry.libelle)}</span><b>${fmtInt(entry.nombre)}</b></li>`).join('')}</ul>`
      : '';
    const extra = [];
    if (rendu.mode === 'isochrones' && rendu.isochrones?.anneaux) {
      extra.push(`<ul class="sim-legend-rings">${rendu.isochrones.anneaux.map((ring) => `<li><i class="sim-ring"></i><span>${fmt(ring.minutes, 0)} min · rayon réel ${fmt(ring.rayon_km, 2)} km</span><b>${fmtInt(ring.nombre)} maille(s)</b></li>`).join('')}</ul>`);
    }
    if (rendu.mode === 'reseau' && rendu.reseau) {
      extra.push(`<p class="sim-legend-note">${fmtInt(rendu.reseau.noeuds?.length)} nœuds · ${fmtInt(rendu.reseau.arcs?.length)} arcs · ${fmtInt(rendu.reseau.composantes?.length)} composante(s) · densité ${fmt(rendu.reseau.densite, 3)}</p>`);
    }
    if (rendu.mode === 'tournee' && rendu.tournee) {
      extra.push(`<p class="sim-legend-note">Tournée : ${fmtInt(rendu.tournee.arrets?.length)} arrêts · ${fmt(rendu.tournee.distance_km, 2)} km · ${fmt(rendu.tournee.duree_min, 1)} min (matrice réelle).</p>`);
    }
    return `<section class="sim-legend" aria-label="Légende">
      <h3>Légende · ${esc(MODE_LABELS[rendu.mode] || rendu.mode)}</h3>
      ${legend ? `<p class="sim-legend-title">${esc(legend.titre || '')}${legend.min != null ? ` · min ${esc(fmt(legend.min, 2))} · max ${esc(fmt(legend.max, 2))} ${esc(legend.unite || '')}` : ''}</p>` : ''}
      ${classHtml}
      ${extra.join('')}
    </section>`;
  }

  function tableHtml(result) {
    const tableau = result?.tableau || result?.rendu?.tableau;
    const colonnes = Array.isArray(tableau?.colonnes) ? tableau.colonnes : [];
    const lignes = Array.isArray(tableau?.lignes) ? tableau.lignes : [];
    if (!colonnes.length) return '';
    const metricKeys = [...new Set(lignes.flatMap((row) => Object.keys(row.metriques || {})))];
    const notesTexte = (row) => Object.entries(row.notes_criteres || {})
      .filter(([, value]) => value != null && Number.isFinite(Number(value)))
      .map(([key, value]) => `${key} ${fmt(value, 1)}`).join(' · ');
    const badge = (conforme) => conforme === true
      ? '<span class="sim-badge sim-badge-ok">conforme</span>'
      : conforme === false
        ? '<span class="sim-badge sim-badge-no">non conforme</span>'
        : '<span class="sim-badge sim-badge-nm">non mesuré</span>';
    return `<section class="sim-table-wrap" aria-label="Tableau classé">
      <h3>Tableau classé <small>${fmtInt(lignes.length)} maille(s)</small></h3>
      <div class="sim-table-scroll">
        <table class="sim-table">
          <thead><tr><th>Rang</th><th>Maille</th><th>Score</th>${metricKeys.map((key) => `<th>${esc(key)}</th>`).join('')}<th>Notes critères (0–100)</th><th>Seuils</th></tr></thead>
          <tbody>${lignes.slice(0, 40).map((row) => `<tr data-rang="${esc(row.rang)}">
            <td>${esc(row.rang)}</td>
            <td>${esc(row.libelle || row.id)}</td>
            <td>${esc(fmt(row.score, 1))}</td>
            ${metricKeys.map((key) => `<td>${esc(fmt(row.metriques?.[key], 2))}</td>`).join('')}
            <td>${esc(notesTexte(row) || '—')}</td>
            <td>${badge(row.conforme)}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </section>`;
  }

  function previewSvg(result) {
    const rendu = result?.rendu;
    const bbox = bboxOf(result);
    if (!rendu || !bbox) return '';
    const [w, s, e, n] = bbox;
    const width = Math.max(1e-6, e - w);
    const height = Math.max(1e-6, n - s);
    const X = (lon) => ((Number(lon) - w) / width) * 300;
    const Y = (lat) => 180 - ((Number(lat) - s) / height) * 180;
    const cellRect = (cell) => {
      if (!Array.isArray(cell.bbox)) return '';
      const x = X(cell.bbox[0]);
      const y = Y(cell.bbox[3]);
      const cw = Math.max(1, X(cell.bbox[2]) - x);
      const ch = Math.max(1, Y(cell.bbox[1]) - y);
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" fill="${esc(cell.couleur)}" fill-opacity="${rendu.mode === 'heatmap' ? Math.max(0.15, Number(cell.intensite) || 0.2) : 0.55}"/>`;
    };
    const parts = [];
    if (rendu.mode === 'carte_choroplethe' || rendu.mode === 'heatmap') {
      for (const cell of rendu.cellules || []) parts.push(cellRect(cell));
    }
    if (rendu.mode === 'cercles') {
      for (const circle of rendu.cercles || []) {
        parts.push(`<circle cx="${X(circle.lon).toFixed(1)}" cy="${Y(circle.lat).toFixed(1)}" r="${(3 + 12 * (Number(circle.rayon_relatif) || 0)).toFixed(1)}" fill="${esc(circle.couleur)}" fill-opacity="0.55" stroke="${esc(circle.couleur)}"/>`);
      }
    }
    if (rendu.mode === 'isochrones' && rendu.isochrones?.centre) {
      const kmWidth = Math.max(1, width * 111 * Math.cos(((s + n) / 2) * RAD));
      const cx = X(rendu.isochrones.centre.lon);
      const cy = Y(rendu.isochrones.centre.lat);
      for (const ring of rendu.isochrones.anneaux || []) {
        const r = Math.max(0, (Number(ring.rayon_km) || 0) / kmWidth * 300);
        if (r > 0) parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="#93c5fd" stroke-dasharray="4 3"/>`);
      }
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3" fill="#e0f2fe"/>`);
      for (const point of rendu.isochrones.points || []) {
        parts.push(`<circle cx="${X(point.lon).toFixed(1)}" cy="${Y(point.lat).toFixed(1)}" r="2.4" fill="${point.anneau != null ? '#86efac' : '#f2b268'}"/>`);
      }
    }
    if (rendu.mode === 'reseau' && rendu.reseau) {
      const byId = new Map((rendu.reseau.noeuds || []).map((node) => [node.id, node]));
      for (const arc of rendu.reseau.arcs || []) {
        const a = byId.get(arc.de);
        const b = byId.get(arc.vers);
        if (!a || !b) continue;
        parts.push(`<line x1="${X(a.lon).toFixed(1)}" y1="${Y(a.lat).toFixed(1)}" x2="${X(b.lon).toFixed(1)}" y2="${Y(b.lat).toFixed(1)}" stroke="#7dd3fc" stroke-width="1"/>`);
      }
      for (const node of rendu.reseau.noeuds || []) {
        parts.push(`<circle cx="${X(node.lon).toFixed(1)}" cy="${Y(node.lat).toFixed(1)}" r="${(2 + (Number(node.centralite) || 0) * 4).toFixed(1)}" fill="#5eead4"/>`);
      }
    }
    if (rendu.mode === 'tournee' && rendu.tournee) {
      const stops = rendu.tournee.arrets || [];
      const points = stops.map((stop) => `${X(stop.lon).toFixed(1)},${Y(stop.lat).toFixed(1)}`).join(' ');
      if (stops.length > 1) parts.push(`<polyline points="${points}" fill="none" stroke="#fbbf24" stroke-width="1.5"/>`);
      for (const stop of stops) {
        parts.push(`<circle cx="${X(stop.lon).toFixed(1)}" cy="${Y(stop.lat).toFixed(1)}" r="4" fill="#fbbf24"/><text x="${(X(stop.lon) + 6).toFixed(1)}" y="${(Y(stop.lat) - 4).toFixed(1)}" font-size="8" fill="#e2e8f0">${esc(stop.ordre)}</text>`);
      }
    }
    if (rendu.mode === 'tableau_classe') {
      for (const cell of rendu.cellules || []) {
        parts.push(`<circle cx="${X(cell.lon).toFixed(1)}" cy="${Y(cell.lat).toFixed(1)}" r="3.5" fill="${esc(cell.couleur)}"/><text x="${(X(cell.lon) + 5).toFixed(1)}" y="${(Y(cell.lat) - 3).toFixed(1)}" font-size="7" fill="#e2e8f0">${esc(cell.rang)}</text>`);
      }
    }
    return `<div class="sim-preview"><svg viewBox="0 0 300 180" role="img" aria-label="Aperçu ${esc(MODE_LABELS[rendu.mode] || rendu.mode)}">${parts.join('')}</svg></div>`;
  }

  function dateFr(value) {
    if (!value) return 'date non fournie';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function detailScoreHtml(result) {
    const score = result?.score;
    if (!score) return '';
    const criteres = Array.isArray(score.criteres) ? score.criteres : [];
    const critHtml = criteres.length ? `<section class="sim-criteres"><h3>Détail du score · critère par critère</h3>
      <ul>${criteres.map((crit) => {
        const mesure = crit.mesure === true;
        const sources = Array.isArray(crit.sources) ? crit.sources : [];
        const sourceTxt = sources.length
          ? sources.map((src) => `${src.source || src.couche || 'source'}${src.endpoint ? ` (${src.endpoint})` : ''}${src.consulteLe ? ` · consulté le ${dateFr(src.consulteLe)}` : ''}`).join(' ; ')
          : (crit.non_mesure?.source_manquante || 'source non fournie');
        return `<li data-critere="${esc(crit.metrique)}" data-mesure="${mesure}">
          <b>${esc(crit.libelle || crit.metrique)}</b> · poids ${esc(fmt(crit.poids, 1))} · sens ${esc(crit.sens === 'min' ? 'plus bas est meilleur' : 'plus haut est meilleur')}
          ${mesure
            ? `· mesure réelle : ${esc(fmt(crit.min, 2))} à ${esc(fmt(crit.max, 2))} ${esc(crit.unite || '')} sur ${fmtInt(crit.valeurs)} maille(s) · part dans le score ${esc(fmt((Number(crit.contribution) || 0) * 100, 1))} % · <span>${esc(sourceTxt)}</span>`
            : `· <span class="sim-nm">NON MESURÉ</span> — source manquante : ${esc(crit.non_mesure?.source_manquante || 'aucune source branchée')} · ne pèse pas dans le score`}
        </li>`;
      }).join('')}</ul>
      ${score.recalcul?.formule ? `<p class="sim-legend-note">Recalcul : ${esc(score.recalcul.formule)}</p>` : ''}
    </section>` : '';
    const conf = score.conformite;
    const confHtml = conf ? `<section class="sim-conformite"><h3>Conformité aux contraintes chiffrées du cas</h3>
      <p>${esc(conf.libelle || '')}</p>
      ${Array.isArray(conf.non_applicables) && conf.non_applicables.length ? `<ul>${conf.non_applicables.map((entry) => `<li><b>${esc(entry.cle)}</b> (seuil ${esc(fmt(entry.seuil, 2))}) : <span class="sim-nm">non mesuré</span> — source manquante : ${esc(entry.source_manquante || 'aucune source branchée')}</li>`).join('')}</ul>` : ''}
    </section>` : '';
    return `${critHtml}${confHtml}`;
  }

  function resultHtml(result) {
    if (!result) return '';
    const score = result.score;
    const renduMode = result.rendu?.mode || '—';
    const cas = result.cas;
    const conformiteTxt = score && score.conformes == null
      ? `${fmtInt(score.mailles)} maille(s) · conformité non mesurée (aucun seuil mesurable)`
      : (score ? `${fmtInt(score.mailles)} maille(s) · ${fmtInt(score.conformes)} conforme(s) aux seuils` : '');
    const scoreHtml = score ? `<div class="sim-score">
      <div class="sim-score-main"><strong>${esc(fmt(score.global, 1))}</strong><span>/ 100</span></div>
      <div class="sim-score-meta">
        <span>Score moyen multi-critères</span>
        <span>${conformiteTxt}</span>
        <small>max ${esc(fmt(score.max, 1))} · min ${esc(fmt(score.min, 1))} · mesuré le ${esc(dateFr(score.mesureLe || result.mesureLe))}</small>
        <small>${esc(score.methode || '')}</small>
      </div>
    </div>` : '';
    const totaux = result.totaux || {};
    const statsHtml = `<div class="sim-stats">
      <span class="sim-chip">Type <b>${esc(result.type || '—')}</b></span>
      <span class="sim-chip">Rendu <b>${esc(MODE_LABELS[renduMode] || renduMode)}</b></span>
      <span class="sim-chip">Objets lus <b>${esc(fmtInt(totaux.objetsLus))}</b></span>
      <span class="sim-chip">Mailles <b>${esc(fmtInt(totaux.maillesOccupees))}</b></span>
    </div>`;
    const sources = Array.isArray(result.sources) ? result.sources : [];
    const sourcesHtml = sources.length ? `<section class="sim-sources"><h3>Sources réelles</h3><ul>${sources.map((s) => `<li><b>${esc(s.couche)}</b> · ${esc(fmtInt(s.objetsLus))} lus · ${esc(s.source || '—')}${s.endpoint ? ` (${esc(s.endpoint)})` : ''}${s.consulteLe ? ` · consulté le ${esc(dateFr(s.consulteLe))}` : ''}${s.fallback ? ' · repli local' : ''}${s.note ? ` — ${esc(s.note)}` : ''}</li>`).join('')}</ul></section>` : '';
    const origine = result.origine;
    const origineHtml = origine
      ? `<p class="sim-origin"><b>Origine :</b> ${esc([origine.forme, origine.pays, origine.region, origine.source || origine.fournisseur].filter(Boolean).join(' · '))}${Number.isFinite(Number(origine.lat)) && Number.isFinite(Number(origine.lon)) ? ` (${esc(Number(origine.lat).toFixed(3))}, ${esc(Number(origine.lon).toFixed(3))})` : ''}${origine.note ? ` — ${esc(origine.note)}` : ''}</p>`
      : '';
    const isBlocked = result.ok === false || result.statut === 'bloque';
    const statutBadge = isBlocked ? 'Bloqué' : (score && score.conformite && score.conformite.mesuree === false ? 'Résultat réel · conformité non mesurée' : 'Résultat réel');
    return `<div class="sim-root" data-state="${state.loading ? 'loading' : state.error ? 'error' : isBlocked ? 'bloque' : 'resultat'}" data-mode="${esc(renduMode)}">
      <header class="sim-head">
        <div>
          <small class="sim-kicker">${esc(cas?.id || 'Paramètres libres')} · ${esc(result.parametres?.zone || cas?.territoire || 'zone')}</small>
          <h2>${esc(result.libelle || result.type || 'Simulation ATLAS')}</h2>
        </div>
        <span class="sim-status ${isBlocked ? 'sim-status-no' : 'sim-status-ok'}">${statutBadge}</span>
      </header>
      ${cas?.decision ? `<p class="sim-decision">${esc(cas.decision)}</p>` : ''}
      ${scoreHtml}
      ${statsHtml}
      ${detailScoreHtml(result)}
      ${origineHtml}
      ${blocagesHtml(result)}
      ${!isBlocked ? `${previewSvg(result)}${legendHtml(result)}${tableHtml(result)}` : ''}
      ${sourcesHtml}
      <div class="sim-actions">
        ${!isBlocked ? '<button type="button" data-sim-action="globe">Envoyer sur le globe</button>' : ''}
        <button type="button" data-sim-action="csv">Exporter CSV</button>
        <button type="button" data-sim-action="geojson">Exporter GeoJSON</button>
        <button type="button" data-sim-action="pdf">Exporter PDF</button>
        <button type="button" data-sim-action="texte">Exporter le livrable (texte)</button>
        <button type="button" data-sim-action="close">Fermer</button>
      </div>
      <p class="sim-foot">${result.ok === false ? 'Aucun chiffre inventé : la simulation s’arrête sur un blocage chiffré et nommé.' : 'Chiffres réels issus des routes ATLAS ; aucun résultat inventé.'}</p>
    </div>`;
  }

  function errorHtml() {
    if (!state.error) return '';
    const message = String(state.error || 'Erreur inconnue');
    // Un blocage HTTP 503 porte aussi un résultat complet : on l'affiche.
    if (state.result) return '';
    return `<div class="sim-root" data-state="error"><div class="sim-error" role="alert"><strong>Simulation indisponible</strong><p>${esc(message)}</p><button type="button" data-sim-action="retry">Réessayer</button></div></div>`;
  }

  function panelHtml() {
    const head = `<div class="sim-root" data-state="loading"><div class="sim-loading" role="status">Exécution de la simulation sur les données réelles ATLAS…</div></div>`;
    if (state.loading && !state.result) return head;
    return (state.result ? resultHtml(state.result) : '') + errorHtml();
  }

  function render() {
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    if (!state.open || !doc) return null;
    const make = typeof window.panel === 'function' ? window.panel : (typeof panel === 'function' ? panel : null);
    if (typeof make !== 'function') return null;
    const el = make(PANEL_KEY, 'Simulation ATLAS', panelHtml());
    bind();
    return el;
  }

  function bind() {
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    const panelEl = doc?.getElementById?.(`panel-${PANEL_KEY}`);
    const root = panelEl?.querySelector?.('.sim-root') || panelEl;
    if (!root?.querySelectorAll) return;
    root.querySelectorAll('[data-sim-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const action = button.dataset.simAction;
        if (action === 'globe') showOnGlobe();
        else if (action === 'csv') exportResult('csv');
        else if (action === 'geojson') exportResult('geojson');
        else if (action === 'pdf') exportResult('pdf');
        else if (action === 'texte') exportResult('texte');
        else if (action === 'close') close();
        else if (action === 'retry' && state.lastUrl) runUrl(state.lastUrl);
      });
    });
  }

  async function runUrl(url, { caseItem = null } = {}) {
    const requestId = ++state.requestId;
    state.open = true;
    state.loading = true;
    state.error = null;
    state.lastUrl = url;
    if (caseItem) state.caseItem = caseItem;
    state.orchestre = false;
    state.result = null;
    render();
    try {
      const baseFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : fetch;
      const fetcher = (u, o) => (window.ATLAS_RESILIENCE?.fetchResilient || baseFetch)(u, o, { tries: 2, delayMs: 300 });
      const orchestrateur = typeof window !== 'undefined' ? window.ATLAS_SIMULATION_ORCHESTRE : null;
      if (orchestrateur && typeof orchestrateur.doitOrchestrer === 'function' && orchestrateur.doitOrchestrer(url)) {
        const effectue = await orchestrateur.orchestrer(url, {
          fetcher,
          estAnnule: () => requestId !== state.requestId,
        });
        if (requestId !== state.requestId) return null;
        if (effectue && effectue.fallbackDirect !== true) {
          state.loading = false;
          const body = effectue.result;
          if (!body || typeof body !== 'object') {
            state.error = 'Réponse d’orchestration illisible';
            render();
            return null;
          }
          state.orchestre = Boolean(effectue.orchestre);
          state.result = body;
          state.error = body.ok !== false ? null : (body.error || body.blocages?.[0]?.raison || 'Simulation bloquée');
          if (body.ok === false) state.globeActive = false;
          render();
          showOnGlobe();
          return state.result;
        }
      }
      const response = await fetcher(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
      let body = null;
      try { body = await response.json(); } catch { body = null; }
      if (requestId !== state.requestId) return null;
      state.loading = false;
      if (!body || typeof body !== 'object') {
        state.error = [502, 503, 504].includes(Number(response.status))
          ? (window.ATLAS_RESILIENCE?.MESSAGE_TRANSITOIRE || 'Source temporairement indisponible, reprise possible.')
          : `HTTP ${response.status} : réponse illisible`;
        render();
        return null;
      }
      state.result = body;
      state.error = response.ok && body.ok !== false ? null : (body.error || body.blocages?.[0]?.raison || 'Simulation bloquée');
      if (body.ok === false) state.globeActive = false;
      render();
      showOnGlobe();
      return state.result;
    } catch (error) {
      if (requestId !== state.requestId) return null;
      state.loading = false;
      state.error = String(error?.message || error || 'Erreur réseau');
      render();
      return null;
    }
  }

  function runCase(caseId, caseItem = null) {
    const id = String(caseId || '').trim();
    if (!id) return Promise.resolve(null);
    return runUrl(apiUrl({ cas: id }), { caseItem });
  }

  function run(params = {}) {
    return runUrl(apiUrl(params));
  }

  function open() {
    state.open = true;
    return render();
  }

  function close() {
    state.open = false;
  }

  /* ---------- Rendu des 7 modes sur le globe (projection identique à app.js) ---------- */
  function cameraOf(cam) {
    if (cam) return cam;
    if (typeof window.ATLAS_LIVE_CAMERA === 'function') return window.ATLAS_LIVE_CAMERA();
    return null;
  }

  function projection(cam) {
    const R = Math.min(cam.W * 0.46, cam.H * (cam.W < 750 ? 0.32 : 0.43)) * cam.zoom;
    const lat = cam.lat, lon = cam.lon, CX = cam.CX, CY = cam.CY, flat = cam.lens === 'Carte';
    return function project(la, lo) {
      if (flat) {
        const d = ((lo - lon) * RAD + Math.PI * 3) % (2 * Math.PI) - Math.PI;
        return [CX + (d / Math.PI) * R * 1.85, CY - ((la - lat) * RAD / Math.PI) * R * 1.92, 1];
      }
      const LA = la * RAD, LO = (lo - lon) * RAD, L = lat * RAD;
      const z = Math.sin(LA) * Math.sin(L) + Math.cos(LA) * Math.cos(LO) * Math.cos(L);
      return [
        CX + R * Math.cos(LA) * Math.sin(LO),
        CY - R * (Math.sin(LA) * Math.cos(L) - Math.cos(LA) * Math.cos(LO) * Math.sin(L)),
        z,
      ];
    };
  }

  function drawRendu(ctx, cam, rendu, result) {
    if (!ctx || !cam || !rendu) return false;
    const project = projection(cam);
    const bbox = bboxOf(result);
    const mode = rendu.mode;
    let drawn = 0;
    if (mode === 'carte_choroplethe' || mode === 'heatmap') {
      for (const cell of rendu.cellules || []) {
        if (!Array.isArray(cell.bbox)) continue;
        const corners = [
          project(cell.bbox[1], cell.bbox[0]),
          project(cell.bbox[1], cell.bbox[2]),
          project(cell.bbox[3], cell.bbox[2]),
          project(cell.bbox[3], cell.bbox[0]),
        ];
        if (corners.some((c) => c[2] <= 0 && !(cam.lens === 'Carte'))) continue;
        ctx.beginPath();
        corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c[0], c[1]) : ctx.lineTo(c[0], c[1])));
        ctx.closePath?.();
        ctx.globalAlpha = mode === 'heatmap' ? Math.max(0.12, Math.min(0.85, Number(cell.intensite) || 0.2)) : 0.5;
        ctx.fillStyle = cell.couleur;
        ctx.fill();
        ctx.globalAlpha = mode === 'carte_choroplethe' ? 0.85 : 0.35;
        ctx.strokeStyle = cell.couleur;
        ctx.lineWidth = 1;
        ctx.stroke?.();
        ctx.globalAlpha = 1;
        drawn += 1;
      }
    } else if (mode === 'cercles') {
      for (const circle of rendu.cercles || []) {
        const [x, y, z] = project(Number(circle.lat), Number(circle.lon));
        if (z <= 0.02 && cam.lens !== 'Carte') continue;
        const r = 4 + 18 * Math.sqrt(Math.max(0, Number(circle.rayon_relatif) || 0));
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = circle.couleur;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = circle.couleur;
        ctx.lineWidth = 1.2;
        ctx.stroke?.();
        ctx.globalAlpha = 1;
        if (typeof ctx.fillText === 'function' && typeof ctx.fillStyle === 'string') {
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(String(circle.rang || ''), x + r + 2, y);
        }
        drawn += 1;
      }
    } else if (mode === 'isochrones' && rendu.isochrones?.centre) {
      const [cx, cy] = project(Number(rendu.isochrones.centre.lat), Number(rendu.isochrones.centre.lon));
      let scale = 1;
      if (bbox) {
        const midLat = (bbox[1] + bbox[3]) / 2;
        const kmWidth = Math.max(1e-6, (bbox[2] - bbox[0]) * 111 * Math.cos(midLat * RAD));
        const [pW] = project(midLat, bbox[0]);
        const [pE] = project(midLat, bbox[2]);
        const bboxPx = Math.max(8, Math.abs(pE - pW));
        scale = bboxPx / kmWidth;
      }
      for (const ring of rendu.isochrones.anneaux || []) {
        const r = (Number(ring.rayon_km) || 0) * scale;
        if (r <= 0) continue;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = '#3b82f6';
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#93c5fd';
        ctx.lineWidth = 1.4;
        ctx.stroke?.();
        ctx.globalAlpha = 1;
        drawn += 1;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#e0f2fe';
      ctx.fill();
      for (const point of rendu.isochrones.points || []) {
        const [x, y, z] = project(Number(point.lat), Number(point.lon));
        if (z <= 0.02 && cam.lens !== 'Carte') continue;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = point.anneau != null ? '#86efac' : '#f2b268';
        ctx.fill();
        drawn += 1;
      }
    } else if (mode === 'reseau' && rendu.reseau) {
      const byId = new Map((rendu.reseau.noeuds || []).map((node) => [node.id, node]));
      for (const arc of rendu.reseau.arcs || []) {
        const a = byId.get(arc.de);
        const b = byId.get(arc.vers);
        if (!a || !b) continue;
        const [x1, y1] = project(Number(a.lat), Number(a.lon));
        const [x2, y2] = project(Number(b.lat), Number(b.lon));
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = 'rgba(125,211,252,.85)';
        ctx.lineWidth = 1.4;
        ctx.stroke?.();
        drawn += 1;
      }
      for (const node of rendu.reseau.noeuds || []) {
        const [x, y, z] = project(Number(node.lat), Number(node.lon));
        if (z <= 0.02 && cam.lens !== 'Carte') continue;
        ctx.beginPath();
        ctx.arc(x, y, 3 + (Number(node.centralite) || 0) * 5, 0, Math.PI * 2);
        ctx.fillStyle = '#5eead4';
        ctx.fill();
        drawn += 1;
      }
    } else if (mode === 'tournee' && rendu.tournee) {
      const stops = (rendu.tournee.arrets || []).map((stop) => ({ ...stop, xy: project(Number(stop.lat), Number(stop.lon)) }));
      if (stops.length > 1) {
        ctx.beginPath();
        stops.forEach((stop, index) => (index === 0 ? ctx.moveTo(stop.xy[0], stop.xy[1]) : ctx.lineTo(stop.xy[0], stop.xy[1])));
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.stroke?.();
        drawn += 1;
      }
      for (const stop of stops) {
        ctx.beginPath();
        ctx.arc(stop.xy[0], stop.xy[1], 5, 0, Math.PI * 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fill();
        if (typeof ctx.fillText === 'function') ctx.fillText(String(stop.ordre), stop.xy[0] + 7, stop.xy[1] - 4);
        drawn += 1;
      }
    } else if (mode === 'tableau_classe') {
      for (const cell of rendu.cellules || []) {
        const [x, y, z] = project(Number(cell.lat), Number(cell.lon));
        if (z <= 0.02 && cam.lens !== 'Carte') continue;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = cell.couleur;
        ctx.fill();
        if (typeof ctx.fillText === 'function') ctx.fillText(String(cell.rang), x + 7, y - 4);
        drawn += 1;
      }
    }
    return drawn > 0;
  }

  function draw(ctx, cam) {
    if (!state.globeActive || !state.result || state.result.ok === false) return false;
    const camera = cameraOf(cam);
    if (!camera) return false;
    return drawRendu(ctx, camera, state.result.rendu, state.result);
  }

  function showOnGlobe() {
    const result = state.result;
    if (!result) return false;
    state.globeActive = result.ok !== false;
    const bbox = bboxOf(result) || (Array.isArray(result.parametres?.bbox) ? result.parametres.bbox.map(Number) : null);
    if (bbox) {
      const lat = (bbox[1] + bbox[3]) / 2;
      const lon = (bbox[0] + bbox[2]) / 2;
      const span = Math.max(bbox[2] - bbox[0], bbox[3] - bbox[1]);
      const zoom = span > 1 ? 2.2 : span > 0.2 ? 3.5 : 5;
      const target = { lat, lon, zoom, label: result.cas?.id || result.type || 'Simulation ATLAS' };
      const moved = window.ATLAS_EXPERIENCE?.focusZone?.(target);
      if (!moved && typeof window.ATLAS_SET_CAMERA === 'function') window.ATLAS_SET_CAMERA(target);
    }
    window.toast?.(result.ok === false ? 'Zone de la simulation cadrée (simulation bloquée).' : 'Simulation affichée sur le globe.');
    return result.ok !== false;
  }

  function showResult(result) {
    if (!result || typeof result !== 'object') return null;
    state.result = result;
    state.open = true;
    state.loading = false;
    state.error = result.ok === false ? (result.error || result.blocages?.[0]?.raison || 'Simulation bloquée') : null;
    state.orchestre = false;
    if (result.ok === false) state.globeActive = false;
    state.lastUrl = result.cas?.id ? apiUrl({ cas: result.cas.id }) : null;
    render();
    showOnGlobe();
    return result;
  }

  function clearGlobe() {
    state.globeActive = false;
  }

  async function exportResult(format) {
    if (!state.lastUrl) return null;
    const formatKey = ['csv', 'texte', 'geojson', 'pdf'].includes(format) ? format : 'csv';
    const mimes = {
      csv: 'text/csv;charset=utf-8',
      texte: 'text/plain;charset=utf-8',
      geojson: 'application/geo+json;charset=utf-8',
      pdf: 'application/pdf',
    };
    const extensions = { csv: 'csv', texte: 'txt', geojson: 'geojson', pdf: 'pdf' };
    const labels = { csv: 'CSV', texte: 'texte', geojson: 'GeoJSON', pdf: 'PDF' };
    const url = new URL(state.lastUrl, 'https://atlas.local');
    url.searchParams.set('format', formatKey);
    const doc = window.document || (typeof document !== 'undefined' ? document : null);
    try {
      const baseFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : fetch;
      const fetcher = (u, o) => (window.ATLAS_RESILIENCE?.fetchResilient || baseFetch)(u, o, { tries: 2, delayMs: 300 });
      const orchestrateur = typeof window !== 'undefined' ? window.ATLAS_SIMULATION_ORCHESTRE : null;
      let response;
      if (state.orchestre && orchestrateur && typeof orchestrateur.exporter === 'function') {
        response = await orchestrateur.exporter(formatKey, { fetcher });
        if (!response) throw new Error('Résultat assemblé indisponible pour l’export');
      } else {
        response = await fetcher(url.pathname + url.search, { headers: { Accept: '*/*' }, cache: 'no-store' });
      }
      const isBinary = formatKey === 'pdf';
      const payload = isBinary ? await response.arrayBuffer() : await response.text();
      const disposition = response.headers?.get?.('content-disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const fallback = `atlas-simulation-${state.result?.cas?.id || state.result?.type || 'resultat'}.${extensions[formatKey]}`;
      const filename = match?.[1] || fallback;
      const blob = new window.Blob([payload], { type: mimes[formatKey] });
      const href = window.URL?.createObjectURL ? window.URL.createObjectURL(blob) : '';
      if (doc?.createElement) {
        const anchor = doc.createElement('a');
        anchor.href = href;
        anchor.download = filename;
        anchor.click?.();
        anchor.remove?.();
      }
      window.toast?.(`Export ${labels[formatKey]} : ${filename}`);
      return isBinary ? { filename, bytes: payload.byteLength } : { filename, text: payload };
    } catch (error) {
      window.toast?.(`Export impossible : ${String(error?.message || error)}`);
      return null;
    }
  }

  function exportCsv() { return exportResult('csv'); }
  function exportText() { return exportResult('texte'); }
  function exportGeoJson() { return exportResult('geojson'); }
  function exportPdf() { return exportResult('pdf'); }

  window.ATLAS_SIMULATION = {
    PANEL_KEY,
    ROUTE,
    RENDER_MODES,
    MODE_LABELS,
    state,
    runCase,
    run,
    open,
    close,
    render,
    draw,
    drawRendu,
    showOnGlobe,
    showResult,
    clearGlobe,
    exportCsv,
    exportText,
    exportGeoJson,
    exportPdf,
    exportResult,
    legendHtml,
    tableHtml,
    previewSvg,
    blocagesHtml,
    fmt,
  };
})();
