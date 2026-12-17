/* ATLAS cartography: enrich the retained user interface, one render loop. */
(() => {
  'use strict';
  if (!window.ATLAS_CARTO_DATA || !window.AtlasCartography || !window.AtlasCartographyControls) return;
  const dataset = window.ATLAS_CARTO_DATA;
  const engine = window.AtlasCartography.create({ dataset });
  let settings, controls, lastFrame = 0, clock = 0, lastPaint = 0, lastSummary = 0;
  let lastLens = lens, restoreInProgress = false, lastFeature = null, lastFeatureKey = '', summaryViewKey = '';
  let previousLive = null, surfaceRevision = 0, drawnView = '';
  const viewKey = () => [lens,lat,lon,zoom,W,H,CX,CY,R,month,density].join('|');
  const viewChanged = () => drawnView && drawnView !== viewKey();
  const presetNames={global:'LECTURE GLOBALE',flows:'MOUVEMENTS',density:'CONCENTRATIONS',atmosphere:'ATMOSPHÈRE',ocean:'OCÉANS',territories:'TERRITOIRES',parcels:'PARCELLES',sales:'MON ACTIVITÉ',custom:'COMPOSITION'};
  const scale=document.createElement('div'); scale.id='cartography-scale';scale.className='carto-map-scale';scale.setAttribute('aria-label','Échelle approximative au centre de la carte');document.body.append(scale);
  const movingTypes = new Set(['flows', 'routes', 'trajectories', 'wind', 'ocean']);
  const copy = value => JSON.parse(JSON.stringify(value));
  const typeNames = {heatmap:'Carte de chaleur',hexbin:'Densité en hexagones',contours:'Isolignes',choropleth:'Territoires colorés',bubbles:'Bulles proportionnelles',columns:'Volumes extrudés',flows:'Flux',routes:'Itinéraires',trajectories:'Trajectoires',wind:'Champ de vent',ocean:'Courants marins',borders:'Frontières',zones:'Zones',parcels:'Parcelles',coverage:'Couverture'};
  const indicators = dataset.indicators || [];
  const indicator = () => Array.isArray(indicators) ? indicators.find(x => (x.id || x.key) === settings.indicator) || indicators[0] : indicators[settings.indicator];
  const formatValue = (n, unit) => n !== null && n !== undefined && Number.isFinite(Number(n)) ? new Intl.NumberFormat('fr-FR', { maximumFractionDigits: Math.abs(Number(n)) < 10 ? 1 : 0 }).format(Number(n)) + (unit ? ' ' + unit : '') : 'Non renseigné';

  function change(next) {
    const before = settings?.indicator;
    settings = copy(next);
    if (settings.indicator === 'sales' && before !== 'sales') {
      active.add('private'); updateLayers();
    }
    lastSummary=0;
    dirty = true;
  }
  function moveCamera(view) {
    if (!view) return;
    if (lens === 'Carte') { lens = 'Globe'; document.querySelectorAll('#lenses button').forEach(b => b.classList.toggle('active', b.textContent === lens)); }
    const a = Number(view.lat), b = Number(view.lon);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    selected = null;
    place = view.place || view.label || view.name || 'Lecture cartographique';
    $('placeLabel').textContent = place;
    $('modeLabel').textContent = 'CARTOGRAPHIE · ' + (presetNames[settings.preset] || 'COMPOSITION');
    let dl = ((b-lon+540)%360)-180;
    anim = { t: performance.now(), a: lat, b: a, c: lon, d: lon+dl, z: zoom, zz: Math.max(.65, Math.min(20000, Number(view.zoom)||1)) };
    dirty = true;
  }
  controls = window.AtlasCartographyControls.mount({ onChange: change, onFocus: moveCamera });
  settings = controls.getState();

  // Une couche réelle alimente les rendus qui lisent des points ; les rendus qui
  // demandent un champ synthétique (vent, courants, parcelles) ne sont plus dessinés.
  const realRenderers = new Set(['borders', 'heatmap', 'hexbin', 'contours', 'bubbles', 'columns']);
  function liveSamples() {
    if(settings.indicator==='sales' && active.has('private') && window.atlasSalesRows?.().length)return null;
    try { const list = window.ATLAS_LIVE?.surfacePoints?.(); return list && list.length ? list : null; } catch (error) { return null; }
  }
  function getSamples() {
    if(settings.indicator==='sales' && active.has('private')){const imports=window.atlasSalesRows?.();if(imports?.length)return imports;}
    // Typed observations keep their own units; do not turn them into a generic activity index.
    return points.filter(p => !p._atlasTyped && (p.kind === 'city' || active.has(p.kind)) && (settings.indicator !== 'sales' || p.kind === 'private'));
  }
  function projection(a,b,altitude=1) {
    const p = project(a,b);
    if (altitude !== 1) {
      if (lens === 'Carte') p[1] -= (altitude-1)*R;
      else { p[0] = CX + (p[0]-CX)*altitude; p[1] = CY+(p[1]-CY)*altitude; }
    }
    return {x:p[0], y:p[1], z:p[2]};
  }
  function tick(t) {
    // The app owns the single draw loop. Catch camera changes from extensions too.
    if (viewChanged()) dirty = true;
    const delta = lastFrame ? Math.min(80,t-lastFrame) : 0;
    lastFrame=t;
    // L'animation démarre après le chargement complet : ses rendus répétés ne
    // doivent pas retarder l'analyse des scripts ni le DOMContentLoaded.
    // Le niveau de qualité (render-quality.js) peut la couper : sans animation
    // continue, aucun rendu n'est demandé tant que rien ne change.
    const quality = window.ATLAS_QUALITY;
    const animation = quality?.animation !== false;
    const moving = document.readyState === 'complete' && settings.motion && animation && settings.enabled.some(x=>movingTypes.has(x)) && !document.hidden;
    if (moving) clock += delta * (Number(settings.speed)||1);
    const cadence = Number(quality?.motionMs) || (W<750?50:33);
    if (moving && cadence > 0 && t-lastPaint > cadence) {dirty=true;lastPaint=t;}
  }
  function draw(context) {
    const start = performance.now();
    const live = liveSamples();
    let liveLegend = null;
    if (live) { try { liveLegend = window.ATLAS_LIVE?.legend?.() || null; } catch (error) { liveLegend = null; } }
    // À l'échelle de la rue, un rendu de surface couvre l'écran entier : seules
    // les frontières restent, le détail vient des couches réelles (cadastre, BAN).
    const street = zoom > 40;
    const enabled = new Set(live ? [...settings.enabled].filter(id => street ? id === 'borders' : realRenderers.has(id)) : settings.enabled);
    if (live !== previousLive) {
      previousLive = live;
      surfaceRevision++;
    }
    const rendered = engine.render(context, {
      surfaceRevision: live ? surfaceRevision : undefined,
      project: projection, year: 2026, month, time: clock, motion: settings.motion,
      zoom, enabled, indicator: settings.indicator,
      range: liveLegend && Number.isFinite(liveLegend.min) && Number.isFinite(liveLegend.max)
        ? { min: liveLegend.min, max: liveLegend.max, unit: liveLegend.unit } : undefined,
      opacity: Number(settings.opacity), density, width: W, height: H,
      cx: CX, cy: CY, radius: R, flat: lens === 'Carte', lat, lon,
      camera: {lat,lon,zoom}, points: live||getSamples(),
      valueForPoint: (p,key,m) => p.nature==='real' ? (Number.isFinite(p.value) ? p.value : null) : p.kind==='private' && key==='sales' ? value(p) : dataset.metric(p,key,m),
    });
    if (viewChanged()) $('tooltip').style.display='none';
    drawnView=viewKey();
    const currentViewKey=[drawnView,rendered?.surfaceKey,surfaceRevision,settings.indicator,settings.enabled.join(','),settings.motion,settings.opacity,points.length,[...active].join(','),selected?.id||''].join('|');
    if (start-lastSummary > 250 || !lastSummary || (!anim && summaryViewKey!==currentViewKey)) {
      lastSummary=start;
      summaryViewKey=currentViewKey;
      const summary=engine.summary();
      if (live) {
        const from = window.ATLAS_LIVE?.aggregatedFrom?.() || 0;
        const nf = new Intl.NumberFormat('fr-FR');
        summary.note = from
          ? `${nf.format(live.length)} mailles de 0,25° (${nf.format(from)} points réels agrégés) · ${[...enabled].map(id=>typeNames[id]).join(', ')}`
          : `${nf.format(live.length)} points de données réelles · ${[...enabled].map(id=>typeNames[id]).join(', ') || 'aucun rendu de points'}`;
        summary.thematic = enabled.size > 0;
      }
      controls.updateSummary(summary);
      if (!live) updateCartographyMetrics(summary);
      for(const p of pins){if(p.kind==='private'){const cell=document.getElementById('card-'+p.id)?.querySelector('.kv b');if(cell)cell.textContent=money(value(p));}}
      const kmPerPixel=6371/Math.max(1,R)*(lens==='Carte'?Math.PI/1.85*Math.cos(lat*Math.PI/180):1);const target=100*kmPerPixel;const power=Math.pow(10,Math.floor(Math.log10(target)));const km=[1,2,5].map(v=>v*power).filter(v=>v<=target).at(-1)||power;const pixels=km/kmPerPixel;scale.innerHTML='<span>'+formatValue(km>=1?km:km*1000,km>=1?'km':'m')+'</span><i style="width:'+pixels.toFixed(1)+'px"></i><small>au centre</small>';
      document.getElementById('overlay').setAttribute('aria-description', settings.enabled.map(id=>typeNames[id]).join(', ') + '. Flèches pour déplacer la carte, plus ou moins pour zoomer.');
      if(lastFeature && panels.has('cartographic-feature') && lastFeatureKey!==settings.indicator+':'+month) {
        const refreshed=lastFeature.screen?engine.pick(lastFeature.screen.x,lastFeature.screen.y):null;
        if(refreshed?.id===lastFeature.id)showFeature(refreshed,true);
        else if(lastFeature.type!=='hexbin') {
          const f=lastFeature.feature||lastFeature;
          const fixed=['wind','ocean','coverage'].includes(lastFeature.type);
          const nextValue=lastFeature.type==='borders'?null:fixed||f.nature==='real'?lastFeature.value:(f.kind==='private'&&settings.indicator==='sales'?value(f):dataset.metric(f,settings.indicator,month));
          showFeature({...lastFeature,value:nextValue,unit:fixed?lastFeature.unit:indicator()?.unit},true);
        }
      }
    }
  }
  function updateCartographyMetrics(summary) {
    // Avec des couches réelles, le bandeau de mesures reste celui des relevés.
    if (settings.indicator==='sales' || selected?.kind==='private') {
      const rows=active.has('private')?privateRows():[];
      $('metrics').innerHTML=`<div class="metric"><small>CA · ${rows.some(p=>p.imported)?'import local':'démonstration'}</small><div class="n lime">${money(sum(rows,value))}</div></div><div class="metric"><small>Points de vente</small><div class="n">${fmt(rows.length)}</div></div><div class="metric"><small>Représentations</small><div class="n">${settings.enabled.length} <span class="carto-metric-unit">/ 15</span></div></div>`;
      return;
    }
    const info=indicator()||{};
    const title=info.label||info.name||settings.indicator;
    const visual=Object.values(summary.counts||{}).reduce((sum,n)=>sum+(Number(n)||0),0);
    const range=summary.range||{};
    const lo=Number(Array.isArray(range)?range[0]:range.min??summary.min), hi=Number(Array.isArray(range)?range[1]:range.max??summary.max);
    const rangeText=summary.thematic===false?'Qualitatif':Number.isFinite(lo)&&Number.isFinite(hi)?formatValue(lo)+' – '+formatValue(hi):'Démonstration';
    $('metrics').innerHTML=`<div class="metric carto-value-metric"><small>Échelle · ${esc(title)} ${esc(info.unit||'')}</small><div class="n">${esc(rangeText)}</div></div><div class="metric"><small>${visual?'Éléments cartographiques':'Objets disponibles'}</small><div class="n">${fmt(visual||points.length)}</div></div><div class="metric"><small>Représentations</small><div class="n lime">${settings.enabled.length} <span class="carto-metric-unit">/ 15</span></div></div>`;
  }
  function typeOf(hit) { return hit?.type || hit?.kind || hit?.layer || 'feature'; }
  function canPick(hit,x,y,force) {
    if(!hit)return false;
    const type=typeOf(hit);
    return force || /parcel/.test(type) || !getPoint(x,y);
  }
  function explain(hit) {
    const f=hit.feature||hit.data||hit;
    const type=typeOf(hit);
    const info=indicator()||{};
    const unit=hit.unit||info.unit||'';
    const metric=type==='borders'?null:hit.value??f.metrics?.[settings.indicator];
    const name=hit.name||f.name||f.properties?.name||typeNames[type]||'Objet cartographique';
    const source=hit.source||f.source||f.provenance;
    const sourceText=typeof source==='string'?source:(source?.label||source?.name||source?.title||'Jeu de démonstration ATLAS');
    return {f,type,name,unit,metric,sourceText};
  }
  function hoverAt(event) {
    if (viewChanged()) return false;
    const hit=engine.pick(event.clientX,event.clientY);
    if(!canPick(hit,event.clientX,event.clientY,event.altKey))return false;
    const {type,name,unit,metric}=explain(hit);
    const el=$('tooltip');
    el.innerHTML=`<div class="mono accent">${esc(typeNames[type]||type)}</div><strong>${esc(name)}</strong><div class="lime">${type==='borders'?'Limite géographique':esc(formatValue(metric,unit))}</div><small>${type==='borders'?'Géographie Natural Earth':hit.nature==='real'?'Relevé':hit.imported?'Import local':'Mesures de démonstration'} · cliquer pour lire</small>`;
    el.style.display='block';el.style.left=Math.max(8,Math.min(W-248,event.clientX+18))+'px';el.style.top=Math.max(12,Math.min(H-130,event.clientY+18))+'px';
    return true;
  }
  function selectAt(x,y,force) {
    if (viewChanged()) return false;
    const hit=engine.pick(x,y);
    // À l'échelle locale, un contour de pays ne doit jamais masquer le point
    // cliqué : la fiche de lieu du point prend le relais.
    if(!force && typeOf(hit)==='borders' && zoom > 40) return false;
    if(!canPick(hit,x,y,force))return false;
    return showFeature(hit);
  }
  function showFeature(hit,details=false) {
    const {f,type,name,unit,metric,sourceText}=explain(hit);
    const prop=f.properties||{};
    // Freeze the clicked feature; the camera and earlier selections may move independently.
    const valid=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180;
    const direct=valid(f.lat,f.lon);
    // The renderer uses [0,0] when no geometry exists. Never invent a location from that fallback.
    const positioned=valid(hit.lat,hit.lon)&&(hit.lat!==0||hit.lon!==0||direct||
      [f.center,f.centroid].some(c=>Array.isArray(c)&&valid(c[0],c[1])));
    const real=f.nature==='real'||hit.nature==='real';
    const id=f.id??hit.id??null;
    const api=window.ATLAS_LIVE;
    const layerId=f.layerId??hit.layerId??prop.layerId??(real?
      api?.catalog?.().filter(d=>String(id).startsWith(d.id+':')).sort((a,b)=>b.id.length-a.id.length)[0]?.id:null)??null;
    const meta=layerId?api?.inspect?.(layerId):null;
    const readAt=f.readAt??hit.readAt??prop.readAt??meta?.at??null;
    const source=hit.source||f.source||f.provenance||prop.source;
    const origin=(typeof source==='string'?source:source?.label||source?.name||source?.title)||null;
    const location=direct||positioned?{
      name,lat:direct?f.lat:hit.lat,lon:direct?f.lon:hit.lon,id,source:origin,readAt,layerId
    }:null;
    const approximation=!!(f.aggregated||f.derived||meta?.derived||!direct||type==='hexbin');
    if (location && !details && typeof window.atlasInfoCard === 'function') {
      const geometry = ['flows','routes','trajectories','wind','ocean'].includes(type) ? 'line'
        : ['parcels','zones','hexbin','borders','choropleth','coverage'].includes(type) ? 'polygon' : 'point';
      const point = {
        ...location, kind:'live', geometry, derived:approximation,
        nature:f.imported || hit.nature==='personal' ? 'local' : real || type==='borders' ? 'real' : 'demo',
        value:metric, unit:f.unit || unit, attributes:f.attributes || prop,
        description:hit.description || f.description,
      };
      for (const key of ['sourceUrl','provider','license','attribution','loadedAt','date','missing','error']) {
        point[key]=f[key] ?? hit[key] ?? prop[key] ?? source?.[key] ?? meta?.[key];
      }
      const card=window.atlasInfoCard(point);
      if (card !== false) {
        const actions=card?.querySelector?.('.ic-actions');
        if (actions) {
          const more=document.createElement('button');
          more.type='button';
          more.textContent='Détails cartographiques';
          more.onclick=()=>showFeature(hit,true);
          actions.append(more);
        }
        $('tooltip').style.display='none';
        return true;
      }
    }
    lastFeature=hit;
    lastFeatureKey=settings.indicator+':'+month;
    const positionText=!location?'Coordonnées absentes ou invalides. Actions de localisation indisponibles.':
      (approximation?'Position indicative · centre ou point dérivé':real||f.imported?'Coordonnées de la fiche':'Position illustrative à vérifier')+
      ' · '+location.lat.toFixed(5)+', '+location.lon.toFixed(5);
    const dateText=readAt!=null&&Number.isFinite(+new Date(readAt))?new Date(readAt).toLocaleString('fr-FR'):'Date de relevé inconnue';
    const actions=location?'<button data-carto-mission>Mission ici</button><button data-carto-analyze>Analyser ici</button><button data-carto-focus>Centrer cet objet</button>':'';
    const detailAttrs=[['Usage illustratif',f.usage],['Surface géométrique',f.areaM2!=null?formatValue(f.areaM2,'m²'):undefined]].filter(([,v])=>v!=null).map(([key,val])=>`<div class="line"><span>${esc(key)}</span><b>${esc(val)}</b></div>`).join('');
    const atmospheric=/atmosph|vent|courant/i.test(name)||['wind','ocean'].includes(type);
    const relevant=new Set([settings.indicator,...(atmospheric?['temperature','wind','confidence']:['activity','risk','density','confidence']),...(f.kind==='private'?['sales']:[])]);
    const metricRows=(type==='borders'?[]:Object.entries(f.metrics||{})).filter(([key,v])=>relevant.has(key)&&key!==settings.indicator&&v!=null&&Number.isFinite(Number(v))).slice(0,5).map(([key])=>{
      const meta=Array.isArray(indicators)?indicators.find(i=>(i.id||i.key)===key):indicators[key];
      const val=f.kind==='private'&&key==='sales'?value(f):dataset.metric(f,key,month);
      return `<div class="line"><span>${esc(meta?.label||meta?.name||key)}</span><b>${esc(formatValue(val,meta?.unit))}</b></div>`;
    }).join('');
    const el=panel('cartographic-feature','Lecture de la carte',`<span class="chip ${type==='borders'||real||f.imported?'':'demo'}">${esc(typeNames[type]||type)}</span><h2>${esc(name)}</h2><div class="tile"><small>${type==='borders'?'Référentiel géographique':esc(type==='coverage'?'Rayon de couverture':['wind','ocean'].includes(type)?'Vitesse illustrative':indicator()?.label||indicator()?.name||settings.indicator)}</small><div class="big lime">${type==='borders'?'Natural Earth':esc(formatValue(metric,f.unit||unit))}</div><small>${real?esc(dateText):labels[month]+' 2026'}${f.imported?' · import non daté, valeur constante':''}</small></div>${detailAttrs}${metricRows}<p class="muted">${esc(hit.description||f.description||prop.description||'Objet géoréférencé dans cette composition cartographique.')}</p><div class="tile"><b>Provenance & lecture</b><p>${esc(origin||'Source inconnue')}</p><small>${real?'Relevé de la couche · '+esc(layerId||'identifiant inconnu'):type==='borders'?'Contours géographiques simplifiés. Le tracé ne constitue pas une position sur le statut des territoires.':f.imported?'Valeurs du fichier personnel, conservées localement.':'Valeurs, parcours et mesures illustratifs. Les parcelles de démonstration ne constituent pas un cadastre, les vents et courants ne sont pas des observations météo.'}</small></div><p>${esc(positionText)}</p><div class="row">${actions}<button data-carto-config>Régler la représentation</button></div>`);
    el.querySelector('[data-carto-config]').onclick=()=>controls.open();
    if(location)for(const [selector,method] of [['mission','atlasMissionAt'],['analyze','atlasAnalyzeAt']]){
      const button=el.querySelector('[data-carto-'+selector+']');
      button.disabled=typeof window[method]!=='function';
      button.onclick=()=>window[method]?.({...location});
    }
    if(location)el.querySelector('[data-carto-focus]').onclick=()=>moveCamera({...location,zoom:/parcel/.test(type)?10000:Math.max(zoom,2.2),place:name});
    $('tooltip').style.display='none';
    return true;
  }
  const lensSettings={
    'Globe':{enabled:['borders','heatmap','flows'],indicator:'activity'},
    'Flux':{enabled:['borders','flows','routes','trajectories'],indicator:'activity'},
    'Densité':{enabled:['borders','heatmap','hexbin'],indicator:'density'},
    'Relations':{enabled:['borders','flows','bubbles'],indicator:'activity'},
    'Territoire':{enabled:['borders','choropleth','zones'],indicator:'risk'},
    'Mes ventes':{enabled:['borders','bubbles','columns'],indicator:'sales'},
    'Chalandise':{enabled:['borders','coverage','bubbles'],indicator:'sales'},
    'Possibles':{enabled:['borders','heatmap','zones'],indicator:'activity'},
    'Confiance':{enabled:['borders','choropleth','bubbles'],indicator:'confidence'}
  };
  function onLens(next) {
    if(restoreInProgress||next===lastLens)return;
    lastLens=next;
    if(lensSettings[next])controls.setState({...lensSettings[next],preset:'custom'});
    dirty=true;
  }
  function restore(state) {
    restoreInProgress=true;
    controls.setState(state);
    restoreInProgress=false;
    dirty=true;
  }
  function resetHome() {
    controls.setState({...lensSettings.Globe,preset:'global'});
    if(lens!=='Globe')setLens('Globe');
    lastFeature=null;
  }
  window.ATLAS_CARTOGRAPHY={draw,tick,hoverAt,selectAt,onLens,restore,home:resetHome,getState:()=>copy(settings),pointOpacity:()=>settings.enabled.length?.34:.8};
  over.addEventListener('keydown',event=>{
    const step=12/Math.max(1,zoom);
    if(event.key==='ArrowLeft')window.ATLAS_SET_CAMERA({lon:lon-step});
    else if(event.key==='ArrowRight')window.ATLAS_SET_CAMERA({lon:lon+step});
    else if(event.key==='ArrowUp')window.ATLAS_SET_CAMERA({lat:lat+step});
    else if(event.key==='ArrowDown')window.ATLAS_SET_CAMERA({lat:lat-step});
    else if(event.key==='+'||event.key==='=')window.ATLAS_ZOOM_BY(1.6);
    else if(event.key==='-')window.ATLAS_ZOOM_BY(1/1.6);
    else return;
    event.preventDefault();dirty=true;
  });
  document.addEventListener('visibilitychange',()=>{lastFrame=0;dirty=true});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  reduced.addEventListener?.('change',e=>{if(e.matches)controls.setState({motion:false})});
  dirty=true;
})();
