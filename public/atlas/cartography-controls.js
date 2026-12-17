/* ATLAS · cartographic controls. UI extension of the existing spatial interface. */
(function (global) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = value => new Intl.NumberFormat('fr-FR', {maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0}).format(value);
  const fallbackIndicators = [
    {id:'risk',label:'Risque',unit:'indice',min:0,max:100},
    {id:'temperature',label:'Température',unit:'°C',min:-10,max:45},
    {id:'wind',label:'Vitesse du vent',unit:'km/h',min:0,max:120},
    {id:'sales',label:'Ventes',unit:'€',min:0,max:250000},
    {id:'density',label:'Densité',unit:'obj/km²',min:0,max:1000},
    {id:'confidence',label:'Confiance',unit:'%',min:0,max:100}
  ];
  const definitions = [
    {id:'heatmap',label:'Carte de chaleur',hint:'Intensités continues',group:'Surfaces',drawing:'<circle cx="13" cy="13" r="10" opacity=".16"/><circle cx="13" cy="13" r="7" opacity=".35"/><circle cx="13" cy="13" r="3"/><circle cx="30" cy="9" r="7" opacity=".23"/><circle cx="30" cy="9" r="3"/>'},
    {id:'hexbin',label:'Mailles hexagonales',hint:'Agrégations spatiales',group:'Surfaces',drawing:'<path d="M11 2l7 4v8l-7 4-7-4V6zm14 0 7 4v8l-7 4-7-4V6zm-7 12 7 4v7l-7 4-7-4v-7z" fill-opacity=".3" stroke="currentColor"/>'},
    {id:'contours',label:'Isolignes',hint:'Courbes de même valeur',group:'Surfaces',drawing:'<g fill="none" stroke="currentColor"><path d="M1 19C6-6 31-6 41 11M4 24C12-3 28 4 37 19M14 24C17 8 25 11 28 24"/></g>'},
    {id:'choropleth',label:'Aplats par pays',hint:'Comparer les territoires',group:'Surfaces',drawing:'<path d="M3 3h13l4 9-5 10H3z" opacity=".25"/><path d="M17 3h14l-1 10-10-1z" opacity=".8"/><path d="M20 13l10 1 9 8H16z" opacity=".5"/>'},
    {id:'bubbles',label:'Cercles proportionnels',hint:'Lire les ordres de grandeur',group:'Volumes',drawing:'<circle cx="10" cy="16" r="3"/><circle cx="21" cy="11" r="6" opacity=".7"/><circle cx="34" cy="16" r="8" opacity=".35"/>'},
    {id:'columns',label:'Colonnes en relief',hint:'Une hauteur par valeur',group:'Volumes',drawing:'<path d="M6 21V13h5v8zm11 0V3h5v18zm11 0V8h5v13z" opacity=".8"/><path d="M4 23h32" fill="none" stroke="currentColor" opacity=".5"/>'},
    {id:'flows',label:'Flux',hint:'Liaisons et volumes en mouvement',group:'Mouvements',drawing:'<path d="M3 20Q19-11 38 18" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="11" cy="9" r="2.5"/><circle cx="3" cy="20" r="2"/><circle cx="38" cy="18" r="2"/>'},
    {id:'routes',label:'Itinéraires',hint:'Parcours et points de passage',group:'Mouvements',drawing:'<path d="M3 20l8-6 7 2 6-11 13 3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="3" cy="20" r="2.5"/><circle cx="18" cy="16" r="2"/><circle cx="37" cy="8" r="2.5"/>'},
    {id:'trajectories',label:'Trajectoires',hint:'Traces et positions animées',group:'Mouvements',drawing:'<path d="M1 21Q11 3 20 14T40 3" fill="none" stroke="currentColor" stroke-dasharray="2 3"/><path d="M25 9l8-3-1 8-2-4z"/>'},
    {id:'wind',label:'Vents',hint:'Particules et directions',group:'Mouvements',drawing:'<g fill="none" stroke="currentColor"><path d="M1 8c11 9 13-9 24-2s11 3 16-1M1 14c11 9 13-9 24-2s11 3 16-1M1 20c11 9 13-9 24-2s11 3 16-1"/></g>'},
    {id:'ocean',label:'Courants océaniques',hint:'Des fluides sur les océans',group:'Mouvements',drawing:'<g fill="none" stroke="currentColor"><path d="M2 7q5-9 13 0t13 0 12 0M2 14q5-9 13 0t13 0 12 0M2 21q5-9 13 0t13 0 12 0"/></g>'},
    {id:'borders',label:'Frontières',hint:'Limites géographiques',group:'Territoires',drawing:'<path d="M3 6l9-3 8 7 8-5 10 8-5 9-12-3-9 3-7-9zm17 4 1 9m-9-16v19" fill="none" stroke="currentColor"/>'},
    {id:'zones',label:'Zones',hint:'Emprises et périmètres',group:'Territoires',drawing:'<path d="M3 8l13-5 13 7-5 12H9z" fill-opacity=".2" stroke="currentColor"/><path d="M23 7l13 3 3 12-15-2z" fill-opacity=".15" stroke="currentColor" stroke-dasharray="2 2"/>'},
    {id:'parcels',label:'Parcelles',hint:'Échelle d’un quartier',group:'Territoires',drawing:'<g fill-opacity=".25" stroke="currentColor"><path d="M4 3h10v8H4zm14 0h8v8h-8zm12 0h8v8h-8zM4 15h16v8H4zm20 0h14v8H24z"/></g>'},
    {id:'coverage',label:'Rayons de couverture',hint:'Portée et zones de service',group:'Territoires',drawing:'<g fill="none" stroke="currentColor"><circle cx="16" cy="13" r="10" opacity=".4"/><circle cx="16" cy="13" r="5"/><circle cx="29" cy="13" r="8" opacity=".55"/></g><circle cx="16" cy="13" r="2"/>'}
  ];
  const byId = Object.fromEntries(definitions.map(item => [item.id,item]));
  const presets = [
    {id:'global',name:'Lecture globale',description:'Chaleur · flux · frontières',enabled:['borders','heatmap','flows'],indicator:'risk',focus:{lat:28,lon:7,zoom:1,place:'Europe · Atlantique'}},
    {id:'flows',name:'Le monde en mouvement',description:'Flux · itinéraires · trajectoires',enabled:['borders','flows','routes','trajectories'],indicator:'activity',focus:{lat:25,lon:15,zoom:1,place:'Réseaux & déplacements'}},
    {id:'density',name:'Concentrations',description:'Mailles · chaleur · isolignes',enabled:['borders','heatmap','hexbin','contours'],indicator:'density',focus:{lat:33,lon:12,zoom:1.2,place:'Densités & intensités'}},
    {id:'atmosphere',name:'Atmosphère',description:'Vents · isolignes',enabled:['borders','wind','contours'],indicator:'wind',focus:{lat:24,lon:-24,zoom:1,place:'Champs atmosphériques'}},
    {id:'ocean',name:'Océans',description:'Courants · trajectoires',enabled:['borders','ocean','trajectories'],indicator:'temperature',focus:{lat:20,lon:-35,zoom:1.15,place:'Atlantique · courants'}},
    {id:'territories',name:'Territoires',description:'Pays · zones · couvertures',enabled:['choropleth','borders','zones','coverage'],indicator:'risk',focus:{lat:35,lon:12,zoom:1.5,place:'Territoires & périmètres'}},
    {id:'parcels',name:'Au niveau de la parcelle',description:'Un quartier de Paris',enabled:['borders','parcels'],indicator:'activity',focus:{lat:48.8586,lon:2.347,zoom:10000,place:'Paris · parcelles cadastrales'}},
    {id:'sales',name:'Mon activité',description:'Volumes · points de vente',enabled:['borders','columns','bubbles','coverage'],indicator:'sales',focus:{lat:47,lon:5,zoom:3.5,place:'Distribution · volumes de ventes'}}
  ];
  const clone = value => JSON.parse(JSON.stringify(value));
  function mount(options = {}) {
    const old = document.getElementById('cartography-panel');
    if (old) return old._atlasControls;
    const supplied = (global.ATLAS_CARTO_DATA?.indicators || []).filter((i) => i && i.id !== 'activity');
    const indicators = Array.isArray(supplied) ? supplied : supplied ? Object.entries(supplied).map(([id,rest]) => ({id,...rest})) : fallbackIndicators;
    const reduced = global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // L'indicateur courant se résout dans la liste filtrée : un identifiant retiré
    // de l'interface n'est jamais repris, on prend le premier élément.
    const premier = indicators[0]?.id || fallbackIndicators[0].id;
    let state = {enabled:['borders','heatmap','flows'],indicator:premier,opacity:.65,motion:!reduced,speed:1,preset:'global'};
    let lastSummary = {};
    let returnFocus = null;
    const root = document.createElement('section');
    root.id = 'cartography-panel';
    root.className = 'carto-panel';
    root.hidden = true;
    root.setAttribute('aria-label','Représentations cartographiques');
    root.innerHTML = `<header class="carto-header"><div><span class="carto-kicker">LE GLOBE, AUTREMENT</span><h2>Représentations</h2></div><button type="button" class="carto-close" aria-label="Fermer les représentations">×</button></header>
      <div class="carto-body">
        <div class="carto-section-title"><h3>Compositions</h3><span>Un point de départ</span></div>
        <div class="carto-presets">${presets.map(p => `<button type="button" class="carto-preset" data-carto-preset="${p.id}" aria-pressed="false"><strong>${esc(p.name)}</strong><span>${esc(p.description)}</span></button>`).join('')}</div>
        <div class="carto-indicator-block"><label for="carto-indicator">Indicateur représenté</label><select id="carto-indicator">${indicators.map(i => `<option value="${esc(i.id)}">${esc(i.label)} · ${esc(i.unit || 'indice')}</option>`).join('')}</select><p id="carto-indicator-description"></p></div>
        <div class="carto-section-title"><h3>Superposer les rendus</h3><button type="button" id="carto-clear">Tout masquer</button></div>
        ${['Surfaces','Volumes','Mouvements','Territoires'].map(group => `<fieldset class="carto-group"><legend>${group}</legend><div class="carto-renderers">${definitions.filter(d => d.group === group).map(d => `<label class="carto-renderer" title="${esc(d.hint)}"><input type="checkbox" value="${d.id}" data-carto-layer><svg viewBox="0 0 42 28" aria-hidden="true">${d.drawing}</svg><span>${esc(d.label)}</span><b class="carto-check" aria-hidden="true">✓</b></label>`).join('')}</div></fieldset>`).join('')}
        <p class="carto-scale-note" id="carto-scale-note" hidden></p>
        <div class="carto-settings"><label class="carto-range-label" for="carto-opacity"><span>Opacité des rendus</span><output id="carto-opacity-output">65 %</output></label><input type="range" min="10" max="100" value="65" id="carto-opacity">
          <div class="carto-motion-row"><button type="button" id="carto-motion" aria-pressed="true">Mettre en pause</button><label for="carto-speed">Vitesse</label><select id="carto-speed"><option value="0.5">0,5 ×</option><option value="1" selected>1 ×</option><option value="2">2 ×</option><option value="4">4 ×</option></select></div>
        </div>
        <details class="carto-reading"><summary>Lire cette carte</summary><p>La couleur, la hauteur et la taille traduisent l’indicateur choisi. Les mailles regroupent les points présents ; les lignes et les surfaces racontent leurs relations spatiales.</p><p>Les frontières sont une géographie simplifiée. Les mesures, mouvements, zones et parcelles proposés ici sont des démonstrations. Les valeurs de vos imports restent identifiées comme personnelles.</p></details>
        <details class="carto-reading carto-point-key"><summary>Couleurs des familles de données</summary></details>
        <div class="carto-data-note" id="carto-summary-note">Préparation des représentations…</div>
      </div>`;
    document.body.append(root);
    document.body.classList.add('carto-enabled');
    const originalLegend = document.getElementById('legend');
    if (originalLegend) root.querySelector('.carto-point-key').append(originalLegend);
    const legend = document.createElement('aside');
    legend.id = 'cartography-legend';
    legend.className = 'carto-legend';
    legend.setAttribute('aria-label','Légende cartographique');
    legend.innerHTML = `<button type="button" class="carto-legend-title" title="Régler les représentations"><span id="carto-legend-title">Activité</span><span class="carto-legend-edit">Régler</span></button><div id="carto-legend-gradient" class="carto-gradient"></div><div class="carto-legend-range"><span id="carto-min">0</span><span id="carto-unit">indice</span><span id="carto-max">100</span></div><div id="carto-legend-layers" class="carto-legend-layers"></div><div class="carto-legend-foot"><span id="carto-legend-status">Démonstration</span><button type="button" id="carto-legend-pause" title="Mettre en pause les mouvements" aria-label="Mettre en pause les mouvements">Ⅱ</button></div>`;
    document.body.append(legend);
    const tray = document.querySelector('#edgeLayers .tray');
    const launcher = document.createElement('button');
    launcher.id = 'cartography-launcher';
    launcher.className = 'carto-launcher';
    launcher.type = 'button';
    launcher.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 8 9-5 9 5-9 5zm0 5 9 5 9-5M3 18l9 5 9-5"/></svg><span><strong>Représentations</strong><small>Chaleur, flux, territoires, parcelles…</small></span><b id="carto-launcher-count">3</b>`;
    launcher.setAttribute('aria-controls',root.id);
    launcher.setAttribute('aria-expanded','false');
    if (tray) tray.insertBefore(launcher, tray.querySelector('#layers'));
    const quick = document.createElement('button');
    quick.id = 'cartography-quick';
    quick.type = 'button';
    quick.title = 'Représentations cartographiques';
    quick.setAttribute('aria-label','Ouvrir les représentations cartographiques');
    quick.setAttribute('aria-controls',root.id);
    quick.setAttribute('aria-expanded','false');
    quick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 9-5 9 5-9 5zm0 5 9 5 9-5M3 17l9 5 9-5"/></svg>';
    document.querySelector('.mini')?.prepend(quick);
    const q = selector => root.querySelector(selector);
    function descriptor() { return indicators.find(i => i.id === state.indicator) || indicators[0] || fallbackIndicators[0]; }
    function normalize(next) {
      const enabled = next.enabled instanceof Set ? [...next.enabled] : Array.isArray(next.enabled) ? next.enabled : state.enabled;
      const demande = next.indicator ?? state.indicator;
      return {...state,...next, enabled:[...new Set(enabled.filter(id => byId[id]))],indicator:indicators.some(i => i.id === demande) ? demande : premier,opacity:Math.max(.1,Math.min(1,Number(next.opacity ?? state.opacity) || .65)),speed:[.5,1,2,4].includes(Number(next.speed)) ? Number(next.speed) : state.speed,motion:typeof next.motion === 'boolean' ? next.motion : state.motion};
    }
    function change(next = {}, {silent = false} = {}) {
      state = normalize(next || {});
      refresh();
      if (!silent) options.onChange?.(clone(state));
    }
    function open() {
      returnFocus = document.activeElement;
      root.hidden = false;
      document.body.classList.add('carto-panel-open');
      launcher.setAttribute('aria-expanded','true');
      quick.setAttribute('aria-expanded','true');
      quick.classList.add('active');
      q('.carto-close').focus({preventScroll:true});
    }
    function close() {
      root.hidden = true;
      document.body.classList.remove('carto-panel-open');
      launcher.setAttribute('aria-expanded','false');
      quick.setAttribute('aria-expanded','false');
      quick.classList.remove('active');
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus({preventScroll:true});
    }
    function refresh() {
      const indicator = descriptor();
      q('#carto-indicator').value = state.indicator;
      q('#carto-indicator-description').textContent = window.ATLAS_LIVE?.hasReal?.() ? 'Valeur réelle du relevé : le nombre d\u2019objets de chaque point, ou son prix au m\u00b2 quand le relevé le donne.' : (indicator.description || 'Mesure de démonstration appliquée aux objets visibles.');
      root.querySelectorAll('[data-carto-layer]').forEach(input => {
        input.checked = state.enabled.includes(input.value);
        input.closest('.carto-renderer').classList.toggle('is-active',input.checked);
      });
      root.querySelectorAll('[data-carto-preset]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.cartoPreset === state.preset)));
      q('#carto-opacity').value = Math.round(state.opacity * 100);
      q('#carto-opacity-output').textContent = `${Math.round(state.opacity * 100)} %`;
      q('#carto-speed').value = String(state.speed);
      q('#carto-motion').setAttribute('aria-pressed',String(state.motion));
      q('#carto-motion').textContent = state.motion ? 'Mettre en pause' : 'Animer les mouvements';
      const pause = legend.querySelector('#carto-legend-pause');
      pause.textContent = state.motion ? 'Ⅱ' : '▶';
      pause.title = state.motion ? 'Mettre en pause les mouvements' : 'Animer les mouvements';
      pause.setAttribute('aria-label',pause.title);
      q('#carto-scale-note').hidden = !state.enabled.includes('parcels') || !!window.ATLAS_LIVE?.hasReal?.();
      q('#carto-scale-note').textContent = 'Parcelles de démonstration à Paris · aucune valeur cadastrale. La composition « Au niveau de la parcelle » place la caméra à la bonne échelle.';
      document.getElementById('carto-launcher-count').textContent = state.enabled.length;
      refreshLegend();
    }
    function refreshLegend() {
      const live = window.ATLAS_LIVE?.legend?.();
      if (live) {
        q('#carto-indicator-description').textContent = 'Valeur réelle du relevé : le nombre d\u2019objets de chaque point, ou son prix au m\u00b2 quand le relevé le donne.';
        legend.querySelector('#carto-legend-title').textContent = live.title;
        const gradient = legend.querySelector('#carto-legend-gradient');
        gradient.hidden = false;
        if (live.color) gradient.style.background = `linear-gradient(90deg, ${live.color}, ${live.color})`;
        legend.querySelector('.carto-legend-range').hidden = live.scale === false;
        legend.querySelector('#carto-min').textContent = number(live.min);
        legend.querySelector('#carto-max').textContent = number(live.max);
        legend.querySelector('#carto-unit').textContent = live.unit || '';
        legend.querySelector('#carto-legend-layers').innerHTML = state.enabled.map(id => `<button type="button" data-legend-layer="${id}" title="${esc(byId[id].label)}">${esc(byId[id].label)}</button>`).join('');
        document.getElementById('carto-summary-note').textContent = live.note || '';
        legend.querySelector('#carto-legend-status').textContent = live.status || '';
        return;
      }
      const indicator = descriptor();
      const suppliedRange = lastSummary.indicator === state.indicator && Array.isArray(lastSummary.range) ? lastSummary.range : null;
      const range = suppliedRange && suppliedRange.length === 2 && suppliedRange.every(Number.isFinite) ? suppliedRange : [indicator.min ?? 0,indicator.max ?? 100];
      let palette = indicator.palette || indicator.colors || ['#477bb5','#5fd0cb','#b2ed9a','#f6d27b','#ef876c'];
      if (!Array.isArray(palette)) palette = ['#477bb5','#5fd0cb','#b2ed9a','#f6d27b','#ef876c'];
      const colors = palette.map(item => typeof item === 'string' ? item : item.color).filter(item => typeof item === 'string' && /^(#[a-f\d]{3,8}|rgba?\([\d.,%\s]+\)|hsla?\([\d.,%\s]+\))$/i.test(item));
      legend.querySelector('#carto-legend-gradient').style.background = `linear-gradient(90deg,${(colors.length >= 2 ? colors : ['#477bb5','#a9edab','#f3bd72']).join(',')})`;
      const thematic = lastSummary.thematic !== false;
      legend.querySelector('#carto-legend-title').textContent = thematic ? `${indicator.label}${state.indicator === 'sales' && /importées/.test(lastSummary.note||'') ? ' · import local' : ''}` : 'Couleurs par représentation';
      legend.querySelector('#carto-legend-gradient').hidden = !thematic;
      legend.querySelector('.carto-legend-range').hidden = !thematic;
      legend.querySelector('#carto-min').textContent = number(range[0]);
      legend.querySelector('#carto-max').textContent = number(range[1]);
      legend.querySelector('#carto-unit').textContent = lastSummary.indicator === state.indicator ? (lastSummary.unit || indicator.unit || 'indice') : (indicator.unit || 'indice');
      legend.querySelector('#carto-legend-layers').innerHTML = state.enabled.length ? state.enabled.map(id => `<button type="button" data-legend-layer="${id}" title="${esc(byId[id].label)}${lastSummary.counts?.[id] != null ? ' · '+number(lastSummary.counts[id])+' éléments rendus' : ''}">${esc(byId[id].label)}</button>`).join('') : '<span>Rendus masqués · les points restent visibles</span>';
      const drawn = Number(lastSummary.drawn ?? lastSummary.count ?? lastSummary.featureCount);
      const amount = Number.isFinite(drawn) ? number(drawn) + ' éléments' : state.enabled.length + ' rendus';
      const hasMovement = state.enabled.some(id => ['flows','routes','trajectories','wind','ocean'].includes(id));
      const motionLabel = lastSummary.animated && state.motion ? 'animé' : hasMovement && !state.motion ? 'en pause' : 'statique';
      legend.querySelector('#carto-legend-status').textContent = `${amount} · ${motionLabel}`;
      const note = lastSummary.note || 'Frontières géographiques · mesures et mouvements de démonstration.';
      q('#carto-summary-note').textContent = note;
      legend.setAttribute('title',note);
    }
    root.addEventListener('click',event => {
      const presetButton = event.target.closest('[data-carto-preset]');
      if (presetButton) {
        const preset = presets.find(p => p.id === presetButton.dataset.cartoPreset);
        if (!preset) return;
        change({enabled:preset.enabled,indicator:preset.indicator,preset:preset.id});
        options.onFocus?.(clone(preset.focus));
        options.onPickScene?.(clone(preset));
      }
      if (event.target.closest('.carto-close')) close();
      if (event.target.closest('#carto-clear')) change({enabled:[],preset:'custom'});
      if (event.target.closest('#carto-motion')) change({motion:!state.motion});
    });
    root.addEventListener('change',event => {
      const input = event.target;
      if (input.matches('[data-carto-layer]')) change({enabled:[...root.querySelectorAll('[data-carto-layer]:checked')].map(el => el.value),preset:'custom'});
      if (input.id === 'carto-indicator') change({indicator:input.value,preset:'custom'});
      if (input.id === 'carto-speed') change({speed:Number(input.value)});
    });
    q('#carto-opacity').addEventListener('input',event => change({opacity:Number(event.target.value)/100}));
    launcher.addEventListener('click',open);
    quick.addEventListener('click',() => root.hidden ? open() : close());
    legend.addEventListener('click',event => {
      if (event.target.closest('#carto-legend-pause')) {change({motion:!state.motion});return;}
      open();
    });
    document.addEventListener('keydown',event => {
      if (event.key === 'Escape' && !root.hidden) {event.preventDefault();event.stopImmediatePropagation();close();}
    },true);
    const header = q('.carto-header');
    let moving = null;
    header.addEventListener('pointerdown',event => {
      if (event.target.closest('button') || innerWidth <= 750) return;
      const rect = root.getBoundingClientRect();
      moving = {x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
      header.setPointerCapture(event.pointerId);
    });
    header.addEventListener('pointermove',event => {
      if (!moving) return;
      root.style.left = Math.max(8,Math.min(innerWidth-root.offsetWidth-8,moving.left+event.clientX-moving.x))+'px';
      root.style.top = Math.max(8,Math.min(innerHeight-80,moving.top+event.clientY-moving.y))+'px';
    });
    const release = () => {moving=null;};
    header.addEventListener('pointerup',release);
    header.addEventListener('pointercancel',release);
    const api = {
      getState:() => clone(state),
      setState:change,
      open,
      close,
      updateSummary(summary = {}) {
        const next = {...summary};
        const signature = JSON.stringify([next.drawn,next.counts,next.indicator,next.range,next.unit,next.note,next.inactive,next.thematic,next.animated]);
        if (signature === api._summarySignature) return;
        api._summarySignature = signature;
        lastSummary = next;
        refreshLegend();
      },
      showFeature(feature) {
        if (!feature) return;
        let detail = root.querySelector('#carto-feature-detail');
        if (!detail) {detail=document.createElement('div');detail.id='carto-feature-detail';detail.className='carto-feature-detail';q('.carto-body').prepend(detail);}
        detail.innerHTML = `<span class="carto-kicker">${esc(byId[feature.type]?.label || feature.type || 'Objet cartographique')}</span><h3>${esc(feature.name || 'Objet sélectionné')}</h3><div class="carto-feature-value">${Number.isFinite(feature.value) ? number(feature.value) : '—'} <small>${esc(feature.unit || '')}</small></div><p>${esc(feature.description || '')}</p><small>${esc(feature.nature || 'Démonstration')} · ${esc(typeof feature.source === 'string' ? feature.source : feature.source?.name || 'ATLAS')}</small>`;
        open();
      },
      definitions:clone(definitions.map(({drawing,...rest})=>rest)),
      presets:clone(presets),
      refresh: refreshLegend
    };
    root._atlasControls = api;
    global.ATLAS_CARTO_UI = api;
    refresh();
    return api;
  }
  global.AtlasCartographyControls = {mount};
})(window);
