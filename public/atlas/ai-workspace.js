/* ATLAS — espace IA : bascule globe <-> chat, outils réels, projets, skills,
 * connecteurs, archives et reprise de session. Aucune donnée métier n'est
 * écrite ici : le catalogue vient de /api/ai/catalog et les chiffres des routes
 * ATLAS réelles. Le globe reste monté sous l'espace IA. */
(function () {
  'use strict';

  const STORAGE_KEY = 'atlas.ai.workspace.v1';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const norm = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = () => new Date().toISOString();
  const fmt = (value, digits = 0) => Number.isFinite(Number(value)) && value !== null && value !== ''
    ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(Number(value))
    : '—';
  const fmtDate = (value) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date) : '';
  };
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const state = {
    mode: 'globe',
    data: loadData(),
    catalog: null,
    catalogError: null,
    storage: { available: false, kind: 'none', checked: false },
    activeTab: 'sessions',
    sidebarOpen: false,
    streaming: null,
    context: null,
    connectorId: null,
    skillId: null,
    search: '',
    searchSeq: 0,
    remoteSearch: null,
    searchTimer: null,
    toolStates: {},
    sync: { status: 'idle', message: '', at: null },
    renderTimer: null,
    pushTimer: null,
  };

  function newWorkspaceId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let out = 'ws-';
    const values = new Uint8Array(10);
    if (window.crypto?.getRandomValues) window.crypto.getRandomValues(values);
    else for (let i = 0; i < values.length; i += 1) values[i] = Math.floor(Math.random() * 256);
    for (const value of values) out += chars[value % chars.length];
    return out;
  }

  function validWorkspaceId(value) {
    const clean = String(value || '').trim();
    return /^[a-zA-Z0-9_-]{6,64}$/.test(clean) ? clean : null;
  }

  function defaultData(workspaceId = null) {
    return {
      version: 5,
      workspaceId: validWorkspaceId(workspaceId) || newWorkspaceId(),
      projects: [],
      activeProjectId: null,
      sessions: [],
      activeSessionId: null,
      enabledTools: null,
      ui: { tab: 'sessions' },
    };
  }

  function urlWorkspaceId() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      return validWorkspaceId(params.get('aiw') || params.get('workspace'));
    } catch { return null; }
  }

  function loadData() {
    const linked = urlWorkspaceId();
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (linked && (!parsed || parsed.workspaceId !== linked)) {
        return { ...defaultData(linked), enabledTools: Array.isArray(parsed?.enabledTools) ? parsed.enabledTools : null };
      }
      if (!parsed || typeof parsed !== 'object') return defaultData(linked);
      const base = defaultData(parsed.workspaceId || linked);
      const previousVersion = Number(parsed.version) || 1;
      const tools = Array.isArray(parsed.enabledTools) ? parsed.enabledTools.filter((id) => typeof id === 'string') : null;
      const migratedTools = previousVersion < 3 && tools && tools.length && !tools.includes('atlas_plan')
        ? [...tools, 'atlas_plan']
        : tools;
      return {
        ...base,
        ...parsed,
        version: previousVersion < 5 ? previousVersion : 5,
        workspaceId: validWorkspaceId(parsed.workspaceId || linked) || base.workspaceId,
        projects: Array.isArray(parsed.projects) ? parsed.projects.filter((p) => p && p.id).slice(0, 40) : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions.filter((s) => s && s.id && Array.isArray(s.messages)).slice(0, 80) : [],
        enabledTools: migratedTools,
        ui: parsed.ui && typeof parsed.ui === 'object' ? parsed.ui : base.ui,
      };
    } catch {
      return defaultData(linked);
    }
  }

  function workspaceHeaders(extra = {}) {
    return { 'X-Atlas-Workspace': state.data.workspaceId, ...extra };
  }

  /** Retire les géométries de trajet lourdes avant sauvegarde (la carte les
   *  recharge à la demande depuis /api/atlas/zone-travel si besoin). */
  function sanitizePersisted(value) {
    if (Array.isArray(value)) return value.map(sanitizePersisted);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'geometry' && entry && typeof entry === 'object' && Array.isArray(entry.coordinates)) {
        if (entry.type === 'LineString' && entry.coordinates.length > 200) {
          out[key] = { type: entry.type, omitted: true, points: entry.coordinates.length };
          continue;
        }
        if (entry.type === 'MultiLineString') {
          const points = entry.coordinates.reduce((n, part) => n + (Array.isArray(part) ? part.length : 0), 0);
          if (points > 200) { out[key] = { type: entry.type, omitted: true, points }; continue; }
        }
      }
      out[key] = sanitizePersisted(entry);
    }
    return out;
  }

  function writeLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizePersisted(state.data)));
    } catch {
      window.toast?.('Stockage local indisponible : la session reste en mémoire.');
    }
  }

  function setSync(status, message = '') {
    state.sync = { status, message, at: nowIso() };
    renderStorageNote();
  }

  function persist() {
    writeLocal();
    if (state.storage.available) {
      setSync('saving', 'Enregistrement…');
      clearTimeout(state.pushTimer);
      state.pushTimer = setTimeout(pushServerSessions, 700);
    }
  }

  function activeProject() {
    return state.data.projects.find((project) => project.id === state.data.activeProjectId) || null;
  }

  function activeSession() {
    return state.data.sessions.find((session) => session.id === state.data.activeSessionId) || null;
  }

  function ensureSession() {
    let session = activeSession();
    if (session) return session;
    session = {
      id: uid('session'),
      title: 'Nouvelle conversation',
      projectId: state.data.activeProjectId || null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      archived: false,
      messages: [],
      context: captureContext(),
    };
    state.data.sessions.unshift(session);
    state.data.activeSessionId = session.id;
    persist();
    return session;
  }

  function captureContext() {
    const exp = window.ATLAS_EXPERIENCE;
    const ctx = exp?.getContext?.() || {};
    const camera = ctx.camera || {};
    const lat = Number(camera.lat);
    const lon = Number(camera.lon);
    const zoom = Number(camera.zoom);
    let bbox = null;
    try {
      if (window.ATLAS_ZONE_FLUX?.viewBBox && Number.isFinite(lat) && Number.isFinite(lon)) {
        const liveCam = window.ATLAS_LIVE_CAMERA?.() || {};
        bbox = window.ATLAS_ZONE_FLUX.viewBBox({
          lat,
          lon,
          zoom,
          lens: camera.lens ?? liveCam.lens ?? (camera.flat ? 'Carte' : 'Globe'),
          W: liveCam.W ?? camera.width ?? camera.W ?? window.innerWidth,
          H: liveCam.H ?? camera.height ?? camera.H ?? window.innerHeight,
          CX: liveCam.CX ?? camera.cx ?? camera.CX ?? window.innerWidth / 2,
          CY: liveCam.CY ?? camera.cy ?? camera.CY ?? window.innerHeight * 0.49,
        });
      }
    } catch { /* bbox calculée par repli */ }
    if (!bbox && Number.isFinite(lat) && Number.isFinite(lon)) {
      const span = Math.max(0.002, 12 / Math.pow(2, Math.max(0, zoom || 1)));
      bbox = [lon - span, lat - span / 2, lon + span, lat + span / 2];
    }
    const layers = window.ATLAS_LIVE?.enabledIds?.() || [];
    const registryOn = typeof window.ATLAS_MAP_REGISTRY?.onMap === 'function' ? window.ATLAS_MAP_REGISTRY.onMap() : [];
    const visibleLayers = registryOn.map((entry) => entry.name).filter(Boolean).slice(0, 12);
    const selected = ctx.selected ? {
      id: ctx.selected.id,
      name: ctx.selected.name,
      lat: ctx.selected.lat,
      lon: ctx.selected.lon,
      kind: ctx.selected.kind,
    } : null;
    const project = activeProject();
    return {
      place: ctx.place || 'Vue actuelle',
      camera: { lat, lon, zoom },
      bbox,
      layers,
      visibleLayers,
      layer: layers[0] || null,
      selection: selected,
      project: project ? { id: project.id, name: project.name, zone: project.zone, layers: project.layers } : null,
    };
  }

  function contextPayload() {
    const context = state.context || captureContext();
    const layer = context.layer || null;
    const zoneLayer = (state.catalog?.layers?.zone || []).find((entry) => entry.id === layer || entry.key === layer);
    const project = activeProject();
    return {
      ...context,
      layerKey: zoneLayer?.key || null,
      zoom: Number(context.camera?.zoom) || 500,
      project: project ? { id: project.id, name: project.name, zone: project.zone, layers: project.layers } : context.project,
      skill: state.skillId,
      connector: state.connectorId,
    };
  }

  function enabledTools() {
    if (!Array.isArray(state.data.enabledTools)) return (state.catalog?.tools || []).map((tool) => tool.id);
    return state.data.enabledTools;
  }

  function isToolEnabled(id) {
    if (!Array.isArray(state.data.enabledTools)) return true;
    return state.data.enabledTools.includes(id);
  }

  /* ---------- Markdown sûr ---------- */
  function inlineMarkdown(text) {
    return text
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  }

  function tableCells(line) {
    let trimmed = String(line || '').trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map((cell) => cell.trim());
  }

  function isTableSeparator(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(String(line || ''));
  }

  function renderMarkdown(text) {
    const blocks = [];
    let source = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n/g, '\n');
    source = source.replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_match, lang, code) => {
      const index = blocks.length;
      blocks.push({ lang: lang || 'code', code });
      return `\u0000CODE${index}\u0000`;
    });
    const lines = escapeHTML(source).split('\n');
    let html = '';
    let list = null;
    let paragraph = [];
    const flushParagraph = () => {
      if (paragraph.length) {
        html += `<p>${inlineMarkdown(paragraph.join('<br>'))}</p>`;
        paragraph = [];
      }
    };
    const closeList = () => {
      if (list) {
        html += `</${list}>`;
        list = null;
      }
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const codeMatch = /^\u0000CODE(\d+)\u0000$/.exec(line.trim());
      if (codeMatch) {
        flushParagraph();
        closeList();
        const block = blocks[Number(codeMatch[1])];
        html += `<pre class="aiw-code"><div class="aiw-code-head"><span>${escapeHTML(block.lang)}</span><button type="button" data-copy-code>Copier</button></div><code>${escapeHTML(block.code)}</code></pre>`;
        continue;
      }
      if (!line.trim()) {
        flushParagraph();
        closeList();
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        flushParagraph();
        closeList();
        const header = tableCells(line);
        const rows = [];
        let j = i + 2;
        while (j < lines.length && lines[j].trim() && lines[j].includes('|')) { rows.push(tableCells(lines[j])); j++; }
        html += `<div class="aiw-table-wrap"><table><thead><tr>${header.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        i = j - 1;
        continue;
      }
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      if (heading) {
        flushParagraph();
        closeList();
        const level = heading[1].length + 1;
        html += `<h${level}>${inlineMarkdown(heading[2])}</h${level}>`;
        continue;
      }
      const unordered = /^\s*[-*]\s+(.+)$/.exec(line);
      if (unordered) {
        flushParagraph();
        if (list !== 'ul') {
          closeList();
          html += '<ul>';
          list = 'ul';
        }
        html += `<li>${inlineMarkdown(unordered[1])}</li>`;
        continue;
      }
      const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
      if (ordered) {
        flushParagraph();
        if (list !== 'ol') {
          closeList();
          html += '<ol>';
          list = 'ol';
        }
        html += `<li>${inlineMarkdown(ordered[1])}</li>`;
        continue;
      }
      const quote = /^>\s?(.*)$/.exec(line);
      if (quote) {
        flushParagraph();
        closeList();
        html += `<blockquote>${inlineMarkdown(quote[1])}</blockquote>`;
        continue;
      }
      if (/^---+$/.test(line.trim())) {
        flushParagraph();
        closeList();
        html += '<hr>';
        continue;
      }
      closeList();
      paragraph.push(line);
    }
    flushParagraph();
    closeList();
    return html || '<p class="aiw-muted">Réponse vide.</p>';
  }

  /* ---------- Interface ---------- */
  function buildShell() {
    const root = document.createElement('div');
    root.id = 'atlas-ai';
    root.className = 'aiw';
    root.dataset.mode = 'globe';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = `
      <div class="aiw-backdrop" data-aiw-close></div>
      <section class="aiw-shell" role="dialog" aria-modal="false" aria-label="ATLAS IA">
        <aside class="aiw-sidebar" id="aiw-sidebar" aria-label="Navigation IA">
          <header class="aiw-brand">
            <div class="aiw-brand-mark" aria-hidden="true">✦</div>
            <div><strong>ATLAS IA</strong><small>Globe, données réelles, procédures</small></div>
            <button type="button" class="aiw-icon-btn aiw-sidebar-close" data-aiw-sidebar-close aria-label="Fermer le menu">×</button>
          </header>
          <button type="button" class="aiw-new" id="aiw-new">＋ Nouvelle conversation</button>
          <div class="aiw-search"><input type="search" id="aiw-session-search" placeholder="Rechercher dans les sessions…" aria-label="Rechercher dans les sessions" autocomplete="off"></div>
          <nav class="aiw-tabs" role="tablist" aria-label="Espaces IA">
            <button type="button" role="tab" data-aiw-tab="sessions">Sessions</button>
            <button type="button" role="tab" data-aiw-tab="projects">Projets</button>
            <button type="button" role="tab" data-aiw-tab="tools">Outils</button>
            <button type="button" role="tab" data-aiw-tab="connectors">Connecteurs</button>
            <button type="button" role="tab" data-aiw-tab="skills">Skills</button>
            <button type="button" role="tab" data-aiw-tab="archives">Archives</button>
          </nav>
          <div class="aiw-side-body" id="aiw-side-body"></div>
          <footer class="aiw-side-foot" id="aiw-storage-note"></footer>
        </aside>
        <main class="aiw-main">
          <header class="aiw-topbar">
            <button type="button" class="aiw-icon-btn aiw-menu" id="aiw-menu" aria-label="Ouvrir le menu" aria-expanded="false">☰</button>
            <div class="aiw-title"><strong id="aiw-session-title">Nouvelle conversation</strong><small id="aiw-context-line">Contexte du globe</small></div>
            <div class="aiw-top-actions">
              <span class="aiw-badge" id="aiw-ai-badge">Mode local</span>
              <button type="button" class="aiw-globe-btn" id="aiw-globe-btn" title="Revenir au globe · Alt+I">Globe</button>
            </div>
          </header>
          <div class="aiw-context-strip" id="aiw-context-strip" aria-label="Contexte de la carte"></div>
          <div class="aiw-messages" id="aiw-messages" aria-live="polite"></div>
          <div class="aiw-composer-wrap">
            <div class="aiw-suggestions" id="aiw-suggestions"></div>
            <form class="aiw-composer" id="aiw-form">
              <textarea id="aiw-input" rows="1" placeholder="Mission, commune, adresse ou question…" aria-label="Message à ATLAS IA"></textarea>
              <button type="submit" class="aiw-send" id="aiw-send">Envoyer</button>
              <button type="button" class="aiw-stop" id="aiw-stop" hidden>Arrêter</button>
            </form>
            <small class="aiw-hint">Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne · Alt+I pour basculer globe / IA</small>
          </div>
        </main>
      </section>`;
    document.body.append(root);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'aiModeToggle';
    toggle.className = 'aiw-toggle';
    toggle.title = 'Basculer globe / chat IA · Alt+I';
    toggle.setAttribute('aria-label', 'Basculer entre le globe et le chat IA');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.innerHTML = '<span aria-hidden="true">✦</span><span class="aiw-toggle-label">IA</span>';
    document.querySelector('.mini')?.append(toggle);

    $('#aiw-form').addEventListener('submit', (event) => {
      event.preventDefault();
      sendMessage($('#aiw-input').value);
    });
    $('#aiw-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage($('#aiw-input').value);
      }
    });
    $('#aiw-input').addEventListener('input', () => {
      const input = $('#aiw-input');
      input.style.height = 'auto';
      input.style.height = `${Math.min(180, input.scrollHeight)}px`;
    });
    $('#aiw-stop').addEventListener('click', () => state.streaming?.controller?.abort());
    $('#aiw-new').addEventListener('click', () => newSession());
    $('#aiw-menu').addEventListener('click', () => setSidebar(!state.sidebarOpen));
    $('#aiw-globe-btn').addEventListener('click', () => setMode('globe'));
    toggle.addEventListener('click', () => toggleMode());
    $$('[data-aiw-close]', root).forEach((el) => el.addEventListener('click', () => setMode('globe')));
    $$('[data-aiw-sidebar-close]', root).forEach((el) => el.addEventListener('click', () => setSidebar(false)));
    $('#aiw-session-search').addEventListener('input', (event) => {
      state.search = event.target.value;
      scheduleServerSearch(state.search);
      if (state.activeTab !== 'sessions') {
        state.activeTab = 'sessions';
        renderSidebar();
      } else renderSideBody();
    });
    $('#aiw-storage-note').addEventListener('click', onStorageClick);
    $('#aiw-storage-note').addEventListener('submit', onStorageSubmit);
    $$('[data-aiw-tab]', root).forEach((button) => button.addEventListener('click', () => {
      state.activeTab = button.dataset.aiwTab;
      state.data.ui = { ...(state.data.ui || {}), tab: state.activeTab };
      persist();
      renderSidebar();
    }));
    $('#aiw-messages').addEventListener('click', onMessagesClick);
    $('#aiw-side-body').addEventListener('click', onSidebarClick);
    $('#aiw-side-body').addEventListener('change', onSidebarChange);
    $('#aiw-side-body').addEventListener('submit', onSidebarSubmit);
    $('#aiw-context-strip').addEventListener('click', onContextClick);
    $('#aiw-suggestions').addEventListener('click', (event) => {
      const button = event.target.closest('[data-prompt]');
      if (button) sendMessage(button.dataset.prompt);
    });
    document.addEventListener('keydown', (event) => {
      if (event.altKey && event.code === 'KeyI' && !event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleMode();
        return;
      }
      if (event.key === 'Escape' && state.mode === 'chat') {
        if (state.sidebarOpen) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setSidebar(false);
          return;
        }
        if (!event.target.closest('textarea,input,select')) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setMode('globe');
        }
      }
    }, true);
  }

  function setSidebar(open) {
    state.sidebarOpen = Boolean(open);
    $('#atlas-ai')?.classList.toggle('aiw-sidebar-open', state.sidebarOpen);
    $('#aiw-menu')?.setAttribute('aria-expanded', String(state.sidebarOpen));
  }

  function setMode(mode) {
    state.mode = mode === 'chat' ? 'chat' : 'globe';
    const root = $('#atlas-ai');
    if (!root) return;
    document.body.classList.toggle('ai-mode-chat', state.mode === 'chat');
    document.body.classList.toggle('ai-mode-globe', state.mode === 'globe');
    root.dataset.mode = state.mode;
    root.setAttribute('aria-hidden', state.mode === 'chat' ? 'false' : 'true');
    const toggle = $('#aiModeToggle');
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(state.mode === 'chat'));
      const label = toggle.querySelector('.aiw-toggle-label');
      if (label) label.textContent = state.mode === 'chat' ? 'Globe' : 'IA';
    }
    if (state.mode === 'chat') {
      state.context = captureContext();
      renderContextStrip();
      renderSidebar();
      renderMessages();
      renderSuggestions();
      setTimeout(() => $('#aiw-input')?.focus({ preventScroll: true }), reducedMotion() ? 0 : 140);
    } else {
      setSidebar(false);
    }
  }

  function toggleMode() {
    setMode(state.mode === 'chat' ? 'globe' : 'chat');
  }

  function openChat(prompt = '') {
    setMode('chat');
    if (prompt) {
      const input = $('#aiw-input');
      if (input) input.value = prompt;
      sendMessage(prompt);
    }
  }

  /* ---------- Catalogue et statut ---------- */
  async function loadCatalog() {
    try {
      const response = await fetch('/api/ai/catalog', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload?.ok) throw new Error(payload?.error || 'Catalogue indisponible');
      state.catalog = payload;
      state.catalogError = null;
      state.storage = payload.storage || { available: false, kind: 'none' };
      const toolIds = (payload.tools || []).map((tool) => tool.id);
      if (!Array.isArray(state.data.enabledTools)) {
        state.data.enabledTools = toolIds;
      } else if (Number(state.data.version) < 5) {
        // Migration v5 : les outils ajoutés depuis l'ancien catalogue
        // (atlas_simulation, atlas_cases, etc.) rejoignent une sélection
        // enregistrée qui ne les connaissait pas encore.
        state.data.enabledTools = [...new Set([...state.data.enabledTools, ...toolIds])];
      }
      state.data.version = 5;
      writeLocal();
    } catch (error) {
      state.catalogError = String(error?.message || error);
      state.catalog = {
        tools: [], layers: { zone: [], wfs: [] }, skills: [], connectors: [], mcp: [], mcpLayers: [],
        storage: { available: false, kind: 'none' }, ai: { keyed: false, missing: [], keyless: [] },
      };
      state.storage = state.catalog.storage;
    }
    state.storage.checked = true;
    renderSidebar();
    renderContextStrip();
    updateBadge();
    renderSuggestions();
    if (state.storage.available) syncServerSessions();
  }

  function updateBadge() {
    const badge = $('#aiw-ai-badge');
    if (!badge) return;
    const ai = state.catalog?.ai;
    if (state.catalogError) {
      badge.textContent = 'Mode local';
      badge.dataset.mode = 'local';
      badge.title = `Catalogue indisponible : ${state.catalogError}`;
    } else if (ai?.keyed) {
      badge.textContent = `IA · ${ai.provider || 'clé active'}`;
      badge.dataset.mode = 'key';
      badge.title = 'Fournisseur à clé configuré dans le Worker.';
    } else {
      badge.textContent = 'IA sans clé';
      badge.dataset.mode = 'keyless';
      badge.title = `Aucune clé posée (${(ai?.missing || []).join(', ')}). Repli sur les fournisseurs sans clé, puis mode local.`;
    }
  }

  async function syncServerSessions({ pullOnly = false } = {}) {
    if (!state.storage.available) return;
    const hadSessions = state.data.sessions.length > 0;
    const hadProjects = state.data.projects.length > 0;
    try {
      setSync('saving', 'Lecture du serveur…');
      const response = await fetch('/api/ai/sessions', { headers: workspaceHeaders({ Accept: 'application/json' }), cache: 'no-store' });
      if (!response.ok) {
        setSync('error', `Lecture impossible (HTTP ${response.status})`);
        return;
      }
      const payload = await response.json();
      if (!payload?.ok || !Array.isArray(payload.sessions)) {
        setSync('error', payload?.error || 'Réponse serveur invalide');
        return;
      }
      const merged = new Map(state.data.sessions.map((session) => [session.id, session]));
      for (const session of payload.sessions) {
        if (!session?.id || !Array.isArray(session.messages)) continue;
        const current = merged.get(session.id);
        if (!current || String(session.updatedAt || '') > String(current.updatedAt || '')) merged.set(session.id, session);
      }
      state.data.sessions = [...merged.values()].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 80);
      const mergedProjects = new Map(state.data.projects.map((project) => [project.id, project]));
      for (const project of Array.isArray(payload.projects) ? payload.projects : []) {
        if (!project?.id) continue;
        const current = mergedProjects.get(project.id);
        if (!current || String(project.updatedAt || '') > String(current.updatedAt || '')) mergedProjects.set(project.id, project);
      }
      state.data.projects = [...mergedProjects.values()].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 40);
      if (!hadSessions && payload.activeSessionId && state.data.sessions.some((session) => session.id === payload.activeSessionId && !session.archived)) {
        state.data.activeSessionId = payload.activeSessionId;
      }
      if (!hadProjects && payload.activeProjectId && state.data.projects.some((project) => project.id === payload.activeProjectId && !project.archived)) {
        state.data.activeProjectId = payload.activeProjectId;
      }
      if (!state.data.activeSessionId || !state.data.sessions.some((session) => session.id === state.data.activeSessionId && !session.archived)) {
        const preferred = state.data.sessions.find((session) => session.id === payload.activeSessionId && !session.archived)
          || state.data.sessions.find((session) => !session.archived);
        if (preferred) state.data.activeSessionId = preferred.id;
      }
      writeLocal();
      setSync('ok', payload.savedAt ? `Synchronisé · ${fmtDate(payload.savedAt)}` : 'Synchronisé');
      renderSidebar();
      renderMessages();
      renderContextStrip();
      if (!pullOnly && (hadSessions || hadProjects)) pushServerSessions();
    } catch (error) {
      setSync('error', `Lecture impossible : ${error?.message || 'réseau'}`);
    }
  }

  async function pushServerSessions() {
    if (!state.storage.available) return;
    try {
      const response = await fetch('/api/ai/sessions', {
        method: 'POST',
        headers: workspaceHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify({
          workspaceId: state.data.workspaceId,
          sessions: sanitizePersisted(state.data.sessions.slice(0, 80)),
          projects: state.data.projects.slice(0, 40),
          activeSessionId: state.data.activeSessionId,
          activeProjectId: state.data.activeProjectId,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setSync('error', `Enregistrement échoué : ${payload?.error || `HTTP ${response.status}`}`);
        return;
      }
      setSync('ok', `Enregistré · ${fmtDate(payload.savedAt)}`);
    } catch (error) {
      setSync('error', `Enregistrement échoué : ${error?.message || 'réseau'}`);
    }
  }

  async function patchServer(target, id, action) {
    if (!state.storage.available || !id) return;
    try {
      const response = await fetch('/api/ai/sessions', {
        method: 'PATCH',
        headers: workspaceHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify({ workspaceId: state.data.workspaceId, target, id, action }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        setSync('error', `Action serveur échouée : ${payload?.error || `HTTP ${response.status}`}`);
        return;
      }
      setSync('ok', `Enregistré · ${fmtDate(payload.savedAt)}`);
    } catch (error) {
      setSync('error', `Action serveur échouée : ${error?.message || 'réseau'}`);
    }
  }

  function scheduleServerSearch(value) {
    clearTimeout(state.searchTimer);
    const query = String(value || '').trim();
    if (!query || !state.storage.available) {
      state.searchSeq += 1;
      state.remoteSearch = null;
      return;
    }
    state.remoteSearch = { query, loading: true, sessions: [], projects: [], error: null };
    state.searchTimer = setTimeout(() => fetchServerSearch(query), 260);
  }

  async function fetchServerSearch(query) {
    const seq = ++state.searchSeq;
    try {
      const response = await fetch(`/api/ai/sessions?q=${encodeURIComponent(query)}`, {
        headers: workspaceHeaders({ Accept: 'application/json' }), cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (seq !== state.searchSeq) return;
      if (!response.ok || !payload?.ok || !payload.matches) {
        state.remoteSearch = { query, loading: false, sessions: [], projects: [], error: payload?.error || `HTTP ${response.status}` };
      } else {
        const foundSessions = Array.isArray(payload.matches.sessions) ? payload.matches.sessions : [];
        const foundProjects = Array.isArray(payload.matches.projects) ? payload.matches.projects : [];
        for (const session of foundSessions) {
          if (session?.id && !state.data.sessions.some((entry) => entry.id === session.id)) state.data.sessions.unshift(session);
        }
        for (const project of foundProjects) {
          if (project?.id && !state.data.projects.some((entry) => entry.id === project.id)) state.data.projects.unshift(project);
        }
        state.remoteSearch = { query, loading: false, sessions: foundSessions, projects: foundProjects, error: null };
      }
    } catch (error) {
      if (seq !== state.searchSeq) return;
      state.remoteSearch = { query, loading: false, sessions: [], projects: [], error: String(error?.message || error) };
    }
    if (state.search.trim() === query) renderSideBody();
  }

  function renderStorageNote() {
    const note = $('#aiw-storage-note');
    if (!note) return;
    const available = state.storage.available;
    const kind = String(state.storage.kind || '').toUpperCase() || 'serveur';
    const sync = state.sync || {};
    let label = available ? `Sessions synchronisées localement et côté serveur (${kind}).` : 'Stockage local uniquement — stockage serveur absent du Worker.';
    let dot = available ? 'ok' : '';
    if (available && sync.status === 'saving') label = sync.message || 'Enregistrement…';
    if (available && sync.status === 'ok') label = sync.message || 'Synchronisé';
    if (available && sync.status === 'error') {
      label = sync.message || 'Synchronisation en échec';
      dot = 'err';
    }
    note.innerHTML = `<div class="aiw-storage-line"><span class="aiw-dot ${dot}"></span><span>${escapeHTML(label)}</span></div>
      ${available ? `<div class="aiw-sync-row"><span>Espace</span><code title="Code d’espace de synchronisation">${escapeHTML(state.data.workspaceId)}</code><button type="button" data-sync-copy>Copier</button></div>
      <form class="aiw-sync-form" data-sync-join><input name="code" maxlength="64" placeholder="Code de sync…" aria-label="Code de synchronisation" autocomplete="off"><button type="submit">Rejoindre</button></form>` : ''}`;
  }

  function copyWorkspaceCode() {
    const code = state.data.workspaceId;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).then(() => window.toast?.(`Code d’espace copié : ${code}`)).catch(() => window.toast?.(`Copiez le code d’espace : ${code}`));
    } else window.toast?.(`Copiez le code d’espace : ${code}`);
  }

  function onStorageClick(event) {
    if (event.target.closest('[data-sync-copy]')) copyWorkspaceCode();
  }

  function onStorageSubmit(event) {
    const form = event.target.closest('[data-sync-join]');
    if (!form) return;
    event.preventDefault();
    const code = validWorkspaceId(form.elements.code?.value);
    if (!code) {
      window.toast?.('Code invalide : 6 à 64 lettres, chiffres, tirets ou soulignés.');
      return;
    }
    joinWorkspace(code);
  }

  function joinWorkspace(code) {
    clearTimeout(state.searchTimer);
    state.searchSeq += 1;
    state.search = '';
    state.remoteSearch = null;
    const enabled = state.data.enabledTools;
    state.data = { ...defaultData(code), enabledTools: Array.isArray(enabled) ? enabled : null };
    writeLocal();
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('aiw', code);
      window.history?.replaceState?.(null, '', url);
    } catch { /* URL inchangée si historique indisponible */ }
    setSync(state.storage.available ? 'saving' : 'idle', state.storage.available ? 'Connexion à l’espace…' : '');
    renderSidebar();
    renderMessages();
    renderContextStrip();
    if (state.storage.available) syncServerSessions({ pullOnly: true });
    else window.toast?.(`Espace local ${code} actif (stockage serveur absent).`);
  }

  /* ---------- Rendu latéral ---------- */
  function renderSidebar() {
    const root = $('#atlas-ai');
    if (!root) return;
    $$('[data-aiw-tab]', root).forEach((button) => {
      const active = button.dataset.aiwTab === state.activeTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    renderStorageNote();
    renderSideBody();
  }

  function sessionRows(sessions) {
    if (!sessions.length) return '<div class="aiw-empty">Aucune session. Posez une question pour commencer.</div>';
    return sessions.map((session) => {
      const project = state.data.projects.find((entry) => entry.id === session.projectId);
      const active = session.id === state.data.activeSessionId;
      return `<article class="aiw-session-row ${active ? 'active' : ''}">
        <button type="button" class="aiw-session-open" data-session-open="${escapeHTML(session.id)}">
          <strong>${escapeHTML(session.title || 'Nouvelle conversation')}</strong>
          <small>${escapeHTML(project?.name || 'Sans projet')} · ${session.messages.length} message${session.messages.length > 1 ? 's' : ''} · ${escapeHTML(fmtDate(session.updatedAt))}</small>
        </button>
        <div class="aiw-row-actions">
          <button type="button" data-session-archive="${escapeHTML(session.id)}" title="${session.archived ? 'Restaurer' : 'Archiver'}">${session.archived ? '↩' : '▣'}</button>
          <button type="button" data-session-delete="${escapeHTML(session.id)}" title="Supprimer">×</button>
        </div>
      </article>`;
    }).join('');
  }

  function projectRows(projects) {
    if (!projects.length) return '';
    return projects.map((entry) => `<article class="aiw-project-row ${entry.id === state.data.activeProjectId ? 'active' : ''}">
      ${state.activeTab === 'archives'
        ? `<div class="aiw-session-open"><strong>${escapeHTML(entry.name)}</strong><small>Projet · ${escapeHTML(entry.zone?.label || 'Zone non liée')} · ${entry.layers?.length || 0} couche${(entry.layers?.length || 0) > 1 ? 's' : ''}</small></div><div class="aiw-row-actions"><button type="button" data-project-archive="${escapeHTML(entry.id)}" title="Restaurer le projet">↩</button><button type="button" data-project-delete="${escapeHTML(entry.id)}" title="Supprimer">×</button></div>`
        : `<button type="button" class="aiw-session-open" data-project-select="${escapeHTML(entry.id)}"><strong>${escapeHTML(entry.name)}</strong><small>${escapeHTML(entry.zone?.label || 'Zone non liée')} · ${entry.layers?.length || 0} couche${(entry.layers?.length || 0) > 1 ? 's' : ''}</small></button><div class="aiw-row-actions"><button type="button" data-project-link="${escapeHTML(entry.id)}" title="Lier la zone et les couches actuelles">⌖</button><button type="button" data-project-archive="${escapeHTML(entry.id)}" title="Archiver le projet">▣</button><button type="button" data-project-delete="${escapeHTML(entry.id)}" title="Supprimer">×</button></div>`}
    </article>`).join('');
  }

  function renderSideBody() {
    const body = $('#aiw-side-body');
    if (!body) return;
    if (state.activeTab === 'sessions') {
      const query = state.search.trim();
      const remote = query && state.remoteSearch && state.remoteSearch.query === query ? state.remoteSearch : null;
      let rows;
      if (remote && !remote.error) {
        rows = remote.sessions.filter((session) => !session.archived).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      } else {
        const needle = norm(query);
        rows = state.data.sessions
          .filter((session) => !session.archived)
          .filter((session) => !needle || norm(`${session.title} ${session.messages.map((message) => message.content).join(' ')}`).includes(needle))
          .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      }
      const remoteNote = remote?.loading ? '<div class="aiw-empty">Recherche serveur…</div>'
        : remote?.error ? `<div class="aiw-empty">Recherche serveur en échec (${escapeHTML(remote.error)}) — résultats locaux affichés.</div>`
        : remote && remote.sessions.length !== rows.length ? `<div class="aiw-empty">${remote.sessions.length} résultat${remote.sessions.length > 1 ? 's' : ''} côté serveur.</div>` : '';
      const projectMatches = remote && !remote.error && remote.projects?.length
        ? `<div class="aiw-side-heading"><span>${remote.projects.length} projet${remote.projects.length > 1 ? 's' : ''} trouvé${remote.projects.length > 1 ? 's' : ''}</span></div>${projectRows(remote.projects.filter((project) => !project.archived))}`
        : '';
      body.innerHTML = `<div class="aiw-side-heading"><span>${rows.length} session${rows.length > 1 ? 's' : ''}</span><button type="button" class="aiw-link" data-session-new>Nouvelle</button></div>${remoteNote}${sessionRows(rows)}${projectMatches}`;
      return;
    }
    if (state.activeTab === 'projects') {
      const project = activeProject();
      const projects = state.data.projects.filter((entry) => !entry.archived);
      body.innerHTML = `<form class="aiw-inline-form" data-project-create>
          <input name="name" maxlength="80" placeholder="Nom du projet…" aria-label="Nom du nouveau projet" required>
          <button type="submit">Créer</button>
        </form>
        ${project ? `<div class="aiw-project-active"><small>Projet actif</small><strong>${escapeHTML(project.name)}</strong><span>${escapeHTML(project.zone?.label || 'Zone non liée')} · ${project.layers?.length || 0} couche${(project.layers?.length || 0) > 1 ? 's' : ''}</span><div class="aiw-row-actions"><button type="button" data-project-link="${escapeHTML(project.id)}">Lier la zone actuelle</button><button type="button" data-project-archive="${escapeHTML(project.id)}">Archiver</button><button type="button" data-project-delete="${escapeHTML(project.id)}">Supprimer</button></div></div>` : ''}
        <div class="aiw-list">${projects.length ? projectRows(projects) : '<div class="aiw-empty">Créez un projet pour lier une zone, des couches et des sessions.</div>'}</div>`;
      return;
    }
    if (state.activeTab === 'tools') {
      const tools = state.catalog?.tools || [];
      const activeCount = enabledTools().length;
      body.innerHTML = `<div class="aiw-side-heading"><span>${activeCount}/${tools.length} outils actifs</span><button type="button" class="aiw-link" data-tools-all>${activeCount === tools.length ? 'Tout désactiver' : 'Tout activer'}</button></div>
        <div class="aiw-list">${tools.length ? tools.map((tool) => {
          const last = state.toolStates[tool.id];
          const stateLine = last
            ? `<small class="aiw-tool-state ${last.status === 'error' ? 'err' : 'ok'}">${last.status === 'error' ? 'Échec' : 'OK'} · ${escapeHTML(last.message || '')} · ${escapeHTML(fmtDate(last.at))}</small>`
            : '<small class="aiw-tool-state">Aucun appel encore.</small>';
          return `<label class="aiw-check-row"><input type="checkbox" data-tool-toggle="${escapeHTML(tool.id)}" ${isToolEnabled(tool.id) ? 'checked' : ''}><span><strong>${escapeHTML(tool.label)}</strong><small>${escapeHTML(tool.description)}</small>${tool.route ? `<code>${escapeHTML(Array.isArray(tool.route) ? tool.route.join(', ') : tool.route)}</code>` : ''}${stateLine}</span></label>`;
        }).join('') : '<div class="aiw-empty">Catalogue d’outils indisponible.</div>'}</div>`;
      return;
    }
    if (state.activeTab === 'connectors') {
      const native = state.catalog?.connectors || [];
      const mcp = state.catalog?.mcp || [];
      const mcpLayers = state.catalog?.mcpLayers || [];
      body.innerHTML = `<div class="aiw-side-heading"><span>${native.length} natifs · ${mcp.length} MCP · ${mcpLayers.length} couches</span>${state.connectorId ? '<button type="button" class="aiw-link" data-connector-clear>Retirer</button>' : ''}</div>
        <div class="aiw-list">${native.map((connector) => `<article class="aiw-connector-row ${state.connectorId === connector.id ? 'active' : ''}"><div><strong>${escapeHTML(connector.label)}</strong><small>${escapeHTML(connector.theme || 'Connecteur natif')} · ${fmt(connector.points)} points${connector.lines ? ` · ${fmt(connector.lines)} lignes` : ''}</small><code>${escapeHTML(connector.endpoint || connector.source || '')}</code></div><button type="button" data-connector-use="${escapeHTML(connector.id)}">${state.connectorId === connector.id ? 'Actif' : 'Utiliser'}</button></article>`).join('')}
        ${mcp.map((connector) => `<article class="aiw-connector-row ${state.connectorId === connector.id ? 'active' : ''}"><div><strong>${escapeHTML(connector.label)}</strong><small>MCP · ${escapeHTML(connector.transport || 'local')}${connector.transport === 'stdio' || connector.transport === 'http-local' ? ' (non joignable depuis le Worker)' : ''} · ${escapeHTML(connector.endpoint || connector.source || '')}</small></div><button type="button" data-connector-use="${escapeHTML(connector.id)}">${state.connectorId === connector.id ? 'Actif' : 'Utiliser'}</button></article>`).join('')}
        ${!native.length && !mcp.length ? '<div class="aiw-empty">Aucun connecteur catalogué.</div>' : ''}</div>`;
      return;
    }
    if (state.activeTab === 'skills') {
      const skills = state.catalog?.skills || [];
      body.innerHTML = `<div class="aiw-side-heading"><span>${skills.length} skills</span>${state.skillId ? '<button type="button" class="aiw-link" data-skill-clear>Retirer</button>' : ''}</div>
        <div class="aiw-list">${skills.length ? skills.map((skill) => `<article class="aiw-skill-row ${state.skillId === skill.id ? 'active' : ''}"><div><strong>${escapeHTML(skill.name)}</strong><small>${escapeHTML(skill.description || '')}</small><code>${escapeHTML(skill.source || '')}${skill.tool ? ` · exécutable via ${escapeHTML(skill.tool)}` : ''}</code></div><button type="button" data-skill-use="${escapeHTML(skill.id)}">${state.skillId === skill.id ? 'Active' : 'Activer'}</button></article>`).join('') : '<div class="aiw-empty">Aucun skill catalogué.</div>'}</div>`;
      return;
    }
    if (state.activeTab === 'archives') {
      const rows = state.data.sessions.filter((session) => session.archived).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      const projects = state.data.projects.filter((project) => project.archived).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      body.innerHTML = `<div class="aiw-side-heading"><span>${rows.length + projects.length} archive${rows.length + projects.length > 1 ? 's' : ''}</span></div>
        ${projects.length ? `<div class="aiw-side-heading"><span>${projects.length} projet${projects.length > 1 ? 's' : ''} archivé${projects.length > 1 ? 's' : ''}</span></div>${projectRows(projects)}` : ''}
        ${rows.length ? sessionRows(rows) : (!projects.length ? '<div class="aiw-empty">Aucune session ni projet archivé. Utilisez ▣ pour archiver.</div>' : '')}`;
    }
  }

  function onSidebarClick(event) {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.sessionOpen) return selectSession(target.dataset.sessionOpen);
    if (target.dataset.sessionNew !== undefined) return newSession();
    if (target.dataset.sessionArchive) return toggleArchive(target.dataset.sessionArchive);
    if (target.dataset.sessionDelete) return deleteSession(target.dataset.sessionDelete);
    if (target.dataset.projectSelect) return selectProject(target.dataset.projectSelect);
    if (target.dataset.projectLink) return linkProjectZone(target.dataset.projectLink);
    if (target.dataset.projectArchive) return toggleProjectArchive(target.dataset.projectArchive);
    if (target.dataset.projectDelete) return deleteProject(target.dataset.projectDelete);
    if (target.dataset.toolsAll !== undefined) {
      const all = (state.catalog?.tools || []).map((tool) => tool.id);
      state.data.enabledTools = enabledTools().length === all.length ? [] : all;
      persist();
      renderSideBody();
      return;
    }
    if (target.dataset.connectorUse) {
      state.connectorId = state.connectorId === target.dataset.connectorUse ? null : target.dataset.connectorUse;
      renderSideBody();
      renderContextStrip();
      return;
    }
    if (target.dataset.connectorClear !== undefined) {
      state.connectorId = null;
      renderSideBody();
      renderContextStrip();
      return;
    }
    if (target.dataset.skillUse) {
      state.skillId = state.skillId === target.dataset.skillUse ? null : target.dataset.skillUse;
      renderSideBody();
      renderContextStrip();
      return;
    }
    if (target.dataset.skillClear !== undefined) {
      state.skillId = null;
      renderSideBody();
      renderContextStrip();
    }
  }

  function onSidebarChange(event) {
    const checkbox = event.target.closest('[data-tool-toggle]');
    if (!checkbox) return;
    const id = checkbox.dataset.toolToggle;
    const current = new Set(enabledTools());
    if (checkbox.checked) current.add(id);
    else current.delete(id);
    state.data.enabledTools = [...current];
    persist();
  }

  function onSidebarSubmit(event) {
    const form = event.target.closest('[data-project-create]');
    if (!form) return;
    event.preventDefault();
    const name = String(form.elements.name?.value || '').trim().slice(0, 80);
    if (!name) return;
    const context = captureContext();
    const project = {
      id: uid('project'),
      name,
      zone: { label: context.place, bbox: context.bbox, lat: context.camera.lat, lon: context.camera.lon, zoom: context.camera.zoom },
      layers: context.layers || [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.data.projects.unshift(project);
    state.data.activeProjectId = project.id;
    persist();
    renderSideBody();
    renderContextStrip();
  }

  function selectSession(id) {
    if (!state.data.sessions.some((session) => session.id === id)) return;
    state.data.activeSessionId = id;
    persist();
    patchServer('session', id, 'select');
    setSidebar(false);
    renderSidebar();
    renderMessages();
    renderSuggestions();
  }

  function newSession() {
    const session = {
      id: uid('session'),
      title: 'Nouvelle conversation',
      projectId: state.data.activeProjectId || null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      archived: false,
      messages: [],
      context: captureContext(),
    };
    state.data.sessions.unshift(session);
    state.data.activeSessionId = session.id;
    persist();
    setSidebar(false);
    renderSidebar();
    renderMessages();
    renderSuggestions();
    setTimeout(() => $('#aiw-input')?.focus({ preventScroll: true }), 0);
  }

  function toggleArchive(id) {
    const session = state.data.sessions.find((entry) => entry.id === id);
    if (!session) return;
    session.archived = !session.archived;
    session.updatedAt = nowIso();
    if (session.archived && state.data.activeSessionId === id) {
      const next = state.data.sessions
        .filter((entry) => !entry.archived)
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
      state.data.activeSessionId = next?.id || null;
    }
    persist();
    patchServer('session', id, session.archived ? 'archive' : 'restore');
    renderSidebar();
    renderMessages();
    renderContextStrip();
  }

  function deleteSession(id) {
    state.data.sessions = state.data.sessions.filter((session) => session.id !== id);
    if (state.data.activeSessionId === id) state.data.activeSessionId = state.data.sessions.find((session) => !session.archived)?.id || null;
    persist();
    patchServer('session', id, 'delete');
    renderSidebar();
    renderMessages();
    renderContextStrip();
  }

  function toggleProjectArchive(id) {
    const project = state.data.projects.find((entry) => entry.id === id);
    if (!project) return;
    project.archived = !project.archived;
    project.updatedAt = nowIso();
    if (project.archived && state.data.activeProjectId === id) {
      state.data.activeProjectId = state.data.projects.find((entry) => !entry.archived)?.id || null;
    }
    persist();
    patchServer('project', id, project.archived ? 'archive' : 'restore');
    renderSidebar();
    renderContextStrip();
  }

  function selectProject(id) {
    if (!state.data.projects.some((project) => project.id === id)) return;
    state.data.activeProjectId = id;
    const session = activeSession();
    if (session && !session.messages.length) session.projectId = id;
    persist();
    patchServer('project', id, 'select');
    renderSideBody();
    renderContextStrip();
  }

  function linkProjectZone(id) {
    const project = state.data.projects.find((entry) => entry.id === id);
    if (!project) return;
    const context = captureContext();
    project.zone = { label: context.place, bbox: context.bbox, lat: context.camera.lat, lon: context.camera.lon, zoom: context.camera.zoom };
    project.layers = context.layers || [];
    project.updatedAt = nowIso();
    persist();
    renderSideBody();
    renderContextStrip();
    window.toast?.('Zone et couches liées au projet.');
  }

  function deleteProject(id) {
    state.data.projects = state.data.projects.filter((project) => project.id !== id);
    if (state.data.activeProjectId === id) state.data.activeProjectId = state.data.projects.find((project) => !project.archived)?.id || null;
    for (const session of state.data.sessions) if (session.projectId === id) session.projectId = null;
    persist();
    patchServer('project', id, 'delete');
    renderSideBody();
    renderContextStrip();
  }

  /* ---------- Contexte, suggestions, messages ---------- */
  function renderContextStrip() {
    const strip = $('#aiw-context-strip');
    if (!strip) return;
    const context = state.context || captureContext();
    const bbox = Array.isArray(context.bbox) ? context.bbox.map((value) => Number(value).toFixed(4)).join(', ') : '';
    const project = activeProject();
    const skill = (state.catalog?.skills || []).find((entry) => entry.id === state.skillId);
    const connector = [...(state.catalog?.connectors || []), ...(state.catalog?.mcp || [])].find((entry) => entry.id === state.connectorId);
    const chips = [
      `<span class="aiw-chip"><b>Zone</b>${escapeHTML(context.place || 'Vue actuelle')}${bbox ? ` · ${escapeHTML(bbox)}` : ''}</span>`,
      `<span class="aiw-chip"><b>Couche</b>${escapeHTML(context.layer || 'aucune')}</span>`,
      context.selection ? `<span class="aiw-chip"><b>Sélection</b>${escapeHTML(context.selection.name || context.selection.id)}</span>` : '',
      project ? `<span class="aiw-chip"><b>Projet</b>${escapeHTML(project.name)}</span>` : '',
      skill ? `<span class="aiw-chip aiw-chip-active"><b>Skill</b>${escapeHTML(skill.name)}<button type="button" data-clear-skill aria-label="Retirer le skill">×</button></span>` : '',
      connector ? `<span class="aiw-chip aiw-chip-active"><b>Connecteur</b>${escapeHTML(connector.label)}<button type="button" data-clear-connector aria-label="Retirer le connecteur">×</button></span>` : '',
    ].filter(Boolean);
    strip.innerHTML = chips.join('');
    const line = $('#aiw-context-line');
    if (line) line.textContent = `${context.place || 'Vue actuelle'} · ${context.layer ? `couche ${context.layer}` : 'aucune couche active'}${context.selection ? ` · ${context.selection.name}` : ''}`;
  }

  function onContextClick(event) {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.clearSkill !== undefined) {
      state.skillId = null;
      renderContextStrip();
      renderSideBody();
    }
    if (button.dataset.clearConnector !== undefined) {
      state.connectorId = null;
      renderContextStrip();
      renderSideBody();
    }
  }

  function renderSuggestions() {
    const root = $('#aiw-suggestions');
    if (!root) return;
    const suggestions = [
      'Analyse les entreprises de la zone',
      'Quelles sources couvrent cette zone ?',
      'Affiche la couche population',
      'Trajet Lyon -> Grenoble',
      'Référentiel NAF',
      'Lance la simulation ATL-00051',
    ];
    root.innerHTML = suggestions.map((text) => `<button type="button" data-prompt="${escapeHTML(text)}">${escapeHTML(text)}</button>`).join('');
  }

  function renderMessages() {
    const root = $('#aiw-messages');
    if (!root) return;
    const session = activeSession();
    const title = $('#aiw-session-title');
    if (title) title.textContent = session?.title || 'Nouvelle conversation';
    if (!session || !session.messages.length) {
      root.innerHTML = `<div class="aiw-welcome">
        <div class="aiw-welcome-mark" aria-hidden="true">✦</div>
        <h2>Le globe reste le contexte.</h2>
        <p>Posez une question sur la zone vue, une couche, un trajet ou une source. ATLAS IA interroge les routes réelles et peut ramener le globe sur le résultat.</p>
        <div class="aiw-welcome-grid">
          <button type="button" data-prompt="Analyse les entreprises de la zone"><strong>Analyser une zone</strong><small>Flux réels, comptes exacts, blocages chiffrés</small></button>
          <button type="button" data-prompt="Quelles sources couvrent cette zone ?"><strong>Découvrir les sources</strong><small>Services interrogeables autour de la bbox</small></button>
          <button type="button" data-prompt="Affiche la couche population"><strong>Afficher une couche</strong><small>Le globe reste synchronisé avec le chat</small></button>
          <button type="button" data-prompt="Trajet Lyon -> Grenoble"><strong>Calculer un trajet</strong><small>Distance et durée depuis la route réelle</small></button>
        </div>
        <p class="aiw-welcome-note">Sans clé IA, le mode local exécute les mêmes commandes sur les routes ATLAS et le dit clairement.</p>
      </div>`;
      return;
    }
    root.innerHTML = session.messages.map((message) => renderMessage(message)).join('');
    scrollMessages();
  }

  function renderAgentPlan(message) {
    const plan = message?.plan;
    if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) return '';
    const history = Array.isArray(message.planHistory) ? message.planHistory : [];
    const revisions = Math.max(Number(plan.revision) || 1, history.length);
    const objectif = plan.objectif ? `<p class="aiw-plan-objective">${escapeHTML(String(plan.objectif).slice(0, 240))}</p>` : '';
    const raison = plan.reason ? `<small class="aiw-plan-reason">Révision${plan.pass ? ` (passe ${escapeHTML(String(plan.pass))})` : ''} : ${escapeHTML(String(plan.reason).slice(0, 240))}</small>` : '';
    return `<section class="aiw-plan" aria-label="Plan de la mission" data-plan-revision="${escapeHTML(String(plan.revision || 1))}">
      <header><strong>Plan${revisions > 1 ? ' · révisé' : ''}</strong><span>${revisions > 1 ? `${escapeHTML(String(revisions))} versions` : 'mission'}</span></header>
      ${objectif}
      <ol>${plan.steps.slice(0, 5).map((step, index) => `<li data-plan-step="${index + 1}">${escapeHTML(String(step).slice(0, 180))}</li>`).join('')}</ol>
      ${raison}
    </section>`;
  }

  function renderAgentPass(message) {
    const passes = Array.isArray(message?.passes) ? message.passes : [];
    const current = message?.pass || passes[passes.length - 1] || null;
    if (!current || !current.pass) return '';
    const maxPasses = current.maxPasses || message?.agent?.maxPasses || message?.maxPasses || null;
    const phases = { analyse: 'analyse', observation: 'observation', verification: 'vérification', conclusion: 'conclusion' };
    const phase = phases[current.phase] || current.phase || 'analyse';
    const state = message.done === true ? (message.error ? 'arrêtée' : 'terminée') : 'en cours';
    const remaining = Number.isFinite(Number(current.remainingMs)) ? Math.max(0, Math.round(Number(current.remainingMs) / 1000)) : null;
    return `<div class="aiw-pass" role="status" data-pass="${escapeHTML(String(current.pass))}" data-phase="${escapeHTML(current.phase || 'analyse')}">
      <span class="aiw-pass-dot" aria-hidden="true"></span>
      <strong>Passe ${escapeHTML(String(current.pass))}/${escapeHTML(String(maxPasses || '?'))}</strong>
      <span>${escapeHTML(phase)}</span>
      <span class="aiw-pass-state">${escapeHTML(state)}${remaining !== null && message.done !== true ? ` · ${remaining} s restantes` : ''}</span>
    </div>`;
  }

  function renderMessage(message) {
    if (message.role === 'user') {
      return `<article class="aiw-msg aiw-msg-user"><div class="aiw-bubble">${escapeHTML(message.content)}</div></article>`;
    }
    const modeLabel = message.mode === 'key' ? 'IA · clé' : message.mode === 'keyless' ? 'IA · sans clé' : message.mode === 'local' ? 'Mode local' : message.mode === 'error' ? 'Erreur' : 'Réflexion…';
    const cards = Array.isArray(message.cards) ? message.cards : [];
    const fallback = message.fallback ? `<div class="aiw-fallback"><strong>Repli clair</strong><span>${escapeHTML(message.fallback.reason || 'IA indisponible')}</span>${message.fallback.missing?.length ? `<code>clés absentes : ${escapeHTML(message.fallback.missing.join(', '))}</code>` : ''}${message.fallback.attempts?.length ? `<small>${escapeHTML(message.fallback.attempts.map((attempt) => `${attempt.provider}: ${attempt.error || attempt.code}`).join(' · '))}</small>` : ''}</div>` : '';
    const plan = renderAgentPlan(message);
    const pass = renderAgentPass(message);
    const steps = renderToolSteps(message);
    const notice = renderToolsNotice(message);
    const error = renderMessageError(message);
    const waiting = !String(message.content || '').trim() && !message.error && message.done !== true;
    return `<article class="aiw-msg aiw-msg-assistant" data-msg-id="${escapeHTML(message.id)}">
      <div class="aiw-avatar" aria-hidden="true">✦</div>
      <div class="aiw-bubble">
        <div class="aiw-msg-meta"><span class="aiw-mode ${escapeHTML(message.mode || 'pending')}">${escapeHTML(modeLabel)}</span>${message.provider ? `<span>${escapeHTML(message.provider)}</span>` : ''}${message.model ? `<span>${escapeHTML(message.model)}</span>` : ''}</div>
        ${notice}
        ${fallback}
        ${plan}
        ${pass}
        ${steps}
        <div class="aiw-md">${message.content ? renderMarkdown(message.content) : waiting ? '<p class="aiw-typing"><span></span><span></span><span></span></p>' : ''}</div>
        ${error}
        ${cards.length ? `<div class="aiw-cards">${cards.map((card, index) => renderCard(card, index)).join('')}</div>` : ''}
      </div>
    </article>`;
  }

  function toolHumanName(name) {
    const raw = String(name || '').trim();
    if (!raw) return 'outil';
    const human = raw.replace(/^local:/, '').replace(/^atlas_/, '').replace(/[_-]+/g, ' ').trim();
    return human || raw;
  }

  function toolDisplayName(name) {
    const raw = String(name || '').trim();
    const fromCatalog = state.catalog?.tools?.find((tool) => tool && tool.id === raw)?.label;
    const human = toolHumanName(raw);
    return { raw, human, label: fromCatalog || human, key: fromCatalog ? human : raw };
  }

  function summariseToolArgs(args, argsError) {
    if (argsError) return `Arguments invalides : ${argsError}`;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return '';
    return Object.entries(args)
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .slice(0, 6)
      .map(([key, value]) => {
        let text = typeof value === 'object' ? JSON.stringify(value) : String(value);
        if (text.length > 90) text = `${text.slice(0, 87)}…`;
        return `${key}: ${text}`;
      })
      .join(' · ');
  }

  function toolSourceText(source) {
    if (!source) return '';
    if (typeof source === 'string') return source;
    if (typeof source !== 'object') return '';
    const value = source.name || source.label || source.title || source.endpoint || source.path || '';
    return typeof value === 'string' ? value : '';
  }

  function toolStepError(step) {
    const result = step?.result && typeof step.result === 'object' ? step.result : {};
    return step?.error || result.error || result.code || 'Échec de l’outil';
  }

  function renderToolStep(step) {
    const { raw, human, label, key } = toolDisplayName(step.name);
    const failed = step.status === 'error';
    const ok = step.status === 'ok';
    const resultObj = step?.result && typeof step.result === 'object' ? step.result : {};
    const noteSource = failed && (resultObj.transitoire === true || resultObj.code === 'SOURCE_TRANSITOIRE' || resultObj.type === 'transitoire');
    const stateClass = noteSource ? 'warn' : failed ? 'err' : ok ? 'ok' : 'pending';
    const stateLabel = noteSource ? 'Note source' : failed ? 'Échec' : ok ? 'Réussi' : 'En cours…';
    const mark = noteSource ? '~' : failed ? '!' : ok ? '✓' : '…';
    const summary = summariseToolArgs(step.args, step.argsError);
    const error = failed ? String(toolStepError(step)).slice(0, 220) : '';
    const source = toolSourceText(step.source ?? step.result?.source);
    const path = typeof step.path === 'string' ? step.path : (typeof step.result?.path === 'string' ? step.result.path : '');
    const verification = step.verification && typeof step.verification === 'object' ? step.verification : null;
    const verifyOk = verification ? verification.ok !== false : false;
    const verifyText = verification
      ? (verifyOk ? `Vérifié · ${(verification.checks || []).slice(0, 3).join(' · ')}` : `Blocage vérifié · ${(verification.blockers || []).join(' · ') || (verification.checks || []).slice(0, 2).join(' · ')}`)
      : '';
    return `<li class="aiw-tool-step ${stateClass}" data-tool-name="${escapeHTML(raw)}" data-tool-state="${stateClass}"${step.callId ? ` data-tool-call="${escapeHTML(step.callId)}"` : ''}${verification ? ` data-verified="${verifyOk ? 'ok' : 'blocage'}"` : ''}>
      <span class="aiw-tool-mark" aria-hidden="true">${mark}</span>
      <div class="aiw-tool-body">
        <div class="aiw-tool-head"><strong class="aiw-tool-name" title="${escapeHTML(raw)} · ${escapeHTML(human)}">${escapeHTML(label)}</strong><span class="aiw-tool-state">${stateLabel}</span></div>
        <div class="aiw-tool-meta"><code class="aiw-tool-id" title="${escapeHTML(raw)}">${escapeHTML(key)}</code>${summary ? `<span class="aiw-tool-args" title="${escapeHTML(summary)}">${escapeHTML(summary)}</span>` : ''}</div>
        ${error ? `<div class="aiw-tool-error">${escapeHTML(error)}</div>` : ''}
        ${(source || path) ? `<div class="aiw-tool-origin">${source ? `<span class="aiw-tool-source">source · ${escapeHTML(source)}</span>` : ''}${path ? `<code class="aiw-tool-path">${escapeHTML(path)}</code>` : ''}</div>` : ''}
        ${verifyText ? `<div class="aiw-tool-verify ${verifyOk ? 'ok' : 'warn'}">${escapeHTML(verifyText.slice(0, 260))}</div>` : ''}
      </div>
    </li>`;
  }

  function messageToolSteps(message) {
    if (Array.isArray(message.toolSteps) && message.toolSteps.length) return message.toolSteps;
    const tools = Array.isArray(message.tools) ? message.tools : [];
    return tools.map((tool) => ({
      callId: tool.callId || '',
      name: tool.name || '',
      args: tool.args ?? null,
      step: tool.step ?? null,
      result: tool.result || null,
      source: tool.source ?? tool.result?.source ?? null,
      path: tool.path ?? tool.result?.path ?? null,
      status: tool.result?.ok === false || tool.result?.error ? 'error' : 'ok',
    }));
  }

  function renderToolSteps(message) {
    const steps = messageToolSteps(message);
    if (!steps.length) return '';
    const finished = steps.filter((step) => step.status === 'ok' || step.status === 'error').length;
    return `<section class="aiw-tool-steps" aria-label="Étapes d’outils"><header><strong>Outils de l’agent</strong><span>${finished}/${steps.length}</span></header><ol>${steps.map((step) => renderToolStep(step)).join('')}</ol></section>`;
  }

  function renderToolsNotice(message) {
    if (message.toolsSupported !== false) return '';
    const refused = message.toolsRefused;
    const reason = refused && typeof refused === 'object'
      ? [refused.status, refused.error].filter(Boolean).join(' · ')
      : (typeof refused === 'string' ? refused : '');
    return `<div class="aiw-notice" role="status"><strong>Sans outils</strong><span>Ce fournisseur répond sans appels d’outils : aucune couche n’est lue et la carte n’est pas modifiée.</span>${reason ? `<small>${escapeHTML(String(reason).slice(0, 180))}</small>` : ''}</div>`;
  }

  function errorDetails(error) {
    const details = [];
    if (error.status !== undefined && error.status !== null && error.status !== '') details.push(`HTTP ${error.status}`);
    if (error.maxSteps !== undefined && error.maxSteps !== null) {
      details.push(error.steps !== undefined && error.steps !== null
        ? `${error.steps} étape(s) sur ${error.maxSteps} avant la limite`
        : `limite de ${error.maxSteps} tours d’outils`);
    }
    if (error.retryAfterSeconds !== undefined && error.retryAfterSeconds !== null) {
      details.push(`nouvelle tentative dans ${error.retryAfterSeconds} s`);
    }
    return details;
  }

  function renderMessageError(message) {
    const error = message.error;
    if (!error || typeof error !== 'object') return '';
    const code = String(error.code || '').trim();
    const text = String(error.error || 'La réponse de l’agent s’est interrompue.').trim();
    const content = String(message.content || '');
    const repeated = (text && content.includes(text)) || (code && (content.includes(`Erreur (${code})`) || content.includes(code)));
    const details = errorDetails(error);
    return `<div class="aiw-error" role="alert"><strong>Erreur${code ? ` ${escapeHTML(code)}` : ''}</strong>${repeated ? '' : `<span>${escapeHTML(text)}</span>`}${details.length ? `<small>${escapeHTML(details.join(' · '))}</small>` : ''}</div>`;
  }

  function renderCard(card, index) {
    const facts = Array.isArray(card.facts) ? card.facts.filter((fact) => fact && fact.value !== undefined && fact.value !== null && fact.value !== '') : [];
    return `<article class="aiw-card" data-card-index="${index}">
      <header><strong>${escapeHTML(card.title || 'Résultat')}</strong><span>${escapeHTML(card.kind || 'ATLAS')}</span></header>
      ${card.summary ? `<p>${escapeHTML(card.summary)}</p>` : ''}
      ${facts.length ? `<dl>${facts.map((fact) => `<div><dt>${escapeHTML(fact.label)}</dt><dd>${escapeHTML(fact.value)}</dd></div>`).join('')}</dl>` : ''}
      ${card.source ? `<small>${escapeHTML(card.source)}</small>` : ''}
      <div class="aiw-card-actions">
        ${card.globe ? `<button type="button" data-card-action="focus" data-card-index="${index}">Voir sur le globe</button>` : ''}
        ${card.layer ? `<button type="button" data-card-action="layer" data-card-index="${index}">Afficher la couche</button>` : ''}
        ${card.simulation ? `<button type="button" data-card-action="simulation" data-card-index="${index}">Ouvrir la simulation</button>` : ''}
        ${card.simulation?.exports?.csv ? `<a href="${escapeHTML(card.simulation.exports.csv)}" download>Télécharger CSV</a>` : ''}
        ${card.simulation?.exports?.geojson ? `<a href="${escapeHTML(card.simulation.exports.geojson)}" download>Télécharger GeoJSON</a>` : ''}
        ${card.simulation?.exports?.pdf ? `<a href="${escapeHTML(card.simulation.exports.pdf)}" download>Télécharger PDF</a>` : ''}
        ${card.simulation?.exports?.texte ? `<a href="${escapeHTML(card.simulation.exports.texte)}" download>Télécharger le résultat</a>` : ''}
      </div>
    </article>`;
  }

  function scrollMessages() {
    const root = $('#aiw-messages');
    if (root) root.scrollTop = root.scrollHeight;
  }

  function scheduleRender() {
    if (state.renderTimer) return;
    state.renderTimer = setTimeout(() => {
      state.renderTimer = null;
      renderMessages();
    }, reducedMotion() ? 0 : 32);
  }

  function onMessagesClick(event) {
    const copy = event.target.closest('[data-copy-code]');
    if (copy) {
      const code = copy.closest('.aiw-code')?.querySelector('code')?.textContent || '';
      navigator.clipboard?.writeText(code).then(() => window.toast?.('Code copié.')).catch(() => window.toast?.('Copie impossible.'));
      return;
    }
    const prompt = event.target.closest('[data-prompt]');
    if (prompt) {
      sendMessage(prompt.dataset.prompt);
      return;
    }
    const actionButton = event.target.closest('[data-card-action]');
    if (!actionButton) return;
    const messageEl = actionButton.closest('[data-msg-id]');
    const session = activeSession();
    const message = session?.messages.find((entry) => entry.id === messageEl?.dataset.msgId);
    const card = message?.cards?.[Number(actionButton.dataset.cardIndex)];
    if (!card) return;
    if (actionButton.dataset.cardAction === 'focus' && card.globe) applyAction(card.globe, { background: false });
    if (actionButton.dataset.cardAction === 'layer' && card.layer) applyAction(card.layer, { background: false });
    if (actionButton.dataset.cardAction === 'simulation' && card.simulation) {
      // Le panneau Simulation vit sur le globe : on quitte le chat et on ferme
      // les menus latéraux pour qu'il s'ouvre et se cadre immédiatement, sans
      // qu'un clic résiduel n'ouvre un tiroir (ex. « MON MONDE »).
      setSidebar(false);
      document.querySelectorAll('.edge.open').forEach((edge) => {
        edge.classList.remove('open');
        edge.querySelector('.trigger')?.setAttribute('aria-expanded', 'false');
      });
      if (typeof setMode === 'function') setMode('globe');
      const casId = card.simulation.casId;
      if (casId && window.ATLAS_SIMULATION?.runCase) window.ATLAS_SIMULATION.runCase(casId);
      else if (card.simulation.result) window.ATLAS_SIMULATION?.showResult?.(card.simulation.result);
    }
  }

  /* ---------- Actions globe ---------- */
  async function toggleLayer(layerId, on = true) {
    if (!layerId) return false;
    const live = window.ATLAS_LIVE;
    if (live?.toggle) {
      const currentlyOn = Boolean(live.isOn?.(layerId));
      if (currentlyOn !== on) {
        try {
          await live.toggle(layerId, true);
          return true;
        } catch { /* essaie le thème historique */ }
      } else return true;
    }
    if (window.ATLAS_EXPERIENCE?.action) {
      window.ATLAS_EXPERIENCE.action('legacy-layer', { id: layerId });
      return true;
    }
    return false;
  }

  function normalizeAction(action) {
    if (!action || typeof action !== 'object') return null;
    if (action.type === 'map') {
      if (action.action === 'showLayer') return { ...action, type: 'layer' };
      if (action.action === 'frameZone') return { ...action, type: 'focus' };
      if (action.action === 'loadDataset') return { ...action, type: 'dataset' };
      if (action.action === 'dossier') return { ...action, type: 'dossierOverlay' };
      return null;
    }
    return action;
  }

  function actionSignature(rawAction) {
    const action = normalizeAction(rawAction);
    if (!action || typeof action !== 'object') return '';
    const text = (value) => (value === undefined || value === null ? '' : String(value));
    if (action.type === 'layer') return `layer|${text(action.layerId)}|${action.on !== false ? 'on' : 'off'}`;
    if (action.type === 'focus') {
      const bbox = Array.isArray(action.bbox) ? action.bbox.join(',') : action.bbox;
      return `focus|${text(action.lat)}|${text(action.lon)}|${text(action.zoom)}|${text(action.layerId)}|${text(bbox)}`;
    }
    if (action.type === 'dataset') {
      const dataset = action.dataset && typeof action.dataset === 'object' ? action.dataset : {};
      return `dataset|${text(action.layerId || dataset.id)}|${text(dataset.url)}`;
    }
    if (action.type === 'dossierOverlay') {
      if (action.clear) return `dossier-clear|${text(action.label)}`;
      const pts = Array.isArray(action.points) ? action.points.length : 0;
      const com = Array.isArray(action.communes) ? action.communes.length : 0;
      const sim = action.simulation?.active ? `|sim:${text(action.simulation.site?.lat)}:${text(action.simulation.site?.lon)}:${text(action.simulation.label)}` : '';
      return `dossier|${text(action.label)}|${text(action.bbox)}|${pts}|${com}|${text(action.resume || '')}${sim}`;
    }
    return `raw|${JSON.stringify(action)}`;
  }

  function fitRouteZoom(bbox) {
    const parts = (Array.isArray(bbox) ? bbox.join(',') : String(bbox || '')).split(',').map(Number);
    if (parts.length !== 4 || parts.some((entry) => !Number.isFinite(entry))) return 6;
    const [w, s, e, n] = parts;
    const cam = window.ATLAS_LIVE_CAMERA?.();
    const W = Number(cam?.W) || 1440;
    const H = Number(cam?.H) || 900;
    const baseR = Math.min(W * 0.46, H * (W < 750 ? 0.32 : 0.43));
    const midLat = (s + n) / 2;
    const halfLat = Math.max(1e-5, (n - s) * Math.PI / 360);
    const halfLon = Math.max(1e-5, (e - w) * Math.PI / 360 * Math.max(0.2, Math.cos(midLat * Math.PI / 180)));
    const q = Math.max(halfLat, halfLon);
    const R = Math.min(W, H) * 0.38 / q;
    return Math.max(1.4, Math.min(45, R / Math.max(1, baseR)));
  }

  function fitDossierZoom(bbox) {
    const parts = (Array.isArray(bbox) ? bbox.join(',') : String(bbox || '')).split(',').map(Number);
    if (parts.length !== 4 || parts.some((entry) => !Number.isFinite(entry))) return 6;
    const [w, s, e, n] = parts;
    const cam = window.ATLAS_LIVE_CAMERA?.();
    const W = Number(cam?.W) || Number(window.innerWidth) || 1440;
    const H = Number(cam?.H) || Number(window.innerHeight) || 900;
    const compact = W < 750;
    const midLat = (s + n) / 2;
    const halfLat = Math.max(1e-5, (n - s) * Math.PI / 360);
    const halfLon = Math.max(1e-5, (e - w) * Math.PI / 360 * Math.max(0.2, Math.cos(midLat * Math.PI / 180)));
    const reserveTop = compact ? Math.min(245, H * 0.31) : Math.min(170, H * 0.24);
    const reserveBottom = compact ? Math.min(235, H * 0.31) : Math.min(180, H * 0.26);
    const availW = Math.max(140, W - (compact ? 28 : 170));
    const availH = Math.max(160, H - reserveTop - reserveBottom);
    const R = Math.min(availW / (2 * halfLon), availH / (2 * halfLat)) * 0.88;
    const baseR = Number(cam?.baseR) || Math.min(W * 0.46, H * (W < 750 ? 0.32 : 0.43));
    return Math.max(0.65, Math.min(20000, R / Math.max(1, baseR)));
  }

  function routeGlobe(payload, label) {
    if (!payload?.origin || !payload?.destination) return null;
    const origin = { lat: Number(payload.origin.lat), lon: Number(payload.origin.lon), label: payload.origin.label || null };
    const destination = { lat: Number(payload.destination.lat), lon: Number(payload.destination.lon), label: payload.destination.label || null };
    if (![origin.lat, origin.lon, destination.lat, destination.lon].every(Number.isFinite)) return null;
    const geometry = payload.geometry && typeof payload.geometry === 'object' ? payload.geometry : null;
    let w = Math.min(origin.lon, destination.lon), e = Math.max(origin.lon, destination.lon);
    let s = Math.min(origin.lat, destination.lat), n = Math.max(origin.lat, destination.lat);
    const parts = geometry?.type === 'LineString' && Array.isArray(geometry.coordinates)
      ? [geometry.coordinates]
      : geometry?.type === 'MultiLineString' && Array.isArray(geometry.coordinates) ? geometry.coordinates : [];
    for (const part of parts) for (const point of part || []) {
      const lon = Number(point?.[0]), lat = Number(point?.[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      w = Math.min(w, lon); e = Math.max(e, lon); s = Math.min(s, lat); n = Math.max(n, lat);
    }
    const bbox = [w, s, e, n].map((v) => Number(v.toFixed(5)));
    return {
      type: 'focus', lat: Number(((s + n) / 2).toFixed(6)), lon: Number(((w + e) / 2).toFixed(6)),
      zoom: fitRouteZoom(bbox), bbox, label,
      geometry, origin, destination, routeLabel: label,
    };
  }

  function bboxCenter(bbox) {
    const parts = (Array.isArray(bbox) ? bbox.join(',') : String(bbox || '')).split(',').map(Number);
    if (parts.length !== 4 || parts.some((entry) => !Number.isFinite(entry))) return null;
    return { lat: (parts[1] + parts[3]) / 2, lon: (parts[0] + parts[2]) / 2 };
  }

  function waitForCameraRest(maxFrames = 240) {
    const moving = () => Boolean(window.ATLAS_LIVE_CAMERA?.()?.moving);
    if (!moving()) return Promise.resolve();
    return new Promise((resolve) => {
      let frames = 0;
      const check = () => {
        if (!moving() || frames >= maxFrames) { resolve(); return; }
        frames += 1;
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(check);
        else setTimeout(resolve, 200);
      };
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(check);
      else setTimeout(resolve, 200);
    });
  }

  async function applyAction(rawAction, { background = false } = {}) {
    const action = normalizeAction(rawAction);
    if (!action || typeof action !== 'object') return;
    if (action.type === 'layer') {
      const on = action.on !== false;
      const ok = await toggleLayer(action.layerId, on);
      if (ok) window.toast?.(`Couche ${on ? 'affichée' : 'masquée'} : ${action.label || action.layerId}`);
      if (!background) setMode('globe');
      state.context = captureContext();
      renderContextStrip();
      return;
    }
    if (action.type === 'focus') {
      let lat = Number(action.lat);
      let lon = Number(action.lon);
      if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && action.bbox) {
        const center = bboxCenter(action.bbox);
        if (center) { lat = center.lat; lon = center.lon; }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const hasRoute = Boolean(action.geometry || action.origin || action.destination);
      const zoom = hasRoute && action.bbox ? fitRouteZoom(action.bbox) : (Number(action.zoom) > 0 ? Number(action.zoom) : 6);
      if (hasRoute) {
        const route = {
          geometry: action.geometry || null, origin: action.origin || null, destination: action.destination || null,
          coordinates: action.coordinates || null, label: action.routeLabel || action.label || 'Trajet',
        };
        window.ATLAS_EXPERIENCE?.showRoute?.(route);
        // Session rechargée : la géométrie compactée est relue depuis la route réelle.
        if ((!route.geometry || route.geometry.omitted) && action.origin?.label && action.destination?.label) {
          fetch(`/api/atlas/zone-travel?from=${encodeURIComponent(action.origin.label)}&to=${encodeURIComponent(action.destination.label)}`, { headers: { Accept: 'application/json' }, cache: 'no-store' })
            .then((response) => response.ok ? response.json() : null)
            .then((payload) => { if (payload?.ok && payload.geometry) window.ATLAS_EXPERIENCE?.showRoute?.({ ...route, geometry: payload.geometry }); })
            .catch(() => {});
        }
      }
      const moved = window.ATLAS_EXPERIENCE?.focusZone?.({ lat, lon, zoom, label: action.label || 'Zone analysée' });
      if (moved) {
        state.context = captureContext();
        renderContextStrip();
        window.toast?.(`Globe ${background ? 'préparé' : 'centré'} sur ${action.label || 'la zone'}.`);
        waitForCameraRest()
          .then(() => { state.context = captureContext(); renderContextStrip(); })
          .catch(() => {});
      }
      if (action.layerId) {
        const layerId = action.layerId;
        // La couche est chargée après le geste caméra, sur la bbox exacte de
        // l'action (pas la vue élargie) : carte, fiche et chat affichent le
        // même total (même zone, même source).
        const zoneBBox = action.bbox ? String(action.bbox).split(',').map(Number) : null;
        if (zoneBBox && zoneBBox.length === 4 && zoneBBox.every(Number.isFinite)) {
          window.ATLAS_LIVE?.pinFluxBBox?.(layerId, zoneBBox);
        } else {
          window.ATLAS_LIVE?.clearFluxBBox?.(layerId);
        }
        waitForCameraRest()
          .then(() => toggleLayer(layerId, true))
          .then(() => { state.context = captureContext(); renderContextStrip(); })
          .catch(() => {});
      }
      if (!background) setMode('globe');
      return;
    }
    if (action.type === 'dossierOverlay') {
      if (action.clear) {
        window.ATLAS_DOSSIER?.clear?.();
        window.ATLAS_EXPERIENCE?.exitSimulationMode?.();
        window.ATLAS_EXPERIENCE?.clearDossierOverlay?.();
        state.context = captureContext();
        renderContextStrip();
        return;
      }
      const overlay = window.ATLAS_EXPERIENCE?.showDossierOverlay?.(action);
      if (action.ecran) window.ATLAS_DOSSIER?.load?.(action.ecran, action);
      let lat = Number(action.lat), lon = Number(action.lon);
      if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && action.bbox) {
        const center = bboxCenter(action.bbox);
        if (center) { lat = center.lat; lon = center.lon; }
      }
      const zoom = action.bbox ? fitDossierZoom(action.bbox) : (Number(action.zoom) > 0 ? Number(action.zoom) : 6);
      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        window.ATLAS_EXPERIENCE?.focusZone?.({ lat, lon, zoom, label: action.label || 'Dossier métier' });
      }
      if (action.simulation?.active) {
        const entered = window.ATLAS_EXPERIENCE?.enterSimulationMode?.(action.simulation, action);
        if (entered !== false) {
          state.context = captureContext();
          renderContextStrip();
          window.toast?.(`Mode simulation terrain : ${action.simulation.site?.nom || 'site'} — autres couches éteintes`);
          if (!background) setMode('globe');
          return;
        }
      }
      if (overlay !== false) {
        state.context = captureContext();
        renderContextStrip();
        window.toast?.(`Carte du dossier posée : ${action.label || 'dossier métier'}`);
      }
      if (!background) setMode('globe');
      return;
    }
    if (action.type === 'dataset') {
      const dataset = action.dataset && typeof action.dataset === 'object' ? action.dataset : {};
      const layerId = action.layerId || dataset.id;
      if (!layerId) return;
      const url = typeof dataset.url === 'string' ? dataset.url.trim() : '';
      if (url && (url.includes('..') || !/^\/(?:data|atlas|api\/atlas)\//.test(url))) {
        window.toast?.('Jeu refusé : chemin interne attendu.');
        return;
      }
      const label = action.label || dataset.label || layerId;
      window.toast?.(`Chargement de ${label}…`);
      // Après un cadre animé (frameZone), laisse la caméra finir son geste :
      // la lecture WFS se fait alors sur la vraie bbox visible, sans bloquer le fil.
      waitForCameraRest()
        .then(() => { state.context = captureContext(); renderContextStrip(); return toggleLayer(layerId, true); })
        .then((ok) => {
          if (!ok) return;
          const details = [label, toolSourceText(dataset.source), typeof dataset.license === 'string' ? dataset.license : ''].filter(Boolean);
          window.toast?.(`Jeu chargé : ${details.join(' · ')}`);
        })
        .catch(() => {});
      if (!background) setMode('globe');
      state.context = captureContext();
      renderContextStrip();
    }
  }

  async function applyAssistantAction(assistant, rawAction, options = {}) {
    const signature = actionSignature(rawAction);
    if (!signature) return false;
    if (!Array.isArray(assistant.appliedActions)) assistant.appliedActions = [];
    if (assistant.appliedActions.includes(signature)) {
      const existing = Array.isArray(assistant.actions) ? assistant.actions.find((entry) => actionSignature(entry) === signature) : null;
      if (existing && rawAction && typeof rawAction === 'object') {
        if (rawAction.tool && !existing.tool) existing.tool = rawAction.tool;
        if (rawAction.callId && !existing.callId) existing.callId = rawAction.callId;
      }
      return false;
    }
    assistant.appliedActions.push(signature);
    if (!Array.isArray(assistant.actions)) assistant.actions = [];
    assistant.actions.push(rawAction);
    try {
      await applyAction(rawAction, options);
    } catch { /* une action carte ne doit pas couper la réponse du chat */ }
    return true;
  }

  /* ---------- Étape 87 : dossier instantané progressif ---------- */
  function initierConstructibiliteProgressive(ecran, data) {
    const dims = {};
    for (const d of data?.dimensions || []) {
      dims[d.id] = {
        id: d.id, etat: d.etat || 'en_cours', debutMs: Date.now(),
        source: d.id === 'commune' ? 'commune publiée / geo.api' : null,
        date: data?.couverture?.date || (data?.heure || '').slice(0, 10) || null,
        cache: d.cache || data?.cacheDimensions?.[d.id] || null, resume: d.resume || null,
      };
    }
    ecran.constructibilite = {
      ok: true, enCours: true, progression: true,
      commune: data?.commune || {}, parcelles: data?.parcelles || null, seuil: data?.seuil,
      couverture: data?.couverture || ecran.couverture || null,
      cacheDimensions: data?.cacheDimensions || {}, dimensions: dims,
      premierEcranMs: data?.premierEcranMs ?? null, cacheVersion: data?.cacheVersion || null,
      cacheTtlMs: data?.ttlMs || null, date: (data?.heure || '').slice(0, 10) || null,
    };
  }
  function majConstructibiliteProgressive(ecran, evenement, data) {
    if (!ecran) return;
    if (evenement === 'coeur') {
      initierConstructibiliteProgressive(ecran, data);
      if (data?.couverture) ecran.couverture = data.couverture;
      return;
    }
    let cb = ecran.constructibilite;
    if (evenement === 'final') {
      if (!cb) cb = { ok: true, dimensions: {}, cacheDimensions: {} };
      const dims = { ...(cb.dimensions || {}) };
      for (const [id, d] of Object.entries(dims)) {
        const info = data?.cacheDimensions?.[id] || d.cache || null;
        dims[id] = { ...d, etat: d.etat === 'en_cours' ? 'ok' : d.etat, cache: info, date: d.date || data?.date || null };
      }
      for (const [id, info] of Object.entries(data?.cacheDimensions || {})) {
        if (!dims[id]) dims[id] = { id, etat: 'ok', cache: info, debutMs: Date.now() };
        else dims[id] = { ...dims[id], cache: info };
      }
      ecran.constructibilite = { ...data, dimensions: dims, enCours: false, progression: false };
      if (data?.couverture) ecran.couverture = data.couverture;
      return;
    }
    if (!cb) return;
    if (evenement === 'erreur') {
      const dims = { ...(cb.dimensions || {}) };
      for (const [id, d] of Object.entries(dims)) if (d.etat === 'en_cours') dims[id] = { ...d, etat: 'erreur', raison: data?.raison || 'erreur', date: data?.date || cb.date || null };
      cb.dimensions = dims;
      cb.enCours = false;
      cb.erreur = data?.raison || 'erreur';
      return;
    }
    if (evenement !== 'dimension' || !data?.id) return;
    const id = data.id;
    const prev = cb.dimensions?.[id] || { id, debutMs: Date.now() };
    const next = { ...prev, ...data, debutMs: prev.debutMs || Date.now(), recuMs: Date.now() };
    if (data.cache) next.cache = data.cache;
    cb.dimensions = { ...(cb.dimensions || {}), [id]: next };
    if (data.cache) cb.cacheDimensions = { ...(cb.cacheDimensions || {}), [id]: data.cache };
    if (id === 'commune') {
      if (data.commune) cb.commune = { ...(cb.commune || {}), ...data.commune };
      if (data.couverture) { cb.couverture = data.couverture; ecran.couverture = data.couverture; }
    }
    if (id === 'parcellaire' && data.parcelles) cb.parcelles = data.parcelles;
    if (id === 'zonage' && data.zones) cb.zones = { ...(cb.zones || {}), ...data.zones };
    if (id === 'ppr' && data.ppr) cb.ppr = { ...(cb.ppr || {}), ...data.ppr, source: data.source || data.ppr.source || cb.ppr?.source, date: data.date || data.ppr.date || cb.ppr?.date };
    if (id === 'monuments') cb.monuments = { etat: data.etat, source: data.source || null, date: data.date || null, sourceSujet: data.source || null, sources: data.sources || [], raison: data.raison || null };
    if (id === 'sites') {
      if (data.sites) cb.sites = { ...(cb.sites || {}), ...data.sites };
      cb.sitesEtat = { etat: data.etat, source: data.source || null, date: data.date || null, raison: data.raison || null, sources: data.sources || [] };
    }
    if (id === 'verdicts') {
      if (data.verdicts) cb.verdicts = data.verdicts;
      if (data.classement) cb.classement = data.classement;
      if ('changement' in data) cb.changement = data.changement;
      if (typeof data.contraintes === 'number') cb._nbContraintes = data.contraintes;
    }
    if (id === 'budget') {
      if (typeof data.sousRequetes === 'number') cb.sousRequetes = data.sousRequetes;
      cb.comptes = { ...(cb.comptes || {}), plafond: data.plafond ?? cb.comptes?.plafond ?? 10, utilises: data.sousRequetes ?? cb.comptes?.utilises };
    }
    cb.enCours = Object.values(cb.dimensions || {}).some((d) => d.etat === 'en_cours');
  }
  async function lireFluxProgression(response, onEvent) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        let eventName = 'message';
        const dataLines = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length) {
          try { onEvent(eventName, JSON.parse(dataLines.join('\n'))); } catch { /* trame incomplète */ }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
  }

  /* ---------- Envoi et streaming ---------- */
  function setSending(sending) {
    const send = $('#aiw-send');
    const stop = $('#aiw-stop');
    if (send) send.hidden = sending;
    if (stop) stop.hidden = !sending;
    const input = $('#aiw-input');
    if (input) input.disabled = false;
  }

  async function sendMessage(raw) {
    const content = String(raw || '').trim();
    if (!content || state.streaming) return;
    const input = $('#aiw-input');
    if (input) {
      input.value = '';
      input.style.height = 'auto';
    }
    const session = ensureSession();
    const history = session.messages
      .filter((message) => message.role === 'user' || (message.role === 'assistant' && message.content))
      .map((message) => ({ role: message.role, content: message.content }));
    const userMessage = { id: uid('msg'), role: 'user', content, createdAt: nowIso() };
    session.messages.push(userMessage);
    if (!session.title || session.title === 'Nouvelle conversation') session.title = content.slice(0, 64);
    session.updatedAt = nowIso();
    const assistant = {
      id: uid('msg'), role: 'assistant', content: '', mode: 'pending', tools: [], toolSteps: [], cards: [], actions: [], appliedActions: [],
      plan: null, planHistory: [],
      // Retour visuel immédiat dès l'envoi, avant même le premier événement SSE.
      pass: { pass: 1, maxPasses: 12, phase: 'analyse' },
      passes: [{ pass: 1, maxPasses: 12, phase: 'analyse' }],
      verifications: [], agent: null,
      createdAt: nowIso(),
    };
    session.messages.push(assistant);
    state.context = captureContext();
    persist();
    renderMessages();
    renderSidebar();
    scrollMessages();
    const controller = new AbortController();
    state.streaming = { controller, assistant, session };
    setSending(true);
    const payload = {
      messages: [...history, { role: 'user', content }].slice(-24),
      context: contextPayload(),
      enabledTools: enabledTools(),
      skill: state.skillId,
      connector: state.connectorId,
    };
    let failed = null;
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    try {
      const fetcher = window.ATLAS_RESILIENCE?.fetchResilient || fetch;
      const response = await fetcher('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }, { tries: 2, delayMs: 300 });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || !type.includes('text/event-stream')) {
        const errorPayload = await response.json().catch(() => null);
        throw Object.assign(new Error(errorPayload?.error || `HTTP ${response.status}`), {
          code: errorPayload?.code || 'AI_UNAVAILABLE',
          missing: errorPayload?.missing || [],
          attempts: errorPayload?.attempts || [],
          status: response.status,
        });
      }
      await readSse(response, assistant);
      // Passe 2 côté client : l'équipe d'agents s'exécute dans une invocation Worker séparée
      // (budget neuf), puis le chronomètre du tour complet est écrit dans la réponse.
      if (assistant.dossierSuite && !controller.signal.aborted) {
        const suitePayload = assistant.dossierSuite;
        delete assistant.dossierSuite;
        try {
          const tEquipe = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          const suiteResponse = await fetcher('/api/ai/dossier-suite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
            body: JSON.stringify(suitePayload),
            signal: controller.signal,
          }, { tries: 2, delayMs: 300 });
          const suiteType = suiteResponse.headers.get('content-type') || '';
          if (suiteResponse.ok && suiteType.includes('text/event-stream')) {
            assistant.done = false;
            await readSse(suiteResponse, assistant);
            if (assistant.dossierContexte) { suitePayload.dossier = assistant.dossierContexte; delete assistant.dossierContexte; }
            assistant.equipeMsClient = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - tEquipe);
          } else {
            const ep = await suiteResponse.json().catch(() => null);
            assistant.content += `\n\n_Équipe d’agents indisponible (${ep?.error || `HTTP ${suiteResponse.status}`}) : aucun chiffre inventé._`;
          }
        } catch (error) {
          if (error?.name === 'AbortError') assistant.content += '\n\n_Équipe d’agents interrompue._';
          else assistant.content += `\n\n_Équipe d’agents indisponible (${String(error?.message || error).slice(0, 100)}) : aucun chiffre inventé._`;
        }
        // Passe 3 côté client : contexte décisif (6 spécialistes + 50 000 scénarios locaux) dans une
        // invocation Worker séparée (budget neuf, ≤ 8 sous-requêtes), puis fusion dans l'écran du dossier.
        if (suitePayload?.dossier && !controller.signal.aborted) {
          const tCtx = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          try {
            const ctxResponse = await fetcher('/api/ai/contexte-decisif', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify({ question: suitePayload.question || '', dossier: suitePayload.dossier }),
              signal: controller.signal,
            }, { tries: 1, delayMs: 200 });
            if (ctxResponse.ok) {
              const ctxData = await ctxResponse.json();
              if (ctxData?.ok !== false) {
                if (ctxData.texte) assistant.content += `\n\n${ctxData.texte}`;
                const acts = Array.isArray(assistant.actions) ? assistant.actions : [];
                const last = [...acts].reverse().find((a) => a && a.ecran);
                if (last && ctxData.contexte) {
                  last.ecran.contexte = ctxData.contexte;
                  last.ecran.scenariosMasse = ctxData.scenariosMasse || null;
                  last.ecran.indicateurs = [...(last.ecran.indicateurs || []), ...(ctxData.indicateurs || [])];
                  last.ecran.film = [...(last.ecran.film || []), ...(ctxData.film || [])];
                  last.ecran.comptesContexte = ctxData.comptes || null;
                  last.ecran.contexteNote = ctxData.note || null;
                  window.ATLAS_DOSSIER?.load?.(last.ecran, last);
                }
                assistant.contexteMsClient = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - tCtx);
                assistant.contexteNote = ctxData.note || null;
              }
            }
          } catch (error) {
            if (error?.name !== 'AbortError') assistant.content += `\n\n_Contexte décisif indisponible (${String(error?.message || error).slice(0, 100)}) : aucun fait inventé._`;
          }
        }
        // Passe 4 côté client : constructibilité parcellaire en flux progressif (coeur puis dimensions),
        // chaque événement pose l'écran ; le dossier final est fusionné à la fin.
        if (suitePayload?.dossier && !controller.signal.aborted) {
          const tCons = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          try {
            const consResponse = await fetcher('/api/ai/constructibilite', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
              body: JSON.stringify({ question: suitePayload.question || '', dossier: suitePayload.dossier, stream: true }),
              signal: controller.signal,
            }, { tries: 1, delayMs: 200 });
            if (consResponse.ok) {
              const acts = Array.isArray(assistant.actions) ? assistant.actions : [];
              const last = [...acts].reverse().find((a) => a && a.ecran);
              let consData = null;
              const ct = consResponse.headers.get('content-type') || '';
              if (ct.includes('text/event-stream')) {
                await lireFluxProgression(consResponse, (ev, data) => {
                  if (ev === 'final') consData = data;
                  if (last?.ecran) {
                    majConstructibiliteProgressive(last.ecran, ev, data);
                    if (ev === 'coeur' && data?.couverture) last.ecran.couverture = data.couverture;
                    window.ATLAS_DOSSIER?.load?.(last.ecran, last);
                  }
                });
                if (!consData) throw new Error('flux de constructibilité interrompu avant le dossier final');
              } else {
                consData = await consResponse.json();
              }
              if (consData?.ok !== false) {
                if (consData.texte) assistant.content += `\n\n${consData.texte}`;
                if (last) {
                  majConstructibiliteProgressive(last.ecran, 'final', consData);
                  last.ecran.constructibilite = { ...(last.ecran.constructibilite || {}), ...consData, enCours: false, progression: false };
                  last.ecran.film = [...(last.ecran.film || []), ...((consData.film || []).map((f) => ({ titre: `${f.etape} — ${f.fait}`, tour: 'Constructibilité', agent: 'Constructibilité parcellaire' })))];
                  last.ecran.comptesConstructibilite = consData.comptes || null;
                  window.ATLAS_DOSSIER?.load?.(last.ecran, last);
                }
                assistant.constructibiliteMsClient = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - tCons);
              }
            }
          } catch (error) {
            if (error?.name !== 'AbortError') {
              const acts = Array.isArray(assistant.actions) ? assistant.actions : [];
              const last = [...acts].reverse().find((a) => a && a.ecran);
              if (last?.ecran) {
                majConstructibiliteProgressive(last.ecran, 'erreur', { raison: String(error?.message || error).slice(0, 100), date: new Date().toISOString().slice(0, 10) });
                window.ATLAS_DOSSIER?.load?.(last.ecran, last);
              }
              assistant.content += `\n\n_Constructibilité parcellaire indisponible (${String(error?.message || error).slice(0, 100)}) : aucun chiffre inventé._`;
            }
          }
        }
        const fullMs = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
        assistant.tourMs = fullMs;
        assistant.tourDetail = { moteurMs: assistant.moteurMs ?? null, equipeMs: assistant.equipeMs ?? assistant.equipeMsClient ?? null, contexteMs: assistant.contexteMsClient ?? null, constructibiliteMs: assistant.constructibiliteMsClient ?? null };
        const detail = [assistant.tourDetail.moteurMs != null ? `moteur ${(assistant.tourDetail.moteurMs / 1000).toFixed(2)} s` : null, assistant.tourDetail.equipeMs != null ? `équipe ${(assistant.tourDetail.equipeMs / 1000).toFixed(2)} s` : null, assistant.tourDetail.contexteMs != null ? `contexte ${(assistant.tourDetail.contexteMs / 1000).toFixed(2)} s` : null, assistant.tourDetail.constructibiliteMs != null ? `constructibilité ${(assistant.tourDetail.constructibiliteMs / 1000).toFixed(2)} s` : null].filter(Boolean).join(' + ');
        assistant.content += `\n\n_⏱ Tour complet (envoi → texte affiché) : ${(fullMs / 1000).toFixed(2)} s${detail ? ` — ${detail}` : ''}._`;
        scheduleRender();
      }
      // Flux coupé sans conclusion ni erreur (hébergeur) et sans texte encore
      // affiché : on relance une seule fois, sans laisser une réponse vide.
      if (!assistant.done && !assistant.error && !String(assistant.content || '').trim()) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        const replay = await fetcher('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }, { tries: 2, delayMs: 300 });
        const replayType = replay.headers.get('content-type') || '';
        if (replay.ok && replayType.includes('text/event-stream')) {
          assistant.pass = { pass: 1, maxPasses: 12, phase: 'analyse' };
          assistant.passes = [{ pass: 1, maxPasses: 12, phase: 'analyse' }];
          assistant.plan = null;
          assistant.planHistory = [];
          assistant.toolSteps = [];
          assistant.tools = [];
          assistant.cards = [];
          assistant.verifications = [];
          scheduleRender();
          await readSse(replay, assistant);
        }
      }
    } catch (error) {
      if (error?.name === 'AbortError') {
        assistant.content += assistant.content ? '\n\n*(Réponse interrompue.)*' : '*(Réponse interrompue.)*';
        assistant.mode = assistant.mode === 'pending' ? 'local' : assistant.mode;
      } else {
        failed = error;
      }
    }
    if (failed) {
      assistant.mode = 'local';
      assistant.fallback = {
        reason: failed.message || 'IA indisponible',
        missing: failed.missing || [],
        attempts: failed.attempts || [],
      };
      const local = await localAnswer(content, contextPayload());
      assistant.content = local.content;
      assistant.cards = local.cards || [];
      assistant.tools = local.tools || [];
      assistant.toolSteps = [];
      assistant.actions = [];
      assistant.appliedActions = [];
      assistant.plan = null;
      assistant.planHistory = [];
      assistant.pass = null;
      assistant.passes = [];
      assistant.verifications = [];
      for (const tool of assistant.tools) noteToolState(tool?.name, tool?.result);
      for (const action of local.actions || []) await applyAssistantAction(assistant, action, { background: true });
    }
    if (assistant.mode === 'pending') assistant.mode = assistant.error ? 'error' : 'local';
    state.streaming = null;
    setSending(false);
    session.updatedAt = nowIso();
    persist();
    renderMessages();
    renderSidebar();
    scrollMessages();
  }

  async function readSse(response, assistant) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName = 'message';
    let dataLines = [];
    const dispatch = async () => {
      if (!dataLines.length) return;
      let data = null;
      try { data = JSON.parse(dataLines.join('\n')); } catch { data = null; }
      dataLines = [];
      if (!data) return;
      if (eventName === 'meta') {
        assistant.mode = data.keyless ? 'keyless' : 'key';
        assistant.provider = data.label || data.provider || '';
        assistant.model = data.model || '';
        if (typeof data.toolsSupported === 'boolean') assistant.toolsSupported = data.toolsSupported;
        if (data.toolsRefused) assistant.toolsRefused = data.toolsRefused;
        if (data.agent && typeof data.agent === 'object') assistant.agent = data.agent;
        else if (data.maxPasses || data.maxMs) assistant.agent = { maxPasses: data.maxPasses ?? null, maxMs: data.maxMs ?? null };
        updateBadge();
        scheduleRender();
      } else if (eventName === 'pass') {
        assistant.pass = data && typeof data === 'object' ? data : null;
        assistant.passes = Array.isArray(assistant.passes) ? assistant.passes : [];
        const index = data?.pass ? assistant.passes.findIndex((entry) => entry.pass === data.pass) : -1;
        if (index >= 0) assistant.passes[index] = data;
        else if (data?.pass) assistant.passes.push(data);
        scheduleRender();
      } else if (eventName === 'progress') {
        assistant.progress = data && typeof data === 'object' ? data : null;
        scheduleRender();
      } else if (eventName === 'plan') {
        if (Array.isArray(data?.steps) && data.steps.length) {
          assistant.plan = {
            revision: data.revision || 1, objectif: data.objectif || '', steps: data.steps.slice(0, 5),
            reason: data.reason || null, pass: data.pass ?? assistant.pass?.pass ?? null, updatedAt: nowIso(),
          };
          assistant.planHistory = Array.isArray(assistant.planHistory) ? assistant.planHistory : [];
          assistant.planHistory = [...assistant.planHistory.filter((entry) => entry.revision !== assistant.plan.revision), assistant.plan].slice(-8);
        }
        scheduleRender();
      } else if (eventName === 'verification') {
        assistant.verifications = Array.isArray(assistant.verifications) ? assistant.verifications : [];
        assistant.verifications = [...assistant.verifications, data].slice(-24);
        assistant.toolSteps = Array.isArray(assistant.toolSteps) ? assistant.toolSteps : [];
        const callId = data?.callId || '';
        const step = callId ? assistant.toolSteps.find((entry) => entry.callId === callId) : assistant.toolSteps.find((entry) => entry.name === data?.name);
        if (step) step.verification = data;
        scheduleRender();
      } else if (eventName === 'tool_call') {
        assistant.toolSteps = Array.isArray(assistant.toolSteps) ? assistant.toolSteps : [];
        const callId = data.callId || '';
        const current = callId ? assistant.toolSteps.find((step) => step.callId === callId) : null;
        const next = {
          callId, name: data.name || '', args: data.args ?? null, step: data.step ?? null,
          argsError: data.argsError || null, status: 'pending', result: null, source: null, path: null,
        };
        if (current) Object.assign(current, next);
        else assistant.toolSteps.push(next);
        scheduleRender();
      } else if (eventName === 'tool') {
        assistant.tools.push(data);
        assistant.toolSteps = Array.isArray(assistant.toolSteps) ? assistant.toolSteps : [];
        const callId = data.callId || '';
        let step = callId ? assistant.toolSteps.find((entry) => entry.callId === callId) : null;
        if (!step) {
          step = assistant.toolSteps.find((entry) => entry.status === 'pending' && entry.name === data.name && (entry.step === null || entry.step === undefined || data.step === null || data.step === undefined || entry.step === data.step));
        }
        if (!step) {
          step = { callId, name: data.name || '', args: data.args ?? null, step: data.step ?? null, argsError: null };
          assistant.toolSteps.push(step);
        }
        step.name = data.name || step.name;
        if (data.args !== undefined && data.args !== null) step.args = data.args;
        step.step = data.step ?? step.step;
        step.callId = data.callId || step.callId;
        step.result = data.result || {};
        step.source = data.source ?? data.result?.source ?? null;
        step.path = data.path ?? data.result?.path ?? null;
        const linkedVerification = (Array.isArray(assistant.verifications) ? assistant.verifications : []).find((entry) => data.callId && entry.callId === data.callId);
        if (linkedVerification) step.verification = linkedVerification;
        const failed = step.result.ok === false || Boolean(step.result.error);
        step.status = failed ? 'error' : 'ok';
        if (failed) step.error = step.result.error || step.result.code || 'Échec de l’outil';
        noteToolState(data.name, data.result);
        const card = cardFromTool(data);
        if (card) assistant.cards.push(card);
        if (data.result?.action) await applyAssistantAction(assistant, data.result.action, { background: true });
        scheduleRender();
      } else if (eventName === 'dossierAmorce') {
        const c = data?.commune || {};
        const ecran = {
          nom: c.nom || c.code || '', code: c.code || '', question: data?.question || '',
          scenario: 'investissement', scenarioLabel: 'Investissement — 3 tours',
          lieu: data?.lieu || [], consult: data?.date || new Date().toISOString().slice(0, 10),
          tours: 3, indicateurs: [], film: [], constructibilite: null, investissement: null,
          couverture: data?.couverture || null, provisoire: true,
        };
        assistant.ecranProvisoire = ecran;
        window.ATLAS_DOSSIER?.load?.(ecran, { type: 'map', action: 'dossier', label: `Dossier — ${ecran.nom}` });
        scheduleRender();
      } else if (eventName === 'constructibilite') {
        const ecran = assistant.ecranProvisoire;
        if (ecran) {
          majConstructibiliteProgressive(ecran, data?.evenement, data?.data);
          if (data?.evenement === 'coeur' && data.data?.couverture) ecran.couverture = data.data.couverture;
          window.ATLAS_DOSSIER?.load?.(ecran, { type: 'map', action: 'dossier', label: `Dossier — ${ecran.nom}` });
          scheduleRender();
        }
      } else if (eventName === 'action') {
        assistant.ecranProvisoire = null;
        await applyAssistantAction(assistant, data, { background: true });
        scheduleRender();
      } else if (eventName === 'delta') {
        assistant.content += String(data.text || '');
        scheduleRender();
      } else if (eventName === 'dossierContexte') {
        if (assistant.dossierSuite && data?.dossier) assistant.dossierSuite.dossier = data.dossier;
        else assistant.dossierContexte = data?.dossier || null;
      } else if (eventName === 'dossierCarte') {
        if (window.ATLAS_POSER_CARTE_DOSSIER) window.ATLAS_POSER_CARTE_DOSSIER(data);
        else window.__atlasCarteEnAttente = data;
      } else if (eventName === 'dossierSuite') {
        assistant.dossierSuite = data;
      } else if (eventName === 'error') {
        assistant.error = {
          code: data.code || 'AI_ERROR',
          error: data.error || 'La réponse de l’agent s’est interrompue.',
          ...(data.status !== undefined && data.status !== null ? { status: data.status } : {}),
          ...(data.retryAfterSeconds !== undefined && data.retryAfterSeconds !== null ? { retryAfterSeconds: data.retryAfterSeconds } : {}),
          ...(data.steps !== undefined && data.steps !== null ? { steps: data.steps } : {}),
          ...(data.maxSteps !== undefined && data.maxSteps !== null ? { maxSteps: data.maxSteps } : {}),
          ...(data.maxPasses !== undefined && data.maxPasses !== null ? { maxPasses: data.maxPasses } : {}),
        };
        if (assistant.mode === 'pending') assistant.mode = 'error';
        scheduleRender();
      } else if (eventName === 'done') {
        assistant.mode = data.mode || assistant.mode;
        assistant.done = true;
        if (typeof data.toolsSupported === 'boolean') assistant.toolsSupported = data.toolsSupported;
        if (data.toolsRefused) assistant.toolsRefused = data.toolsRefused;
        if (data.passes !== undefined && data.passes !== null) assistant.passesCount = data.passes;
        if (data.dossierMetier && data.dossierPasse === 2) assistant.equipeMs = data.ms;
        else if (data.dossierMetier && data.ms != null) assistant.moteurMs = data.ms;
        if (data.maxPasses !== undefined && data.maxPasses !== null) {
          assistant.agent = { ...(assistant.agent || {}), maxPasses: data.maxPasses, ...(data.maxMs !== undefined && data.maxMs !== null ? { maxMs: data.maxMs } : {}) };
        }
        if (data.plan && Array.isArray(data.plan.steps) && !assistant.plan) {
          assistant.plan = { ...data.plan, updatedAt: nowIso() };
          assistant.planHistory = [assistant.plan];
        }
        if (data.ok === false) {
          const previous = assistant.error && typeof assistant.error === 'object' ? assistant.error : {};
          const status = previous.status ?? data.status;
          const retryAfterSeconds = previous.retryAfterSeconds ?? data.retryAfterSeconds;
          const steps = previous.steps ?? data.steps;
          const maxSteps = previous.maxSteps ?? data.maxSteps;
          const maxPasses = previous.maxPasses ?? data.maxPasses;
          assistant.error = {
            code: previous.code || data.code || 'AI_ERROR',
            error: previous.error || data.error || 'La réponse de l’agent s’est terminée en erreur.',
            ...(status !== undefined && status !== null ? { status } : {}),
            ...(retryAfterSeconds !== undefined && retryAfterSeconds !== null ? { retryAfterSeconds } : {}),
            ...(steps !== undefined && steps !== null ? { steps } : {}),
            ...(maxSteps !== undefined && maxSteps !== null ? { maxSteps } : {}),
            ...(maxPasses !== undefined && maxPasses !== null ? { maxPasses } : {}),
          };
          if (assistant.mode === 'pending' || assistant.mode === 'error' || !assistant.mode) assistant.mode = 'error';
        }
        scheduleRender();
      } else if (eventName === 'fallback') {
        throw Object.assign(new Error(data.error || 'IA indisponible'), {
          code: data.code || 'AI_UNAVAILABLE', missing: data.missing || [], attempts: data.attempts || [],
        });
      }
    };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        eventName = 'message';
        dataLines = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        await dispatch();
        boundary = buffer.indexOf('\n\n');
      }
    }
  }

  /* ---------- Cartes issues des outils réels ---------- */
  function noteToolState(name, result) {
    const raw = String(name || '').trim();
    if (!raw) return;
    const mapped = raw.startsWith('local:') ? raw.replace(/^local:/, 'atlas_').replace(/-/g, '_') : raw;
    const ok = result?.ok !== false && !result?.error;
    const detail = ok
      ? (result?.label || result?.route || result?.tool || result?.server || result?.message || 'résultat reçu')
      : (result?.error || result?.code || 'échec');
    state.toolStates[mapped] = { status: ok ? 'ok' : 'error', message: String(detail).slice(0, 140), at: nowIso() };
    if (state.activeTab === 'tools') renderSideBody();
  }

  function cardFromTool(tool) {
    const result = tool?.result || {};
    const name = tool?.name || '';
    if (result.ok === false) {
      return {
        kind: 'blocage',
        title: `${name.replace(/^atlas_/, '').replace(/_/g, ' ')} · échec`,
        summary: result.error || 'Outil en échec',
        facts: [
          result.status ? { label: 'Statut', value: String(result.status) } : null,
          result.blocked?.objectsRead !== undefined ? { label: 'Objets lus', value: fmt(result.blocked.objectsRead) } : null,
          result.blocked?.pages !== undefined ? { label: 'Pages', value: fmt(result.blocked.pages) } : null,
        ].filter(Boolean),
      };
    }
    if (name === 'atlas_zone_flux' || name === 'atlas_wfs_zone') {
      const facts = [
        { label: 'Objets', value: fmt(result.objects) },
        { label: 'Lus', value: fmt(result.objectsRead) },
        { label: 'Pages', value: fmt(result.pages) },
        { label: 'Source', value: result.source?.name || result.source || '—' },
        { label: 'Licence', value: result.source?.license || '—' },
      ];
      if (result.blocked) facts.push({ label: 'Blocage', value: `${result.blocked.reason || 'blocage'} · ${fmt(result.blocked.objectsRead)} lus · ${fmt(result.blocked.pages)} pages` });
      return {
        kind: 'zone',
        title: result.label || result.layer || 'Flux par zone',
        summary: `${fmt(result.objects)} ${result.unit || 'objets'} · ${fmt(result.placed ?? result.objects)} placés`,
        facts,
        source: result.source?.endpoint || '',
        globe: result.globe || null,
        layer: result.layerId ? { type: 'layer', layerId: result.layerId, on: true } : null,
      };
    }
    if (name === 'atlas_zone_sources') {
      return {
        kind: 'sources',
        title: `Sources · ${result.country?.label || result.country?.id || result.country || 'zone'}`,
        summary: `${fmt(result.counts?.sources ?? result.sources?.length)} source(s) interrogeable(s)`,
        facts: [
          { label: 'Sondées', value: fmt(result.counts?.probes) },
          { label: 'Couches', value: fmt(result.counts?.layers) },
          { label: 'Blocages', value: fmt(result.counts?.blocked ?? result.blocked?.length) },
        ],
        source: result.sources?.[0]?.endpoint || '',
      };
    }
    if (name === 'atlas_zone_travel') {
      const routeLabel = [result.origin?.label, result.destination?.label].filter(Boolean).join(' → ') || null;
      const globe = result.globe ? { ...result.globe, ...(routeLabel ? { routeLabel } : {}) } : null;
      return {
        kind: 'trajet',
        title: 'Trajet réel',
        summary: `${fmt(result.distance, 1)} ${result.distanceUnit || ''} · ${fmt(result.duration, 0)} ${result.timeUnit || ''}`.trim(),
        facts: [
          { label: 'Départ', value: result.origin?.label || (result.origin ? `${result.origin.lat}, ${result.origin.lon}` : '—') },
          { label: 'Arrivée', value: result.destination?.label || (result.destination ? `${result.destination.lat}, ${result.destination.lon}` : '—') },
          { label: 'Source', value: result.source?.name || '—' },
        ],
        source: result.source?.endpoint || '',
        globe,
      };
    }
    if (name === 'atlas_zone_referentials') {
      return {
        kind: 'référentiel',
        title: `Référentiel ${result.name || ''}`.trim(),
        summary: `${fmt(result.count)} catégories`,
        facts: [
          { label: 'Source', value: result.source?.name || '—' },
          { label: 'Octets', value: fmt(result.bytes) },
          { label: 'Latence', value: `${fmt(result.latencyMs)} ms` },
        ],
        source: result.source?.endpoint || '',
      };
    }
    if (name === 'atlas_connector') {
      return {
        kind: 'connecteur',
        title: result.label || result.id || 'Connecteur',
        summary: `${fmt(result.points)} points · ${fmt(result.lines)} lignes`,
        facts: [
          { label: 'Source', value: result.source || '—' },
          { label: 'Licence', value: result.license || '—' },
          { label: 'Relevé', value: result.snapshotAt || '—' },
        ],
        globe: result.globe || null,
      };
    }
    if (name === 'atlas_simulation') {
      const blocked = Array.isArray(result.blocages) ? result.blocages : [];
      const score = Number(result.score?.global);
      const casLabel = result.cas?.id || (typeof result.cas === 'string' ? result.cas : null);
      const facts = [
        { label: 'Cas', value: casLabel || 'paramètres libres' },
        { label: 'Type', value: result.type || '—' },
        { label: 'Score', value: Number.isFinite(score) ? `${fmt(score, 1)}/100` : '—' },
        { label: 'Rendu', value: result.rendu || '—' },
        { label: 'Statut', value: result.statut || (result.ok === false ? 'bloqué' : '—') },
      ];
      if (blocked.length) facts.push({ label: 'Blocages', value: blocked.map((entry) => `${entry.rang}. ${entry.code} · ${entry.source}`).join(' · ') });
      return {
        kind: 'simulation',
        title: `Simulation ${casLabel || result.type || 'ATLAS'}`,
        summary: result.ok === false
          ? `${blocked.length} blocage(s) chiffré(s)`
          : `Score ${fmt(score, 1)}/100 · ${fmt(result.tableau?.total ?? result.tableau?.lignes?.length)} maille(s)`,
        facts,
        source: '/api/atlas/simulation',
        simulation: { casId: casLabel, result, exports: result.exports || null },
      };
    }
    return null;
  }

  /* ---------- Mode local : mêmes routes, aucun chiffre inventé ---------- */
  async function fetchJson(url) {
    try {
      const fetcher = window.ATLAS_RESILIENCE?.fetchResilient || fetch;
      const response = await fetcher(url, { headers: { Accept: 'application/json' }, cache: 'no-store' }, { tries: 2, delayMs: 220 });
      let payload = await response.json().catch(() => null);
      if (!payload && !response.ok) {
        payload = { error: [502, 503, 504].includes(Number(response.status))
          ? (window.ATLAS_RESILIENCE?.MESSAGE_TRANSITOIRE || 'Source temporairement indisponible, reprise possible.')
          : `HTTP ${response.status}` };
      }
      return { ok: response.ok, status: response.status, payload };
    } catch (error) {
      return { ok: false, status: 0, payload: { error: String(error?.message || error) } };
    }
  }

  function blockedText(blocked) {
    if (!blocked) return '';
    const parts = [
      blocked.reason || 'blocage',
      blocked.responseStatus ? `HTTP ${blocked.responseStatus}` : '',
      blocked.objectsRead !== undefined ? `objets lus ${fmt(blocked.objectsRead)}${blocked.matched != null ? `/${fmt(blocked.matched)}` : ''}` : '',
      blocked.pages !== undefined ? `pages ${fmt(blocked.pages)}` : '',
      blocked.bytes !== undefined ? `${fmt(blocked.bytes)} o` : '',
      blocked.latencyMs !== undefined ? `${fmt(blocked.latencyMs)} ms` : '',
      blocked.request ? `demande ${blocked.request}` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  }

  function zoneLayerMatch(text) {
    const q = norm(text);
    const layers = state.catalog?.layers?.zone || [];
    const synonyms = {
      entreprises: ['entreprise', 'entreprises', 'sirene', 'etablissement', 'etablissements'],
      permis: ['permis', 'construire', 'urbanisme', 'sitadel'],
      population: ['population', 'communes', 'insee', 'melodi'],
      dvf: ['dvf', 'vente', 'ventes', 'immobilier'],
      cadastre: ['cadastre', 'parcelle', 'parcelles'],
      ban: ['ban', 'adresse', 'adresses'],
      georisques: ['georisque', 'georisques', 'risque', 'risques'],
    };
    return layers.find((layer) => {
      const key = norm(layer.key);
      const id = norm(layer.id);
      const label = norm(layer.label);
      if (q.includes(key) || q.includes(id) || q.includes(label)) return true;
      return (synonyms[layer.key] || []).some((word) => q.includes(word));
    }) || null;
  }

  function wfsLayerMatch(text) {
    const q = norm(text);
    const layers = state.catalog?.layers?.wfs || [];
    return layers.find((layer) => q.includes(norm(layer.key)) || q.includes(norm(layer.id)) || q.includes(norm(layer.label))) || null;
  }

  async function localAnswer(text, context) {
    const q = norm(text);
    const bbox = Array.isArray(context.bbox) ? context.bbox.join(',') : String(context.bbox || '');
    const zoom = Number(context.zoom) || Number(context.camera?.zoom) || 500;
    const zoneLayers = state.catalog?.layers?.zone || [];
    const wfsLayers = state.catalog?.layers?.wfs || [];
    const intro = '**Mode local — aucune IA générative.** Les chiffres ci-dessous viennent des routes ATLAS réelles.';
    const tools = [];
    const cards = [];
    const actions = [];
    const skillId = state.skillId;
    const selectedConnector = [...(state.catalog?.connectors || []), ...(state.catalog?.mcp || [])]
      .find((entry) => entry.id === state.connectorId) || null;
    const connectorTool = selectedConnector && selectedConnector.kind !== 'mcp' ? selectedConnector : null;
    const mcpServer = selectedConnector && selectedConnector.kind === 'mcp' ? selectedConnector : null;
    const zoneMatch = zoneLayerMatch(text);
    const hasOtherIntent = Boolean(zoneMatch) || /\b(sources?|services?|trajet|itineraire|itinéraire|distance|referentiel|référentiel|naf|effectif|wfs|couches|liste des couches|catalogue|cas d['’]usage)\b/.test(q);

    const simId = /\b(ATL-\d{5})\b/i.exec(text)?.[1]?.toUpperCase() || null;
    const simWanted = Boolean(simId) || (/\bsimulation\b/.test(q) && /\b(lance[rz]?|executer|exécuter|simuler|joue[rz]?|run|cas)\b/.test(q));
    if (simWanted) {
      let url = null;
      let simType = null;
      if (simId) {
        url = `/api/atlas/simulation?cas=${encodeURIComponent(simId)}`;
      } else {
        const match = /\bsimulation\s+(?:de\s+|type\s+|du\s+type\s+)?([a-z_]{4,})/i.exec(text);
        simType = match?.[1]?.toLowerCase() || null;
        if (!simType) {
          return { content: `${intro}\n\nIndiquez l’identifiant du cas à lancer, par exemple \`ATL-00051\`, ou \`simulation <type>\` pour des paramètres libres.`, cards, tools, actions };
        }
        url = `/api/atlas/simulation?type=${encodeURIComponent(simType)}${bbox ? `&bbox=${encodeURIComponent(bbox)}` : ''}`;
      }
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:simulation', args: { cas: simId, type: simType }, result: payload || { ok: false, error: `HTTP ${status}` } });
      if (!payload || typeof payload !== 'object') {
        return { content: `${intro}\n\nLa route \`/api/atlas/simulation\` a échoué : HTTP ${status}.`, cards, tools, actions };
      }
      const blocked = Array.isArray(payload.blocages) ? payload.blocages : [];
      const isBlocked = payload.ok === false || payload.statut === 'bloque';
      const exports = payload.exports || null;
      const score = Number(payload.score?.global);
      if (isBlocked) {
        const lines = [
          intro,
          '',
          `**Simulation ${simId || payload.type || ''} · ${payload.libelle || payload.type || ''}** : bloquée, aucun chiffre inventé.`,
          ...blocked.map((entry) => `${entry.rang}. \`${entry.code}\` — **${entry.source}** : ${entry.raison}${entry.chiffres ? ` (${Object.entries(entry.chiffres).map(([key, value]) => `${key}=${value}`).join(', ')})` : ''}`),
          !blocked.length && payload.error ? payload.error : '',
        ].filter(Boolean);
        cards.push({
          kind: 'simulation',
          title: `Simulation ${simId || payload.type || 'ATLAS'} · bloquée`,
          summary: `${blocked.length} blocage(s) chiffré(s)`,
          facts: [
            { label: 'Cas', value: simId || '—' },
            { label: 'Type', value: payload.type || '—' },
            { label: 'Blocages', value: blocked.map((entry) => `${entry.rang}. ${entry.code} · ${entry.source}`).join(' · ') || payload.error || '—' },
          ],
          source: '/api/atlas/simulation',
          simulation: { casId: simId, result: payload, exports },
        });
        return { content: lines.join('\n'), cards, tools, actions };
      }
      const lignes = Array.isArray(payload.tableau?.lignes) ? payload.tableau.lignes : [];
      const contentLines = [
        intro,
        '',
        `**${simId || payload.type} · ${payload.libelle || payload.type || 'Simulation'}** sur ${payload.parametres?.zone || payload.bbox?.join(', ') || 'la zone'}.`,
        `Score global : **${fmt(score, 1)}/100** · ${fmt(payload.score?.mailles)} maille(s) · ${fmt(payload.score?.conformes)} conforme(s) aux seuils · rendu \`${payload.rendu?.mode || '—'}\`.`,
        ...lignes.slice(0, 3).map((row) => `- #${row.rang} ${row.libelle || row.id} · score ${fmt(row.score, 1)}${row.conforme === false ? ' (non conforme)' : ''}`),
        payload.totaux ? `Objets lus : ${fmt(payload.totaux.objetsLus)} · sources : ${(payload.sources || []).map((entry) => entry.couche).join(', ')}.` : '',
        exports ? `Exports : [CSV](${exports.csv}) · [livrable texte](${exports.texte}) · [GeoJSON](${exports.geojson}) · [PDF](${exports.pdf}).` : '',
      ].filter(Boolean);
      cards.push({
        kind: 'simulation',
        title: `${simId || payload.type} · ${payload.libelle || 'Simulation'}`,
        summary: `Score ${fmt(score, 1)}/100 · ${fmt(payload.score?.mailles)} maille(s) · rendu ${payload.rendu?.mode || '—'}`,
        facts: [
          { label: 'Cas', value: simId || 'paramètres libres' },
          { label: 'Zone', value: payload.parametres?.zone || payload.bbox?.join(', ') || '—' },
          { label: 'Mailles', value: fmt(payload.score?.mailles) },
          { label: 'Conformes', value: fmt(payload.score?.conformes) },
          { label: 'Rendu', value: payload.rendu?.mode || '—' },
        ],
        source: '/api/atlas/simulation',
        simulation: { casId: simId, result: payload, exports },
      });
      return { content: contentLines.join('\n'), cards, tools, actions };
    }

    if (connectorTool && (hasOtherIntent === false || /\b(connecteur|instantane|instantané|seisme|séisme|inondation|cyclone|incendie|maritime|alerte|alertes)\b/.test(q))) {
      const { ok, status, payload } = await fetchJson(`/atlas/connectors/${encodeURIComponent(connectorTool.id)}.json`);
      tools.push({ name: 'local:connector', args: { id: connectorTool.id }, result: payload || { ok: false, error: `HTTP ${status}` } });
      if (!ok || !payload || payload.error) {
        return { content: `${intro}\n\nLe connecteur natif \`${connectorTool.id}\` n’a pas pu être lu : ${payload?.error || `HTTP ${status}`}`, cards, tools, actions };
      }
      const content = [
        intro,
        '',
        `**${payload.label || connectorTool.label}** : ${fmt(payload.points ?? connectorTool.points)} points · ${fmt(payload.lines ?? connectorTool.lines ?? 0)} lignes.`,
        `Source : ${payload.source || connectorTool.source || '—'} (${payload.license || connectorTool.license || 'licence non renseignée'}).`,
        payload.snapshot?.at ? `Instantané : ${payload.snapshot.at}.` : '',
        payload.note ? `Note : ${payload.note}` : '',
      ].filter(Boolean).join('\n');
      cards.push({
        kind: 'connecteur',
        title: payload.label || connectorTool.label,
        summary: `${fmt(payload.points ?? connectorTool.points)} points · ${fmt(payload.lines ?? connectorTool.lines ?? 0)} lignes`,
        facts: [
          { label: 'Source', value: payload.source || connectorTool.source || '—' },
          { label: 'Licence', value: payload.license || connectorTool.license || '—' },
          { label: 'Relevé', value: payload.snapshot?.at || payload.measured?.testedAt || '—' },
        ],
        source: payload.endpoint || connectorTool.endpoint || '',
      });
      return { content, cards, tools, actions };
    }

    if (mcpServer && (hasOtherIntent === false || /\b(mcp|outils?|serveur|appelle)\b/.test(q))) {
      const { ok, status, payload } = await fetchJson(`/api/ai/mcp?server=${encodeURIComponent(mcpServer.id)}`);
      tools.push({ name: 'local:mcp', args: { server: mcpServer.id }, result: payload || { ok: false, error: `HTTP ${status}` } });
      if (!ok || !payload?.ok) {
        const detail = payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLe serveur MCP \`${mcpServer.id}\` a échoué : ${detail}${payload?.code ? ` (${payload.code})` : ''}`, cards, tools, actions };
      }
      const availableTools = Array.isArray(payload.tools) ? payload.tools : [];
      const callMatch = /\b(?:appelle|outil)\s+([a-z0-9_-]+)/i.exec(text);
      const chosen = callMatch ? availableTools.find((entry) => entry.name === callMatch[1]) : null;
      if (chosen) {
        const response = await fetch('/api/ai/mcp', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ server: mcpServer.id, tool: chosen.name, arguments: {} }),
        }).then(async (res) => ({ ok: res.ok, status: res.status, payload: await res.json().catch(() => null) })).catch((error) => ({ ok: false, status: 0, payload: { error: String(error?.message || error) } }));
        tools.push({ name: 'local:mcp', args: { server: mcpServer.id, tool: chosen.name }, result: response.payload });
        if (!response.ok || !response.payload?.ok) {
          return { content: `${intro}\n\nL’outil MCP \`${chosen.name}\` a échoué : ${response.payload?.error || `HTTP ${response.status}`}`, cards, tools, actions };
        }
        return { content: `${intro}\n\n**${mcpServer.label || mcpServer.id} · ${chosen.name}**\n\n${response.payload.text || '(réponse vide)'}`, cards, tools, actions };
      }
      const content = [
        intro,
        '',
        `**${mcpServer.label || mcpServer.id}** : ${availableTools.length} outil${availableTools.length > 1 ? 's' : ''} MCP réel${availableTools.length > 1 ? 's' : ''}.`,
        ...availableTools.slice(0, 12).map((entry) => `- \`${entry.name}\` · ${entry.description || entry.title || ''}`),
        availableTools.length > 12 ? `… et ${availableTools.length - 12} autre(s).` : '',
      ].filter(Boolean).join('\n');
      cards.push({
        kind: 'mcp',
        title: mcpServer.label || mcpServer.id,
        summary: `${availableTools.length} outil(s) MCP listé(s)`,
        facts: [{ label: 'Transport', value: mcpServer.transport || '—' }, { label: 'Point d’accès', value: mcpServer.endpoint || '—' }],
        source: mcpServer.endpoint || '',
      });
      return { content, cards, tools, actions };
    }

    if (/\b(cas d['’]usage|catalogue des cas)\b/.test(q)) {
      const term = /(?:cas d['’]usage|catalogue des cas)\s*(?:de |du |sur |pour )?(.*)$/i.exec(text)?.[1]?.trim() || '';
      const url = `/api/atlas/catalogue-cas?limit=5${term ? `&q=${encodeURIComponent(term)}` : ''}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:cases', args: { q: term }, result: payload || { ok: false, error: `HTTP ${status}` } });
      if (!ok || !payload?.ok) {
        return { content: `${intro}\n\nLe catalogue des cas d’usage a échoué : ${payload?.error || `HTTP ${status}`}`, cards, tools, actions };
      }
      const cases = Array.isArray(payload.cases) ? payload.cases : [];
      const content = [
        intro,
        '',
        `**Catalogue des cas d’usage** : ${fmt(payload.filtered)} cas filtré${payload.filtered > 1 ? 's' : ''} sur ${fmt(payload.total)}${term ? ` pour « ${term} »` : ''}.`,
        ...cases.slice(0, 5).map((entry) => `- \`${entry.id}\` · ${entry.famille} / ${entry.secteur} · ${entry.decision}`),
      ].join('\n');
      cards.push({
        kind: 'cas',
        title: 'Catalogue des cas d’usage',
        summary: `${fmt(payload.filtered)} cas sur ${fmt(payload.total)}`,
        facts: [
          { label: 'Page', value: `${fmt(payload.page)}/${fmt(payload.pages)}` },
          { label: 'Filtre', value: term || 'aucun' },
        ],
        source: '/api/atlas/catalogue-cas',
      });
      return { content, cards, tools, actions };
    }

    if (skillId === 'atlas:couches' || /\b(couches|liste des couches|catalogue)\b/.test(q)) {
      const lines = [
        intro,
        '',
        `### ${zoneLayers.length} couches zone-flux`,
        ...zoneLayers.map((layer) => `- \`${layer.key}\` · ${layer.label} (${layer.unit})`),
        '',
        `### ${wfsLayers.length} couches WFS`,
        ...wfsLayers.map((layer) => `- \`${layer.key}\` · ${layer.label} (${layer.unit})`),
      ];
      return { content: lines.join('\n'), cards, tools, actions };
    }

    if (skillId === 'atlas:sources-zone' || (/\b(sources?|services?)\b/.test(q) && !zoneMatch)) {
      const url = `/api/atlas/zone-sources?country=fr${bbox ? `&bbox=${encodeURIComponent(bbox)}` : ''}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:zone-sources', args: { country: 'fr', bbox }, result: payload });
      if (!ok || !payload?.ok) {
        const detail = blockedText(payload?.blocked) || payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLa route \`/api/atlas/zone-sources\` a échoué : ${detail}`, cards, tools, actions };
      }
      const sources = Array.isArray(payload.sources) ? payload.sources : [];
      const content = [
        intro,
        '',
        `**${fmt(payload.counts?.sources ?? sources.length)} source(s) interrogeable(s)** sur la zone · ${fmt(payload.counts?.probes ?? payload.probed)} sonde(s) · ${fmt(payload.counts?.blocked ?? payload.blocked?.length)} blocage(s).`,
        ...sources.slice(0, 8).map((source) => `- **${source.title || source.id}** · ${source.protocol || 'service'} · ${source.layers?.length || 0} couche(s) · ${source.endpoint || source.url || ''}`),
      ].join('\n');
      cards.push({
        kind: 'sources',
        title: 'Sources de la zone',
        summary: `${fmt(payload.counts?.sources ?? sources.length)} source(s) interrogeable(s)`,
        facts: [
          { label: 'Sondées', value: fmt(payload.counts?.probes ?? payload.probed) },
          { label: 'Blocages', value: fmt(payload.counts?.blocked ?? payload.blocked?.length) },
          { label: 'Bbox', value: bbox || '—' },
        ],
        source: sources[0]?.endpoint || '',
      });
      return { content, cards, tools, actions };
    }

    if (skillId === 'atlas:trajet' || /\b(trajet|itineraire|itinéraire|distance)\b/.test(q)) {
      const match = /(?:de\s+)?(.+?)\s*(?:->|→|vers|a|à)\s*(.+)$/i.exec(text.replace(/^.*?(?:trajet|itineraire|itinéraire|distance)\s*/i, ''));
      if (!match) {
        return { content: `${intro}\n\nPrécisez le trajet : \`trajet Lyon -> Grenoble\`.`, cards, tools, actions };
      }
      const from = match[1].trim();
      const to = match[2].trim();
      const url = `/api/atlas/zone-travel?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:zone-travel', args: { from, to }, result: payload });
      if (!ok || !payload?.ok) {
        const detail = blockedText(payload?.blocked) || payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLa route \`/api/atlas/zone-travel\` a échoué : ${detail}`, cards, tools, actions };
      }
      const content = [
        intro,
        '',
        `**${from} → ${to}** : ${fmt(payload.distance, 1)} ${payload.distanceUnit || ''} · ${fmt(payload.duration, 0)} ${payload.timeUnit || ''}.`,
        `Source : ${payload.source?.name || '—'} (${payload.source?.license || 'licence non renseignée'}).`,
      ].join('\n');
      const globe = routeGlobe(payload, `${from} → ${to}`);
      cards.push({
        kind: 'trajet',
        title: `${from} → ${to}`,
        summary: `${fmt(payload.distance, 1)} ${payload.distanceUnit || ''} · ${fmt(payload.duration, 0)} ${payload.timeUnit || ''}`,
        facts: [
          { label: 'Départ', value: payload.origin?.label || (payload.origin ? `${payload.origin.lat}, ${payload.origin.lon}` : '—') },
          { label: 'Arrivée', value: payload.destination?.label || (payload.destination ? `${payload.destination.lat}, ${payload.destination.lon}` : '—') },
          { label: 'Source', value: payload.source?.name || '—' },
          { label: 'Licence', value: payload.source?.license || '—' },
        ],
        source: payload.source?.endpoint || '',
        globe,
      });
      if (globe) actions.push(globe);
      return { content, cards, tools, actions };
    }

    if (skillId === 'atlas:referentiels' || /\b(referentiel|référentiel|naf|effectif)\b/.test(q)) {
      const name = /effectif/.test(q) ? 'effectif' : 'naf';
      const url = `/api/atlas/zone-referentials?name=${name}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:zone-referentials', args: { name }, result: payload });
      if (!ok || !payload?.ok) {
        const detail = blockedText(payload?.blocked) || payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLa route \`/api/atlas/zone-referentials\` a échoué : ${detail}`, cards, tools, actions };
      }
      const content = [
        intro,
        '',
        `**Référentiel ${payload.name || name}** : ${fmt(payload.count)} catégories.`,
        `Source : ${payload.source?.name || '—'} (${payload.source?.license || 'licence non renseignée'}).`,
        ...(payload.categories || []).slice(0, 8).map((category) => `- \`${category.code}\` · ${category.label}`),
      ].join('\n');
      cards.push({
        kind: 'référentiel',
        title: `Référentiel ${payload.name || name}`,
        summary: `${fmt(payload.count)} catégories`,
        facts: [
          { label: 'Source', value: payload.source?.name || '—' },
          { label: 'Octets', value: fmt(payload.bytes) },
        ],
        source: payload.source?.endpoint || '',
      });
      return { content, cards, tools, actions };
    }

    if (skillId === 'atlas:wfs-zone' || /\bwfs\b/.test(q)) {
      const layer = wfsLayerMatch(text) || wfsLayers.find((entry) => entry.id === context.layer || entry.key === context.layer) || null;
      if (!layer) {
        return { content: `${intro}\n\nCouches WFS disponibles : ${wfsLayers.map((entry) => `\`${entry.key}\``).join(', ') || 'catalogue indisponible'}.`, cards, tools, actions };
      }
      const url = `/api/atlas/wfs-zone?layer=${encodeURIComponent(layer.key)}&bbox=${encodeURIComponent(bbox)}&zoom=${encodeURIComponent(zoom)}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:wfs-zone', args: { layer: layer.key, bbox, zoom }, result: payload });
      if (!ok || !payload?.ok) {
        const detail = blockedText(payload?.blocked) || payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLa route \`/api/atlas/wfs-zone\` a échoué : ${detail}`, cards, tools, actions };
      }
      const content = [
        intro,
        '',
        `**${payload.label || layer.label}** : ${fmt(payload.objects)} ${payload.unit || layer.unit || 'objets'} · ${fmt(payload.pages)} page(s) · ${fmt(payload.bytes)} o · ${fmt(payload.latencyMs)} ms.`,
        `Source : ${payload.source?.name || '—'}.`,
        payload.blocked ? `Blocage : ${blockedText(payload.blocked)}` : '',
      ].filter(Boolean).join('\n');
      const globe = { type: 'focus', bbox: payload.bbox || bbox, zoom, layerId: payload.layerId || layer.id, label: payload.label || layer.label };
      const layerAction = { type: 'layer', layerId: payload.layerId || layer.id, on: true };
      cards.push({
        kind: 'wfs',
        title: payload.label || layer.label,
        summary: `${fmt(payload.objects)} ${payload.unit || layer.unit || 'objets'}`,
        facts: [
          { label: 'Pages', value: fmt(payload.pages) },
          { label: 'Source', value: payload.source?.name || '—' },
          { label: 'Blocage', value: payload.blocked ? blockedText(payload.blocked) : 'aucun' },
        ],
        source: payload.source?.endpoint || '',
        globe,
        layer: layerAction,
      });
      actions.push(layerAction, globe);
      return { content, cards, tools, actions };
    }

    // Couche active connue du registre : la question libre lit les données
    // réelles de la zone affichée, même sans nommer la couche.
    const contextLayer = zoneLayers.find((entry) => (context.layers || []).some((id) => id === entry.id || id === entry.key || id === `layer:${entry.id}`)) || null;
    const layer = zoneMatch || contextLayer || (skillId === 'atlas:zone-analyse' ? zoneLayers.find((entry) => entry.id === context.layer || entry.key === context.layer) || null : null);
    if (layer) {
      if (!bbox) return { content: `${intro}\n\nAucune bbox disponible : cadrez le globe puis réessayez.`, cards, tools, actions };
      const url = `/api/atlas/zone-flux?layer=${encodeURIComponent(layer.key)}&bbox=${encodeURIComponent(bbox)}&zoom=${encodeURIComponent(zoom)}`;
      const { ok, status, payload } = await fetchJson(url);
      tools.push({ name: 'local:zone-flux', args: { layer: layer.key, bbox, zoom }, result: payload });
      if (!ok || !payload?.ok) {
        const detail = blockedText(payload?.blocked) || payload?.error || `HTTP ${status}`;
        return { content: `${intro}\n\nLa route \`/api/atlas/zone-flux\` a échoué pour \`${layer.key}\` : ${detail}`, cards, tools, actions };
      }
      const blocked = payload.blocked ? blockedText(payload.blocked) : '';
      const sample = Array.isArray(payload.features) ? payload.features.slice(0, 5) : [];
      const content = [
        intro,
        '',
        `**${payload.label || layer.label}** sur la zone : **${fmt(payload.objects)} ${payload.unit || layer.unit || 'objets'}** · lus ${fmt(payload.objectsRead)}${payload.matched != null ? `/${fmt(payload.matched)}` : ''} · placés ${fmt(payload.placed)} · ${fmt(payload.pages)} page(s) · ${fmt(payload.bytes)} o · ${fmt(payload.latencyMs)} ms.`,
        `Source : ${payload.source?.name || '—'} (${payload.source?.license || 'licence non renseignée'}).`,
        payload.fallback ? `Repli local utilisé : ${payload.fallbackLayer || 'instantané existant'}.` : '',
        blocked ? `Blocage chiffré : ${blocked}` : '',
        sample.length ? `\nÉchantillon : ${sample.map((feature) => feature.title || feature.properties?.nom || feature.properties?.name || feature.id).filter(Boolean).slice(0, 5).join(' · ')}` : '',
      ].filter(Boolean).join('\n');
      const globe = { type: 'focus', bbox: payload.bbox || bbox, zoom, layerId: payload.layerId || layer.id, label: payload.label || layer.label };
      const layerAction = { type: 'layer', layerId: payload.layerId || layer.id, on: true };
      cards.push({
        kind: 'zone',
        title: payload.label || layer.label,
        summary: `${fmt(payload.objects)} ${payload.unit || layer.unit || 'objets'} · ${fmt(payload.placed)} placés`,
        facts: [
          { label: 'Lus', value: `${fmt(payload.objectsRead)}${payload.matched != null ? `/${fmt(payload.matched)}` : ''}` },
          { label: 'Pages', value: fmt(payload.pages) },
          { label: 'Source', value: payload.source?.name || '—' },
          { label: 'Licence', value: payload.source?.license || '—' },
          { label: 'Blocage', value: blocked || 'aucun' },
        ],
        source: payload.source?.endpoint || '',
        globe,
        layer: layerAction,
      });
      actions.push(layerAction, globe);
      return { content, cards, tools, actions };
    }

    const content = [
      intro,
      '',
      `Contexte actuel : **${context.place || 'Vue actuelle'}** · bbox \`${bbox || 'indisponible'}\` · couche \`${context.layer || 'aucune'}\`${context.selection ? ` · sélection **${context.selection.name}**` : ''}.`,
      `Couches affichées : ${(context.visibleLayers || []).length ? context.visibleLayers.map((name) => `**${name}**`).join(', ') : 'aucune'}${contextLayer ? '' : ' — affichez une couche de zone (entreprises, population, DVF, permis…) puis reposez la question pour lire ses chiffres réels ici.'}`,
      '',
      'Commandes locales disponibles :',
      '- `zone entreprises`, `zone permis`, `zone population`, `zone dvf`, `zone cadastre`, `zone ban`, `zone georisques`',
      '- `sources`',
      '- `trajet Lyon -> Grenoble`',
      '- `référentiel naf` ou `référentiel effectif`',
      '- `wfs waterways`',
      '- `couches`',
    ].join('\n');
    return { content, cards, tools, actions };
  }

  /* ---------- Démarrage ---------- */
  function boot() {
    if ($('#atlas-ai')) return;
    buildShell();
    state.activeTab = ['sessions', 'projects', 'tools', 'connectors', 'skills', 'archives'].includes(state.data.ui?.tab) ? state.data.ui.tab : 'sessions';
    state.context = captureContext();
    renderSidebar();
    renderContextStrip();
    renderSuggestions();
    renderMessages();
    updateBadge();
    loadCatalog();
    const exp = window.ATLAS_EXPERIENCE;
    if (exp) {
      const originalAction = exp.action;
      exp.action = function (name, payload) {
        if (name === 'ai') {
          openChat(payload?.prompt || '');
          return;
        }
        return originalAction.call(exp, name, payload);
      };
    }
    window.aiPanel = function (pref = '') { openChat(pref); };
    window.ATLAS_AI_WORKSPACE = {
      open: openChat,
      close: () => setMode('globe'),
      toggle: toggleMode,
      getState: () => ({ mode: state.mode, context: state.context, catalog: state.catalog, storage: state.storage, session: activeSession() }),
      focus: (action) => applyAction(action, { background: false }),
      refreshContext: () => { state.context = captureContext(); renderContextStrip(); },
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
