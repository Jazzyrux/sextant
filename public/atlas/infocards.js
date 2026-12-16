// Fiche de sélection ATLAS. Les actions conservent le lieu affiché même si la carte bouge.
(() => {
  'use strict';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const scalar = v => ['string','number','boolean'].includes(typeof v) &&
    String(v).trim() !== '' && (typeof v !== 'number' || Number.isFinite(v));
  const text = value => scalar(value) ? String(value).trim() : '';
  const label = v => text(v) || text(v?.name) || text(v?.label) || text(v?.title);
  const number = new Intl.NumberFormat('fr-FR',{maximumSignificantDigits:9});
  const display = v => typeof v === 'number' ? number.format(v) : typeof v === 'boolean' ? (v?'Oui':'Non') : text(v);
  const coord = (v,n) => scalar(v) && typeof v !== 'boolean' && Math.abs(Number(v)) <= n;
  const pair = (k,v) => scalar(v) ? '<div><dt>'+escape(k)+'</dt><dd>'+escape(display(v))+'</dd></div>' : '';
  const time = new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium', timeStyle:'short',timeZone:'UTC'});
  function timestamp(v, age = false) {
    if (!scalar(v) || typeof v==='boolean') return '';
    if (typeof v==='string' && /^\d{4}(-\d\d)?$/.test(v)) return v;
    if (!age && Number.isInteger(v) && v>=1000 && v<=9999) return String(v);
    const d = new Date(v);
    if (!Number.isFinite(d.getTime())) return '';
    const elapsed = Date.now()-d.getTime();
    const days = Math.floor(elapsed/86400000);
    const suffix = !age?'':elapsed<0?' · date future':days>0?' · il y a '+days+' j':' · moins de 24 h';
    if (typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v))
      return d.toISOString().startsWith(v) ? d.toLocaleDateString('fr-FR',{timeZone:'UTC'})+suffix : '';
    return time.format(d)+' UTC'+suffix;
  }
  function sourceLink(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol!=='https:' || url.username || url.password) return '';
      return '<a href="'+escape(url.href)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Consulter '+escape(url.hostname)+' ↗</a>';
    } catch { return ''; }
  }
  function fields(p) {
    const entries = [];
    const seen = new Set();
    const append = (k,v) => {
      if (!scalar(v) || !text(k) || seen.has(k)) return;
      seen.add(k);
      entries.push(pair(k,v));
    };
    const props = p.attributes ?? p.properties;
    // Pour un lieu, les attributs du point (bâtiment ou clés attachées) passent
    // en tête avant les métadonnées génériques de la fiche.
    if (p.kind==='place' && props && typeof props === 'object') {
      for (const key of Object.keys(props)) append(key,props[key]);
    }
    if (p.kind==='private') {
      append('Stock',p.stock);
      append('Unités',p.units);
      if (typeof p.margin==='number') append('Marge',number.format(p.margin*100)+' %');
    }
    append('Identifiant',p.id);
    append('Année',text(p.year));
    append('Catégorie',p.category);
    append('Secteur',p.sector);
    append('Description',p.description);
    if (p.kind!=='place' && props && typeof props === 'object') {
      for (const key of Object.keys(props)) append(key,props[key]);
    }
    return entries.length ? '<details class="ic-more"'+(p.kind==='place'?' open':'')+'><summary>Attributs ('+entries.length+')</summary><dl>'+entries.join('')+'</dl></details>' : '';
  }

  window.atlasInfoCard = function(p) {
    if (!p || typeof p!=='object') return false;
    const local = p.imported || p.nature==='local';
    const live = p.nature==='real';
    const city = p.kind==='city';
    const nature = p.kind==='place'?'Pivot du lieu':local?'Import local':live?'Source publiée':p.nature==='demo'?'Démo synthétique':city?'Référentiel géographique':
      p.kind==='live'?'Origine à vérifier':'Démo synthétique';
    const geometry = ({point:'Point',line:'Ligne',polygon:'Surface'})[p.geometry] || '';
    const name = text(p.name) || text(p.id) || 'Lieu sans nom';
    const source = label(p.source) || label(p.provider) || text(p.sourceId) || (live?'Non renseignée':nature);
    const layer = text(p.layerId);
    const layerLabel = text(p.layerName) || (layer && window.ATLAS_LIVE?.catalog?.().find(d=>d.id===p.layerId)?.label) || layer;
    const sales = p.kind==='private';
    const metric = p.measure || {};
    const value = metric.value ?? (sales ? p.sales : city ? null : p.value);
    const unit = text(metric.unit ?? p.unit) || (sales?'€':'');
    const caption = text(metric.label) || (sales?(local?'Ventes importées':'Ventes simulées'):live||local?'Valeur':'Indice illustratif');
    const hasPosition = coord(p.lat,90) && coord(p.lon,180);
    const origin = {name,source,lat:Number(p.lat),lon:Number(p.lon)};
    for (const key of ['id','layerId','readAt']) if (scalar(p[key])) origin[key]=p[key];
    const coords = hasPosition ? origin.lat.toFixed(5)+', '+origin.lon.toFixed(5) : '';
    const actions = new Map();
    function add(key,label,callback) {
      actions.set(key,callback);
      return '<button type="button" data-ic-action="'+key+'">'+label+'</button>';
    }
    const buttons = [];
    if (hasPosition) {
      if (typeof window.atlasReconstruction==='function')
        buttons.push(add('replay','Reconstruction 3D',()=>window.atlasReconstruction({...origin})));
      if (typeof window.atlasAnalyzeAt==='function')
        buttons.push(add('analyze','Analyser ici',()=>window.atlasAnalyzeAt({...origin})));
      if (typeof window.atlasMissionAt==='function')
        buttons.push(add('mission','Créer une mission',()=>window.atlasMissionAt({...origin})));
      if (typeof focus==='function' && typeof zoom==='number')
        buttons.push(add('focus','Recentrer',()=>focus({...p,lat:origin.lat,lon:origin.lon,name},Math.max(zoom,2.7))));
      if (window.navigator?.clipboard?.writeText)
        buttons.push(add('copy','Copier la position',async()=>{await window.navigator.clipboard.writeText(coords);return 'Coordonnées copiées.';}));
    }
    if (layer.startsWith('source:') && window.ATLAS_LIVE_SOURCES?.card)
      buttons.push(add('source','Voir le catalogue',()=>window.ATLAS_LIVE_SOURCES.card(layer.slice(7))));
    if (p.legacyId && window.ATLAS_EXPERIENCE?.action)
      buttons.push(add('relations','Voir les relations',()=>window.ATLAS_EXPERIENCE.action('relations',{id:p.id})));
    const issues = [
      p.derived && 'Position représentative calculée. Les outils utilisent ce point.',
      Number(p.missing)>0 && 'Données incomplètes · '+number.format(Number(p.missing))+' éléments manquants.',
      p.error && 'Dernière actualisation en échec. Vérifiez la date de lecture.',
    ].filter(Boolean);
    const place = [...new Set([text(p.city),text(p.country)].filter(s=>s && s!==name))].join(' · ');
    const html = `<article class="atlas-infocard" aria-labelledby="ic-name">
      <div class="ic-hero">
        <div class="ic-tags"><span>${escape(nature)}</span>${escape([geometry,layerLabel].filter(Boolean).join(' · '))}</div>
        <h2 id="ic-name" tabindex="-1">${escape(name)}</h2>
        ${place?'<div>'+escape(place)+'</div>':''}
        ${scalar(value)?'<div class="ic-metric"><span>'+escape(caption)+'</span><strong>'+escape(display(value))+' <small>'+escape(unit)+'</small></strong></div>':''}
        <div class="ic-position">${coords?'<span>Latitude · longitude</span><bdi>'+coords+'</bdi>':'Localisation indisponible'}</div>
      </div>
      ${issues.length?'<p class="ic-warning">'+issues.map(escape).join('<br>')+'</p>':''}
      <div class="ic-actions">${buttons.join('')}</div>
      <div class="ic-status" role="status" aria-live="polite"></div>
      <div class="ic-tabs" role="tablist" aria-label="Catégories de la fiche">
        <button type="button" role="tab" id="ic-tab-live" aria-controls="ic-panel-live" aria-selected="true" data-ic-tab="live">En direct</button>
        <button type="button" role="tab" id="ic-tab-identity" aria-controls="ic-panel-identity" aria-selected="false" data-ic-tab="identity">Identité</button>
        <button type="button" role="tab" id="ic-tab-history" aria-controls="ic-panel-history" aria-selected="false" data-ic-tab="history">Histoire</button>
        <button type="button" role="tab" id="ic-tab-news" aria-controls="ic-panel-news" aria-selected="false" data-ic-tab="news">Actualités</button>
        <button type="button" role="tab" id="ic-tab-around" aria-controls="ic-panel-around" aria-selected="false" data-ic-tab="around">Autour</button>
        <button type="button" role="tab" id="ic-tab-links" aria-controls="ic-panel-links" aria-selected="false" data-ic-tab="links">Liens</button>
      </div>
      <div class="ic-tabpanels">
        <section class="ic-tabpanel" id="ic-panel-live" role="tabpanel" aria-labelledby="ic-tab-live" data-ic-panel="live"><div data-ps-live><p class="pl-muted pl-loading" role="status">Lecture des sources du lieu…</p></div></section>
        <section class="ic-tabpanel" id="ic-panel-identity" role="tabpanel" aria-labelledby="ic-tab-identity" data-ic-panel="identity" hidden>
          <div data-ps-identity></div>
          <h3>Source et fraîcheur</h3>
          <dl>${pair('Source',source)}${label(p.provider)!==source?pair('Producteur',label(p.provider)):''}
            ${pair('Observation',timestamp(p.date ?? p.year)||'Non datée')}${pair('Lecture source',timestamp(p.readAt,true)||'Date inconnue')}
            ${pair('Chargement',timestamp(p.loadedAt))}${pair('Licence',label(p.license))}${pair('Crédit',p.attribution)}</dl>
          ${sourceLink(p.sourceUrl)}${fields(p)}
        </section>
        <section class="ic-tabpanel" id="ic-panel-history" role="tabpanel" aria-labelledby="ic-tab-history" data-ic-panel="history" hidden><div data-ps-history><p class="pl-muted pl-loading" role="status">Recherche de l’histoire dans Wikidata et Wikipédia…</p></div></section>
        <section class="ic-tabpanel" id="ic-panel-news" role="tabpanel" aria-labelledby="ic-tab-news" data-ic-panel="news" hidden><div data-ps-news><p class="pl-muted pl-loading" role="status">Lecture des actualités…</p></div></section>
        <section class="ic-tabpanel" id="ic-panel-around" role="tabpanel" aria-labelledby="ic-tab-around" data-ic-panel="around" hidden><div data-ps-around><p class="pl-muted pl-loading" role="status">Recherche des entités liées et proches…</p></div><div class="ic-place" data-ic-place></div></section>
        <section class="ic-tabpanel" id="ic-panel-links" role="tabpanel" aria-labelledby="ic-tab-links" data-ic-panel="links" hidden><div data-ps-links><p class="pl-muted pl-loading" role="status">Collecte des liens et sources…</p></div></section>
      </div>
    </article>`;
    const el = panel('infocard','Fiche du lieu',html);
    const card = el.querySelector('.atlas-infocard');
    const body = el.querySelector('.body');
    body.hidden=false;
    body.scrollTop=0;
    card.onclick=async event=>{
      const tab = event.target.closest?.('[data-ic-tab]');
      if (tab?.dataset?.icTab) {
        const name = tab.dataset.icTab;
        if (card.querySelectorAll) {
          card.querySelectorAll('[data-ic-tab]').forEach(btn => {
            const on = btn.dataset.icTab === name;
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.classList?.toggle('active', on);
          });
          card.querySelectorAll('[data-ic-panel]').forEach(pane => { pane.hidden = pane.dataset.icPanel !== name; });
        }
        return;
      }
      const button = event.target.closest('[data-ic-action]');
      if (!button || button.disabled) return;
      const fn = actions.get(button.dataset.icAction);
      if (!fn) return;
      const status = card.querySelector('.ic-status');
      status.textContent='';
      button.disabled=true;
      try {
        const result = await fn();
        if (result===false) status.textContent='Action indisponible pour ce lieu.';
        if (typeof result==='string') status.textContent=result;
      } catch {
        status.textContent=button.dataset.icAction==='copy'?'Copie impossible. Sélectionnez les coordonnées.':'Action indisponible. Réessayez.';
      } finally { button.disabled=false; }
    };
    card.onkeydown=event=>{
      const tab=event.target.closest?.('[data-ic-tab]');
      if(!tab||!card.querySelectorAll)return;
      const tabs=[...card.querySelectorAll('[data-ic-tab]')];
      const index=tabs.indexOf(tab);
      if(index<0)return;
      let next=null;
      if(event.key==='ArrowRight'||event.key==='ArrowDown')next=tabs[(index+1)%tabs.length];
      else if(event.key==='ArrowLeft'||event.key==='ArrowUp')next=tabs[(index-1+tabs.length)%tabs.length];
      else if(event.key==='Home')next=tabs[0];
      else if(event.key==='End')next=tabs[tabs.length-1];
      if(!next)return;
      event.preventDefault();
      next.focus();
      next.click();
    };
    card.querySelector('h2').focus({preventScroll:true});
    if (hasPosition && typeof window.ATLAS_PLACE?.attach==='function') {
      Promise.resolve(window.ATLAS_PLACE.attach(card,{lat:origin.lat,lon:origin.lon,name,keys:p.placeKeys,keysLabel:p.placeKeysLabel,keysUrl:p.placeKeysUrl})).catch(()=>{});
    }
    if (typeof window.ATLAS_PLACE_SHEET?.attach==='function') {
      Promise.resolve(window.ATLAS_PLACE_SHEET.attach(card,p,{lat:origin.lat,lon:origin.lon,name})).catch(()=>{});
    }
    return el;
  };
})();
