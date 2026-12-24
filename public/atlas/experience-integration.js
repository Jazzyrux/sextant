/* ATLAS — continuous user experience, layered onto the cartographic globe. */
(function () {
  'use strict';
  const legacy=window.ATLAS_USER_LEGACY, spatial=window.ATLAS_USER_SPATIAL;
  if(!legacy||!spatial||!window.AtlasExperienceShell||!window.AtlasExperienceWorkspaces||!window.AtlasMapTools)return;
  const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const num=(n,d=1)=>Number.isFinite(Number(n))&&n!==null?new Intl.NumberFormat('fr-FR',{maximumFractionDigits:d}).format(Number(n)):String(n??'—');
  const kindMap={energy:'energy',logistics:'mobility',companies:'business',climate:'climate',water:'nature',land:'realestate',nature:'nature',infrastructure:'infra',population:'jobs',economy:'trade',risk:'news',knowledge:'science'};
  const categoryName=id=>legacy.categories.find(c=>c.id===id)?.name||id;
  const button=(label,action,id='')=>`<button type="button" data-exi-action="${esc(action)}" data-id="${esc(id)}">${esc(label)}</button>`;
  const note=text=>`<p class="exi-note">${text}</p>`;
  const numberMetric=p=>p?.kind==='private'?Number(value(p)):typeof p?.measure?.value==='number'?p.measure.value:typeof p?.value==='number'?p.value:null;
  const measureLabel=p=>p?.kind==='private'?'Ventes affichées':p?.measure?.label||'Indice illustratif';
  const measureUnit=p=>p?.kind==='private'?'€':p?.measure?.unit||'indice';
  let shell=null,workspaces=null,mapTools=null,restoringCamera=false;
  let year=2026,themeSymbol='points',themeSearch='',themeCategory='all';
  let activeThemes=new Set(legacy.defaultLayers),derived=new Map(),collectionId='',collections=[],watches=[];
  let lastSync=0,lastSignature='',relationId=null,chat=[],dataVersion=0;
  const safeRead=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}};
  const stored=safeRead('atlas-user-workspace-v1',{});
  collections=Array.isArray(stored.collections)?stored.collections.filter(c=>c&&typeof c.id==='string'&&Array.isArray(c.pointIds)).slice(0,30):[];
  collectionId=collections.some(c=>c.id===stored.activeCollection)?stored.activeCollection:collections[0]?.id||'';
  watches=Array.isArray(stored.watches)?stored.watches.filter(w=>w&&typeof w.id==='string'&&typeof w.pointId==='string').slice(0,80):[];
  function persist(){try{localStorage.setItem('atlas-user-workspace-v1',JSON.stringify({collections,activeCollection:collectionId,watches}));}catch{toast('Cet appareil ne permet pas la sauvegarde locale.');}}
  function convert(raw){
    if(raw.kind==='context')return {...raw,id:raw.id,kind:'city',value:0,city:raw.name,publicContext:true,sourceIds:[raw.sourceId],rawSpatial:raw,_atlasAdded:true};
    if(raw.kind==='entity'){
      const e=legacy.getEntity(raw.entityId||raw.id);
      return {...raw,...e,id:'LX-'+e.id,legacyId:e.id,kind:kindMap[raw.category]||'business',city:raw.placeName,value:e.quality,measure:{label:'Qualité documentaire simulée',value:e.quality,unit:'/100'},rawSpatial:raw,demo:true,_atlasTyped:true,_atlasAdded:true};
    }
    if(raw.kind==='signal')return {...raw,id:'SX-'+raw.id,legacyEventId:raw.id,kind:'news',city:raw.placeName,value:raw.severity==='high'?85:raw.severity==='medium'?55:25,measure:raw.metric,sourceIds:[raw.sourceId],rawSpatial:raw,demo:true,_atlasTyped:true,_atlasAdded:true};
    const s=spatial.atYear(raw,year);
    return {...s,id:'OBSX-'+raw.id,spatialId:raw.id,kind:kindMap[raw.category]||'science',city:raw.placeName,measure:s.metric,sourceIds:[raw.sourceId],rawSpatial:s,atlasObservation:true,demo:true,_atlasTyped:true,_atlasAdded:true};
  }
  function refreshData(){
    dataVersion++;
    const base=points.filter(p=>!p._atlasAdded),oldSelected=selected?.id;
    const cityNames=new Set(base.filter(p=>p.kind==='city').map(p=>norm(p.name)));
    const refs=spatial.contextPlaces.filter(p=>!cityNames.has(norm(p.name))||!base.some(c=>c.kind==='city'&&norm(c.name)===norm(p.name)&&spatial.distanceKm(c.lat,c.lon,p.lat,p.lon)<80));
    const all=[...refs,...spatial.entities,...spatial.signals,...spatial.observations].map(convert);
    derived=new Map(all.map(p=>[p.id,p]));
    points=base.concat(all.filter(p=>!p.atlasObservation||activeThemes.has(p.layerId)));
    if(oldSelected)selected=findPoint(oldSelected)||selected;
    pins=pins.map(p=>findPoint(p.id)||p);
    updateLayers();updateMetrics();dirty=true;
    for(const p of pins)enhanceCard(p);
    if(relationId)drawRelations(relationId,false);
    updateThemeBadge();workspaces?.refresh();
  }
  function findPoint(input){
    const id=typeof input==='object'?input?.id:input;
    if(!id)return null;
    return points.find(p=>p.id===id||p.legacyId===id)||derived.get(id)||derived.get('LX-'+id)||derived.get('SX-'+id)||derived.get('OBSX-'+id)||null;
  }
  function allPoints(){const result=points.slice(),ids=new Set(result.map(p=>p.id));for(const p of derived.values())if(!ids.has(p.id))result.push(p);return result;}
  function camera(){return {lat,lon,zoom,cx:CX,cy:CY,radius:R,flat:lens==='Carte',width:W,height:H};}
  function context(){return {points:allPoints(),allPoints:points,visible,selected,pins,active,month,place,lens,year,scene:sceneObject(),legacy,legacySpatial:spatial,dataVersion,collections,activeCollection:collectionId,zones:mapTools?.getState().zones||[],camera:camera(),value};}
  function mapContext(){return {points:points.filter(p=>p.kind==='city'||active.has(p.kind)),month,selected,active,camera:camera(),value};}
  function ensureVisible(p){if(!p)return;if(p.atlasObservation&&!activeThemes.has(p.layerId)){activeThemes.add(p.layerId);refreshData();}if(p.kind!=='city')active.add(p.kind);updateLayers();dirty=true;}
  function focusPoint(input,z){const p=findPoint(input)|| (typeof input==='object'?input:null);if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return;ensureVisible(p);focus(findPoint(p.id)||p,z||Math.max(1.7,Math.min(zoom,5)));}
  function pinPoint(input){const p=findPoint(input)|| (typeof input==='object'?input:null);if(p){ensureVisible(p);selected=p;pin(p);updateMetrics();}}
  function bind(root){root.querySelectorAll('[data-exi-action]').forEach(b=>b.onclick=()=>action(b.dataset.exiAction,{id:b.dataset.id}));}
  function showPanel(key,title,html){const el=panel(key,title,`<div class="exi-root">${html}</div>`);bind(el);return el;}
  function currentCollection(){return collections.find(c=>c.id===collectionId)||null;}
  function createCollection(name='Exploration du globe'){
    const c={id:'collection-'+Date.now().toString(36),name:String(name).trim().slice(0,80)||'Nouvelle collection',pointIds:[],createdAt:new Date().toISOString()};
    collections.push(c);collectionId=c.id;persist();return c;
  }
  function collect(input){const p=findPoint(input)||selected;if(!p){toast('Choisissez un objet sur le globe.');return;}
    const c=currentCollection()||createCollection();if(!c.pointIds.includes(p.id))c.pointIds.push(p.id);persist();toast('Conservé dans « '+c.name+' »');
    if(shell?.isPanelVisible('collections'))openCollections();workspaces?.refresh();
  }
  function openCollections(){
    const c=currentCollection(),items=c?.pointIds.map(id=>({id,p:findPoint(id)}))||[];
    const el=showPanel('collections','Mes collections',`<div class="exi-kicker">REPRENDRE SON EXPLORATION</div><h2>Les objets que vous gardez.</h2><p>Une collection relie vos lieux, dossiers, observations et établissements, sans changer de carte.</p><div class="exi-form-row"><select id="exi-collection-select" aria-label="Collection active"><option value="">Sans collection active</option>${collections.map(a=>`<option value="${esc(a.id)}" ${a.id===collectionId?'selected':''}>${esc(a.name)} · ${a.pointIds.length}</option>`).join('')}</select>${button('Nouvelle','new-collection')}</div>${c?`<label class="exi-field">Nom<input id="exi-collection-name" maxlength="80" value="${esc(c.name)}"></label>`:''}<div class="exi-actions">${button('Garder la sélection','collect')}${button('Garder les fiches','collect-pins')}${button('Préparer le dossier','reports')}</div><div class="exi-list">${items.length?items.map(({id,p})=>`<article><div><strong>${esc(p?.name||id)}</strong><small>${p?esc(p.kind==='private'?p.imported?'Import personnel':'Ventes de démonstration':p.kind==='city'?'Référentiel géographique':p.measure?`${num(p.measure.value)} ${p.measure.unit} · démonstration`:'Démonstration'):'Donnée indisponible · réimporter le fichier si nécessaire'}</small></div><div class="exi-actions">${p?button('Voir','focus',id)+button('Dossier','detail',id):''}${button('Retirer','remove-collection-item',id)}</div></article>`).join(''):'<div class="exi-empty">Épinglez un objet, puis choisissez « Garder ».</div>'}</div>${note('Les noms et identifiants des collections restent sur cet appareil. Les lignes de vos imports ne sont pas sauvegardées automatiquement.')}${c?button('Supprimer cette collection','delete-collection'):''}`);
    el.querySelector('#exi-collection-select').onchange=e=>{collectionId=e.target.value;persist();openCollections();workspaces.refresh();};
    const name=el.querySelector('#exi-collection-name');if(name)name.onchange=()=>{c.name=name.value.trim().slice(0,80)||c.name;persist();openCollections();};
  }
  function evaluateWatch(w){const p=findPoint(w.pointId),v=numberMetric(p);return {p,value:v,matched:!!w.enabled&&v!==null&&(w.operator==='below'?v<Number(w.threshold):v>Number(w.threshold)),missing:!p};}
  function addWatch(input){const p=findPoint(input)||selected;if(!p){openWatch();return;}if(numberMetric(p)===null||p.kind==='city'){toast('Choisissez une observation chiffrée ou un établissement.');openWatch();return;}
    let rule=watches.find(w=>w.pointId===p.id);if(!rule){rule={id:'watch-'+Date.now().toString(36),pointId:p.id,threshold:numberMetric(p),operator:p.kind==='private'?'below':'above',enabled:true};watches.push(rule);persist();}
    openWatch();toast('Règle ajoutée. Ajustez son seuil.');
  }
  function openWatch(){
    const states=watches.map(w=>({w,...evaluateWatch(w)}));
    const el=showPanel('watch','Mes veilles locales',`<div class="exi-kicker">SUIVRE UNE CONDITION</div><h2>Vos repères de vigilance.</h2><p>Les règles se réévaluent sur les données chargées, lorsque vous changez la période ou un seuil.</p><div class="exi-actions">${button('Suivre la sélection','watch-selected')}${button('Réévaluer maintenant','reevaluate')}</div><div class="exi-list">${states.length?states.map(({w,p,value:v,matched,missing})=>`<article data-watch="${esc(w.id)}"><div class="exi-rule-head"><strong>${esc(p?.name||w.pointId)}</strong><label class="exi-switch"><input type="checkbox" data-rule-enabled ${w.enabled?'checked':''} aria-label="Activer cette règle">Active</label></div><p class="exi-note">${esc(p?measureLabel(p)+' · '+measureUnit(p):'Import à recharger')}</p><div class="exi-form-row"><select data-rule-operator aria-label="Condition"><option value="above" ${w.operator==='above'?'selected':''}>Supérieur à</option><option value="below" ${w.operator==='below'?'selected':''}>Inférieur à</option></select><input type="number" step="any" data-rule-threshold aria-label="Seuil" value="${Number(w.threshold)||0}"></div><span class="exi-rule-status ${matched?'triggered':''}" data-rule-status>${missing?'Donnée indisponible':!w.enabled?'En pause':matched?'Condition atteinte':'Condition non atteinte'}${v===null?'':' · '+num(v)+' '+esc(measureUnit(p))}</span><div class="exi-actions">${button('Centrer','focus',w.pointId)}${button('Dossier','detail',w.pointId)}${button('Retirer','remove-watch',w.id)}</div></article>`).join(''):'<div class="exi-empty">Sélectionnez un objet chiffré pour créer votre première règle.</div>'}</div>${note('Évaluation locale pendant l’utilisation du prototype. Aucun agent distant, aucune notification en arrière-plan et aucune surveillance d’API ne sont activés.')}`);
    el.querySelectorAll('[data-watch]').forEach(row=>{const w=watches.find(a=>a.id===row.dataset.watch);row.querySelector('[data-rule-enabled]').onchange=e=>{w.enabled=e.target.checked;persist();updateWatchStatus();};row.querySelector('[data-rule-operator]').onchange=e=>{w.operator=e.target.value;persist();updateWatchStatus();};row.querySelector('[data-rule-threshold]').onchange=e=>{if(Number.isFinite(Number(e.target.value))){w.threshold=Number(e.target.value);persist();updateWatchStatus();}};});
  }
  function updateWatchStatus(){document.querySelectorAll('[data-watch]').forEach(row=>{const w=watches.find(a=>a.id===row.dataset.watch);if(!w)return;const e=evaluateWatch(w),label=row.querySelector('[data-rule-status]');label.textContent=(e.missing?'Donnée indisponible':!w.enabled?'En pause':e.matched?'Condition atteinte':'Condition non atteinte')+(e.value===null?'':' · '+num(e.value)+' '+measureUnit(e.p));label.classList.toggle('triggered',e.matched);});}
  function themeRows(el){
    const q=norm(themeSearch),layers=legacy.layers.filter(l=>(themeCategory==='all'||l.category===themeCategory)&&(!q||norm(l.name+' '+l.description+' '+categoryName(l.category)).includes(q)));
    el.querySelector('#exi-theme-count').textContent=`${activeThemes.size} thèmes actifs · ${activeThemes.size*24} observations · ${year}${year>2026?' · scénario synthétique':''}`;
    el.querySelector('#exi-theme-list').innerHTML=layers.map(l=>`<article class="exi-theme"><label><input type="checkbox" data-theme-id="${esc(l.id)}" ${activeThemes.has(l.id)?'checked':''}><span class="exi-color" style="background:${esc(l.color)}"></span><span><strong>${esc(l.name)}</strong><small>${esc(categoryName(l.category))} · ${esc(l.unit)} · 24 observations</small></span></label><p>${esc(l.description)}</p><div class="exi-actions">${button('Localiser','locate-theme',l.id)}${button('Source','theme-source',l.id)}</div></article>`).join('')||'<div class="exi-empty">Aucun thème dans ce filtre.</div>';
    el.querySelectorAll('[data-theme-id]').forEach(box=>box.onchange=()=>{const id=box.dataset.themeId;box.checked?activeThemes.add(id):activeThemes.delete(id);if(box.checked)active.add(kindMap[legacy.layers.find(l=>l.id===id).category]);refreshData();themeRows(el);});bind(el.querySelector('#exi-theme-list'));
  }
  function openThemes(){
    const el=showPanel('themes','Thèmes & observations',`<div class="exi-kicker">72 THÈMES · 12 FAMILLES</div><h2>Lire le monde, couche par couche.</h2><p>Les observations conservent leur unité, leur source et leur série. Choisissez les thèmes à superposer au globe.</p><input id="exi-theme-search" type="search" placeholder="Énergie, eau, économie, risques…" value="${esc(themeSearch)}" aria-label="Rechercher un thème"><div class="exi-form-row"><select id="exi-theme-family" aria-label="Famille de thèmes"><option value="all">Toutes les familles</option>${legacy.categories.map(c=>`<option value="${esc(c.id)}" ${themeCategory===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select><select id="exi-theme-symbol" aria-label="Représentation des observations"><option value="points">Repères</option><option value="bubbles">Cercles proportionnels</option><option value="columns">Colonnes</option></select></div><label class="exi-field">Année des observations <output id="exi-theme-year-label">${year}</output><input id="exi-theme-year" type="range" min="2018" max="2032" step="1" value="${year}"></label><div class="exi-actions">${button('Activer le filtre','all-themes')}${button('Tout masquer','no-themes')}${button('Composition initiale','default-themes')}</div><div class="exi-count" id="exi-theme-count"></div><div id="exi-theme-list" class="exi-list"></div>${note('Jeux synthétiques 2018–2032 ; après 2026, scénarios illustratifs. Cette année concerne ces observations uniquement. La chronologie du bas reste celle des ventes 2026. La taille des symboles est relative à chaque thème ; elle ne compare pas des unités différentes.')}`);
    el.querySelector('#exi-theme-search').oninput=e=>{themeSearch=e.target.value;themeRows(el);};
    el.querySelector('#exi-theme-family').onchange=e=>{themeCategory=e.target.value;themeRows(el);};
    const symbol=el.querySelector('#exi-theme-symbol');symbol.value=themeSymbol;symbol.onchange=()=>{themeSymbol=symbol.value;dirty=true;};
    const slider=el.querySelector('#exi-theme-year');slider.oninput=()=>{el.querySelector('#exi-theme-year-label').textContent=slider.value;};slider.onchange=()=>{year=Number(slider.value);refreshData();themeRows(el);};themeRows(el);
  }
  function updateThemeBadge(){const badge=document.getElementById('exi-theme-summary');if(badge)badge.textContent=`${activeThemes.size} thèmes · ${activeThemes.size*24} observations · ${year}`;}
  function drawThemeSymbols(context2d){
    if(themeSymbol==='points')return;
    const observations=points.filter(p=>p.atlasObservation&&active.has(p.kind)),ranges=new Map();
    for(const p of observations){const r=ranges.get(p.layerId)||[Infinity,-Infinity];r[0]=Math.min(r[0],p.value);r[1]=Math.max(r[1],p.value);ranges.set(p.layerId,r);}
    context2d.save();
    for(const p of observations){const [x,y,z]=project(p.lat,p.lon);if(z<.02||x<-50||y<-80||x>W+50||y>H+50)continue;const [lo,hi]=ranges.get(p.layerId),n=hi>lo?(p.value-lo)/(hi-lo):.5;context2d.strokeStyle=p.color;context2d.fillStyle=p.color;
      if(themeSymbol==='bubbles'){context2d.globalAlpha=.12;context2d.beginPath();context2d.arc(x,y,5+Math.sqrt(n)*17,0,Math.PI*2);context2d.fill();context2d.globalAlpha=.65;context2d.stroke();}
      else{context2d.globalAlpha=.6;context2d.lineWidth=4;context2d.beginPath();context2d.moveTo(x,y);context2d.lineTo(x,y-8-n*38);context2d.stroke();context2d.globalAlpha=.9;context2d.beginPath();context2d.arc(x,y-8-n*38,2.5,0,Math.PI*2);context2d.fill();}
    }context2d.restore();
  }
  let dossierOverlay=null;
  function showDossierOverlay(input){
    if(!input||typeof input!=='object')return false;
    const points=Array.isArray(input.points)?input.points.filter(p=>Number.isFinite(Number(p?.lat))&&Number.isFinite(Number(p?.lon))).slice(0,400):[];
    const communes=Array.isArray(input.communes)?input.communes.filter(c=>c&&(c.centre||Array.isArray(c.contour))).slice(0,60):[];
    const lines=Array.isArray(input.lines)?input.lines.filter(l=>l?.from&&l?.to).slice(0,80):[];
    if(!points.length&&!communes.length)return false;
    dossierOverlay={points,communes,lines,bbox:Array.isArray(input.bbox)?input.bbox:null,legend:Array.isArray(input.legend)?input.legend.slice(0,8):[],source:String(input.source||''),label:String(input.label||'Dossier métier')};
    dirty=true;return true;
  }
  function clearDossierOverlay(){dossierOverlay=null;dirty=true;}
  function drawDossierOverlay(context2d){
    if(!dossierOverlay)return;
    const colors={retenue:'#c9ff9a',concurrent:'#f6b26b',arret:'#8be2bd',depart:'#7ec8ff',cible:'#d5a6ff',entreprise:'#d5a6ff',commune:'#7fe3d4'};
    const projectPoint=(lon,lat)=>{const p=project(Number(lat),Number(lon));return p&&p[2]>0.02?{x:p[0],y:p[1]}:null;};
    context2d.save();context2d.lineJoin='round';context2d.lineCap='round';
    for(const c of dossierOverlay.communes){
      if(Array.isArray(c.contour)&&c.contour.length>=4){
        let ok=true;context2d.beginPath();c.contour.forEach((pt,i)=>{const q=projectPoint(pt[0],pt[1]);if(!q){ok=false;return;}if(i===0)context2d.moveTo(q.x,q.y);else context2d.lineTo(q.x,q.y);});
        if(ok){context2d.closePath();context2d.fillStyle=c.retenue?'rgba(201,255,154,.10)':'rgba(127,227,212,.06)';context2d.fill();context2d.strokeStyle=c.retenue?'rgba(201,255,154,.9)':'rgba(127,227,212,.7)';context2d.lineWidth=c.retenue?2:1.2;context2d.stroke();}
      }
      const ce=c.centre?projectPoint(c.centre.lon,c.centre.lat):null;
      if(ce&&c.retenue){context2d.beginPath();context2d.arc(ce.x,ce.y,9,0,Math.PI*2);context2d.strokeStyle='rgba(201,255,154,.55)';context2d.lineWidth=2;context2d.stroke();}
    }
    for(const l of dossierOverlay.lines){
      const a=projectPoint(l.from.lon,l.from.lat),b=projectPoint(l.to.lon,l.to.lat);if(!a||!b)continue;
      context2d.beginPath();context2d.moveTo(a.x,a.y);context2d.lineTo(b.x,b.y);
      context2d.strokeStyle='rgba(6,18,24,.88)';context2d.lineWidth=5;context2d.stroke();
      context2d.strokeStyle='#f6b26b';context2d.lineWidth=2.2;context2d.stroke();
    }
    for(const p of dossierOverlay.points){
      const q=projectPoint(p.lon,p.lat);if(!q)continue;
      const color=colors[p.kind]||'#f6b26b';
      context2d.beginPath();context2d.arc(q.x,q.y,p.kind==='concurrent'||p.kind==='entreprise'?3.8:5.5,0,Math.PI*2);
      context2d.fillStyle='rgba(6,18,24,.9)';context2d.fill();
      context2d.beginPath();context2d.arc(q.x,q.y,p.kind==='concurrent'||p.kind==='entreprise'?2.4:3.6,0,Math.PI*2);
      context2d.fillStyle=color;context2d.fill();
      if(['arret','depart','cible'].includes(p.kind)&&p.label){
        const text=String(p.label).slice(0,32);context2d.font='600 11px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';context2d.textBaseline='middle';
        context2d.lineWidth=3;context2d.strokeStyle='rgba(6,18,24,.92)';context2d.strokeText(text,q.x+9,q.y-8);context2d.fillStyle='#eaf7f4';context2d.fillText(text,q.x+9,q.y-8);
      }
    }
    for(const c of dossierOverlay.communes){
      if(!c.retenue||!c.centre)continue;const q=projectPoint(c.centre.lon,c.centre.lat);if(!q)continue;
      const text=String(c.nom||'commune retenue').slice(0,32);context2d.font='700 12px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';context2d.textBaseline='middle';
      context2d.lineWidth=3.2;context2d.strokeStyle='rgba(6,18,24,.92)';context2d.strokeText(text,q.x+11,q.y+12);context2d.fillStyle='#c9ff9a';context2d.fillText(text,q.x+11,q.y+12);
    }
    if(dossierOverlay.legend.length){
      const compact=W<750;const lineH=15;const boxW=Math.min(compact?236:290,W-24);
      const srcLines=dossierOverlay.source?Math.min(3,Math.ceil(dossierOverlay.source.length/(compact?44:58))):0;
      const boxH=22+dossierOverlay.legend.length*lineH+srcLines*12+8;
      const bx=12,by=compact?64:76;
      context2d.fillStyle='rgba(4,16,22,.88)';context2d.strokeStyle='rgba(127,227,212,.45)';context2d.lineWidth=1;
      context2d.beginPath();context2d.roundRect(bx,by,boxW,boxH,8);context2d.fill();context2d.stroke();
      context2d.font='700 10px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';context2d.textBaseline='middle';
      context2d.fillStyle='#eaf7f4';context2d.fillText(String(dossierOverlay.label).slice(0,compact?38:50),bx+10,by+13);
      let ly=by+28;context2d.font='11px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
      for(const item of dossierOverlay.legend){
        context2d.beginPath();context2d.arc(bx+15,ly,4,0,Math.PI*2);context2d.fillStyle=item.couleur||'#8be2bd';context2d.fill();
        context2d.fillStyle='#d7ece8';context2d.fillText(String(item.label||'').slice(0,compact?34:44),bx+25,ly);ly+=lineH;
      }
      if(dossierOverlay.source){
        context2d.font='10px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';context2d.fillStyle='#9dbfb9';
        const chars=compact?50:64;const txt=dossierOverlay.source;
        for(let i=0;i<srcLines;i++){context2d.fillText(txt.slice(i*chars,(i+1)*chars),bx+10,ly+i*12+2);}
      }
    }
    context2d.restore();
  }
  let routeOverlay=null;
  function showRoute(input){
    if(!input)return false;
    const geometry=input.geometry&&typeof input.geometry==='object'?input.geometry:null;
    const lines=[];
    if(geometry?.type==='LineString'&&Array.isArray(geometry.coordinates))lines.push(geometry.coordinates);
    else if(geometry?.type==='MultiLineString'&&Array.isArray(geometry.coordinates))for(const part of geometry.coordinates)if(Array.isArray(part))lines.push(part);
    else if(Array.isArray(input.coordinates))lines.push(input.coordinates);
    const origin=input.origin&&Number.isFinite(Number(input.origin.lat))&&Number.isFinite(Number(input.origin.lon))?{lat:Number(input.origin.lat),lon:Number(input.origin.lon),label:input.origin.label||null}:null;
    const destination=input.destination&&Number.isFinite(Number(input.destination.lat))&&Number.isFinite(Number(input.destination.lon))?{lat:Number(input.destination.lat),lon:Number(input.destination.lon),label:input.destination.label||null}:null;
    if(origin&&(!lines.length))lines.push([[origin.lon,origin.lat],[destination?.lon??origin.lon,destination?.lat??origin.lat]]);
    if(!lines.length)return false;
    routeOverlay={lines,origin,destination,label:String(input.label||'Trajet')};
    dirty=true;return true;
  }
  function clearRoute(){routeOverlay=null;dirty=true;}
  function drawRoute(context2d){
    if(!routeOverlay)return;
    const {lines,origin,destination,label}=routeOverlay;
    const RAD=Math.PI/180;
    context2d.save();
    context2d.lineJoin='round';context2d.lineCap='round';
    for(const part of lines){
      let started=false;
      for(const point of part||[]){
        const lon=Number(point?.[0]),lat=Number(point?.[1]);
        if(!Number.isFinite(lon)||!Number.isFinite(lat))continue;
        const [x,y,z]=project(lat,lon);
        if(!(z>0.02)){started=false;continue;}
        if(!started){context2d.beginPath();context2d.moveTo(x,y);started=true;}
        else context2d.lineTo(x,y);
      }
      if(started){
        context2d.strokeStyle='rgba(6,18,24,.88)';context2d.lineWidth=5.5;context2d.stroke();
        context2d.strokeStyle='#f6b26b';context2d.lineWidth=2.6;context2d.stroke();
      }
    }
    const marker=(pt,color,glyph)=>{
      if(!pt)return;
      const [x,y,z]=project(pt.lat,pt.lon);
      if(!(z>0.02))return;
      context2d.beginPath();context2d.arc(x,y,6,0,Math.PI*2);
      context2d.fillStyle='rgba(6,18,24,.9)';context2d.fill();
      context2d.beginPath();context2d.arc(x,y,4.2,0,Math.PI*2);
      context2d.fillStyle=color;context2d.fill();
      if(pt.label){
        const text=glyph?`${glyph} ${pt.label}`:pt.label;
        context2d.font='600 12px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
        context2d.textBaseline='middle';
        const tx=x+10,ty=y-10;
        context2d.lineWidth=3.2;context2d.strokeStyle='rgba(6,18,24,.92)';context2d.strokeText(text,tx,ty);
        context2d.fillStyle='#eaf7f4';context2d.fillText(text,tx,ty);
      }
    };
    marker(origin,'#8be2bd','Départ');
    marker(destination,'#f6b26b','Arrivée');
    if(label&&origin){
      const [x,y,z]=project(origin.lat,origin.lon);
      if(z>0.02){
        context2d.font='700 12px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';
        context2d.textBaseline='middle';
        context2d.lineWidth=3.2;context2d.strokeStyle='rgba(6,18,24,.92)';context2d.strokeText(label,x+10,y+13);
        context2d.fillStyle='#f6b26b';context2d.fillText(label,x+10,y+13);
      }
    }
    context2d.restore();
  }
  function drawRelations(input,withPanel=true){
    const p=findPoint(input)||selected,e=legacy.getEntity(p?.legacyId||String(input||'').replace(/^LX-/,''));
    if(!e){if(p?.rawSpatial?.entityId)return drawRelations(p.rawSpatial.entityId,withPanel);if(withPanel)workspaces.open('relations',p?.id);return;}
    relationId=e.id;const center=findPoint(e.id),edges=legacy.relations.filter(r=>r.source===e.id||r.target===e.id).map(r=>({...r,from:findPoint(r.source),to:findPoint(r.target),label:legacy.relationTypes[r.type]||r.type,inferred:true})).filter(r=>r.from&&r.to);
    mapTools.setRelations({center,edges});if(center)ensureVisible(center);if(withPanel)workspaces.open('relations',e.id);dirty=true;
  }
  function openObjectCompare(input){
    const chosen=[findPoint(input),selected,...pins].filter(Boolean),unique=[...new Map(chosen.map(p=>[p.id,p])).values()].slice(0,4);
    const el=showPanel('object-compare','Comparer les fiches',`<div class="exi-kicker">LECTURE CÔTE À CÔTE</div><h2>Comparer sans perdre le lieu.</h2><p>Les fiches épinglées composent cette comparaison. Les valeurs gardent leur unité et leur nature.</p>${unique.length?`<div class="exi-compare">${unique.map(p=>`<article><strong>${esc(p.name)}</strong><small>${esc(p.country||'')}</small><dl><dt>Nature</dt><dd>${p.imported?'Import personnel':p.kind==='city'?'Géographie de référence':'Démonstration'}</dd><dt>${esc(p.kind==='city'?'Coordonnées':measureLabel(p))}</dt><dd>${p.kind==='city'?num(p.lat,3)+'°, '+num(p.lon,3)+'°':num(numberMetric(p))+' '+esc(measureUnit(p))}</dd>${p.legacyId?`<dt>Exposition simulée</dt><dd>${num(p.risk)}/100</dd>`:''}${p.kind==='private'?`<dt>Stock déclaré</dt><dd>${num(p.stock,0)}</dd>`:''}<dt>Sources rattachées</dt><dd>${p.sourceIds?.length||0}</dd></dl>${button('Centrer','focus',p.id)}${button('Dossier','detail',p.id)}</article>`).join('')}</div>`:'<div class="exi-empty">Épinglez deux objets sur la carte pour les comparer ici.</div>'}<div class="exi-actions">${button('Actualiser les fiches','compare')}${button('Comparer deux zones','compare-zones')}${button('Ventes par ville','compare-sales')}</div>${note('Un indice d’exposition, une capacité et un chiffre d’affaires ne sont pas additionnés ni classés sur une échelle commune.')}`);return el;
  }
  function assistantReply(query){
    const q=norm(query),placeMatch=points.filter(p=>p.kind==='city'&&norm(p.name).length>3&&q.includes(norm(p.name))).sort((a,b)=>b.name.length-a.name.length)[0];
    let response='',actions=[];
    if(placeMatch){focusPoint(placeMatch,2.7);response=`La scène est centrée sur ${placeMatch.name}. `;}
    if(/source|preuve|origine|fiab/.test(q)){response+='La géographie de référence, les mesures synthétiques et vos imports sont distingués dans les dossiers. Ouvrez les pièces rattachées pour connaître les limites.';actions=[['Voir les sources','sources'],['Dossier sélectionné','detail']];}
    else if(/relation|dependance|fournisseur|reseau/.test(q)){response+='Je peux relier le dossier sélectionné à ses partenaires fictifs et afficher ces liens dans le même globe.';actions=[['Relations sur le globe','map-relations'],['Ouvrir le dossier','detail']];}
    else if(/mesur|distance/.test(q)){response+='Choisissez deux points sur le globe : la distance géodésique sera calculée et le tracé restera dans la scène.';actions=[['Tracer une mesure','measure']];}
    else if(/compar|zone|perimetre/.test(q)){response+='Dessinez les périmètres pour comparer les objets actifs et les ventes connues. Les zones suivent vos couches et la période affichée.';actions=[['Dessiner une zone','zone'],['Comparer deux zones','compare-zones'],['Comparer les fiches','compare']];}
    else if(/vente|stock|marche|distrib|compta|chiffre/.test(q)){const rows=(window.atlasSalesRows?.()||points.filter(p=>p.kind==='private'&&p.imported)).filter(p=>!selected?.country||p.country===selected.country),total=rows.reduce((s,p)=>s+value(p),0),low=rows.filter(p=>p.stock<120&&value(p)>35000);response+=rows.length?`${rows.length} lignes importées · ${selected?.country||'tous pays'} · ${money(total)}. ${low.length} répondent à la règle indicative stock < 120 et ventes > 35 000 €. Données fictives exclues.`:'Aucune vente importée dans ce périmètre. Importe tes données ou change de pays.';actions=[['Afficher mes ventes','private'],['Opportunités de stock','opportunities'],['Importer mes données','import']];}
    else if(/chaleur|heatmap|densite|flux|vent|courant|parcelle|frontiere|colonne/.test(q)){response+='Les représentations sont composables : choisissez la métrique, les couches et l’opacité. Les thèmes détaillés conservent leurs unités dans leurs fiches.';actions=[['Composer la carte','representations'],['Choisir les thèmes','themes']];}
    else if(/theme|energie|eau|climat|population|economie/.test(q)){response+=`${activeThemes.size} thèmes sont actifs parmi les 72 thèmes de démonstration. Leurs observations disposent d’une série synthétique de 2018 à 2032.`;actions=[['Parcourir les thèmes','themes'],['Sources & provenance','sources']];}
    else if(/rapport|dossier|export|collection/.test(q)){response+='Gardez les objets utiles dans une collection puis composez un dossier avec leurs sources, la scène et les zones que vous avez tracées.';actions=[['Mes collections','collections'],['Préparer un dossier','reports']];}
    else if(/signal|evenement|veille/.test(q)){response+='Le fil contient 36 événements de démonstration. Vos règles de veille sont évaluées localement pendant cette session.';actions=[['Voir les signaux','signals'],['Mes règles','watch']];}
    else{response+=`Contexte : ${selected?.name||place}. ${visible.length} objets sont actuellement projetés dans le champ. Je peux vous guider vers les dossiers, couches, mesures et données personnelles.`;actions=[['Explorer les dossiers','directory'],['Choisir les thèmes','themes'],['Autour de la scène','nearby']];}
    chat.push({query,response,actions});if(chat.length>12)chat.shift();renderChat();
  }
  function renderChat(){const el=document.getElementById('exi-chat');if(!el)return;el.innerHTML=chat.map(turn=>`<article><p class="exi-user-query">${esc(turn.query)}</p><p>${esc(turn.response)}</p><div class="exi-actions">${turn.actions.map(([label,id])=>button(label,id)).join('')}</div></article>`).join('')||'<div class="exi-empty">« Compare mes distributeurs autour de Paris »<br>« Montre les liens de ce dossier »<br>« Quelles sources expliquent ces valeurs ? »</div>';bind(el);el.scrollTop=el.scrollHeight;}
  function openAssistant(pref=''){
    const el=showPanel('ai','ATLAS IA · dans la scène',`<div class="exi-kicker">ASSISTANT LOCAL À RÈGLES</div><h2>Votre question, dans ce contexte.</h2><p class="exi-note">${esc(selected?.name||place)} · ${labels[month]} 2026. Cette version oriente et calcule à partir des données locales ; aucun modèle distant n’est connecté.</p><div class="exi-chat" id="exi-chat" aria-live="polite"></div><div class="exi-form-row"><input id="exi-question" placeholder="Interroger la scène…" aria-label="Question à ATLAS"><button id="exi-ask" type="button">Explorer ↗</button></div><div class="exi-actions"><button data-exi-prompt="Montre les relations de ce dossier">Relations</button><button data-exi-prompt="Quelles sources expliquent ces valeurs ?">Preuves</button><button data-exi-prompt="Compare les zones">Comparer</button></div>`);
    const ask=()=>{const input=el.querySelector('#exi-question'),q=input.value.trim();if(q){input.value='';assistantReply(q);}};el.querySelector('#exi-ask').onclick=ask;el.querySelector('#exi-question').onkeydown=e=>{if(e.key==='Enter')ask();};el.querySelectorAll('[data-exi-prompt]').forEach(b=>b.onclick=()=>assistantReply(b.dataset.exiPrompt));renderChat();if(pref)assistantReply(pref);
  }
  function restoreCamera(snapshot){if(!snapshot?.camera)return;restoringCamera=true;const cartography=window.ATLAS_CARTOGRAPHY?.getState();if(snapshot.lens&&snapshot.lens!==lens){setLens(snapshot.lens);if(cartography)window.ATLAS_CARTOGRAPHY.restore(cartography);}month=snapshot.month??month;selected=findPoint(snapshot.selectedId)||null;place=snapshot.place||'Votre cadrage';$('placeLabel').textContent=place;const c=snapshot.camera,dl=((c.lon-lon+540)%360)-180;anim={t:performance.now(),a:lat,b:c.lat,c:lon,d:lon+dl,z:zoom,zz:c.zoom};const timeline=$('time');if(timeline)timeline.value=month;updateMetrics();dirty=true;restoringCamera=false;}
  function focusZone(target={}){
    const targetLat=Number(target.lat),targetLon=Number(target.lon),targetZoom=Number(target.zoom);
    if(!Number.isFinite(targetLat)||!Number.isFinite(targetLon)||Math.abs(targetLat)>90||Math.abs(targetLon)>180)return false;
    window.ATLAS_EXPERIENCE?.beforeCameraChange?.();
    place=String(target.label||target.place||'Zone analysée').slice(0,120);
    const labelEl=$('placeLabel');if(labelEl)labelEl.textContent=place;
    const dl=((targetLon-lon+540)%360)-180;
    anim={t:performance.now(),a:lat,b:targetLat,c:lon,d:lon+dl,z:zoom,zz:Number.isFinite(targetZoom)&&targetZoom>0?targetZoom:zoom};
    updateMetrics();dirty=true;return true;
  }
  function startTool(mode){shell.minimizeAll();mapTools.start(mode);drag=null;anim=null;$('tooltip').style.display='none';over.style.cursor='crosshair';dirty=true;}
  function action(name,payload={}){
    const id=payload.id||payload.entityId,p=findPoint(id)||payload.point||selected;
    switch(name){
      case 'signals':return workspaces.open('signals');
      case 'directory':case 'entities':return workspaces.open('entities');
      case 'detail':return p && window.atlasInfoCard ? window.atlasInfoCard(payload.point||p) : p?workspaces.open('detail',p.id):workspaces.open('entities');
      case 'relations':return workspaces.open('relations',p?.legacyId||p?.id);
      case 'map-relations':return drawRelations(p?.legacyId||p?.id);
      case 'sources':return workspaces.open('sources',payload);
      case 'reports':return workspaces.open('reports');
      case 'themes':return openThemes();
      case 'legacy-layer':case 'locate-theme':{const l=legacy.layers.find(l=>l.id===id);if(!l)return;activeThemes.add(id);active.add(kindMap[l.category]);refreshData();const candidates=points.filter(p=>p.layerId===id),nearest=candidates.sort((a,b)=>spatial.distanceKm(a.lat,a.lon,lat,lon)-spatial.distanceKm(b.lat,b.lon,lat,lon))[0];if(nearest){focusPoint(nearest,2.3);pinPoint(nearest);}return;}
      case 'theme-source':{const l=legacy.layers.find(l=>l.id===id);if(l)workspaces.open('sources',{id:l.sourceId});return;}
      case 'all-themes':legacy.layers.filter(l=> (themeCategory==='all'||l.category===themeCategory)&&(!themeSearch||norm(l.name+' '+l.description+' '+categoryName(l.category)).includes(norm(themeSearch)))).forEach(l=>{activeThemes.add(l.id);active.add(kindMap[l.category]);});refreshData();return openThemes();
      case 'no-themes':activeThemes.clear();refreshData();return openThemes();
      case 'default-themes':activeThemes=new Set(legacy.defaultLayers);refreshData();return openThemes();
      case 'collections':return openCollections();
      case 'new-collection':createCollection('Exploration '+(collections.length+1));return openCollections();
      case 'collect':return collect(id);
      case 'collect-pins':{if(!pins.length){toast('Épinglez d’abord des fiches sur le globe.');return;}const c=currentCollection()||createCollection();pins.forEach(p=>{if(!c.pointIds.includes(p.id))c.pointIds.push(p.id);});persist();return openCollections();}
      case 'remove-collection-item':{const c=currentCollection();if(c)c.pointIds=c.pointIds.filter(v=>v!==id);persist();return openCollections();}
      case 'delete-collection':collections=collections.filter(c=>c.id!==collectionId);collectionId=collections[0]?.id||'';persist();return openCollections();
      case 'watch':return id?addWatch(id):openWatch();
      case 'watch-selected':return addWatch(selected?.id);
      case 'remove-watch':watches=watches.filter(w=>w.id!==id);persist();return openWatch();
      case 'reevaluate':updateWatchStatus();return toast('Règles réévaluées sur les données chargées.');
      case 'measure':return startTool('measure');
      case 'zone':return startTool('circle');
      case 'rectangle':return startTool('rectangle');
      case 'compare-zones':return startTool('compare');
      case 'spatial-results':return mapTools.openPanel();
      case 'compare':return openObjectCompare(id);
      case 'compare-sales':return comparePanel();
      case 'private':setLens('Mes ventes');return privatePanel();
      case 'import':return openImport();
      case 'ai':if(p)selected=p;return openAssistant(payload.prompt||'');
      case 'representations':shell.minimizeAll();return document.getElementById('cartography-quick')?.click();
      case 'layers':document.getElementById('edgeLayers')?.classList.add('open');return;
      case 'save-scene':return saveScene();
      case 'focus':return focusPoint(id);
      case 'pin':return pinPoint(id);
      case 'home':return home();
      case 'nearby':return nearbyPanel();
      case 'opportunities':return opportunityPanel();
      case 'clear-selection':selected=null;mapTools.setRelations(null);relationId=null;updateMetrics();dirty=true;return;
      case 'shell-card-moved':dirty=true;return;
      default:return;
    }
  }
  function enhanceCard(p){
    if(!p?._atlasTyped)return;const el=$('card-'+p.id);if(!el)return;
    const kv=el.querySelector('.kv');if(kv&&p.measure)kv.innerHTML=`<span>${esc(p.measure.label)}</span><b>${esc(num(p.measure.value))} ${esc(p.measure.unit)}</b>`;
    el.querySelector('.spark')?.remove();const caption=el.querySelector(':scope > small:last-child');if(caption)caption.textContent=p.atlasObservation?`${p.year||year} · ${p.year>2026?'Scénario':'Série'} synthétique`:p.legacyId?'Organisation fictive · dossier documenté dans le jeu':'Événement fictif · '+(p.rawSpatial.date||'');
    if(!el.querySelector('[data-exi-card-keep]')){const keep=document.createElement('button');keep.type='button';keep.dataset.exiCardKeep='';keep.textContent='Garder';keep.onclick=()=>collect(p.id);el.querySelector('.actions')?.append(keep);}
    const dossier=el.querySelector('[data-act=detail]');if(dossier)dossier.onclick=()=>window.atlasInfoCard(p);
  }
  const originalPin=pin,originalDetail=detail;
  pin=function(p){originalPin(p);enhanceCard(p);if(selected?.id===p.id)window.atlasInfoCard?.(p);};
  detail=function(p){if(window.atlasInfoCard)return window.atlasInfoCard(p);if(p?._atlasAdded||p?.imported)return workspaces.open('detail',p.id);return originalDetail(p);};
  aiPanel=function(pref=''){return openAssistant(pref);};
  refreshData();
  shell=window.AtlasExperienceShell.create({getContext:()=>({selected,pins,camera:camera(),place,lens,month,animating:!!anim,dragging:!!drag}),onAction:action,restoreCamera});
  mapTools=window.AtlasMapTools.create({getContext:mapContext,panel,requestRender:()=>{dirty=true;},onResult:()=>{over.style.cursor='';workspaces?.refresh();},onReport:()=>workspaces?.open('reports'),onFocus:p=>{focus({id:'zone-focus',name:p.place||'Votre zone',lat:p.lat,lon:p.lon},p.zoom);},onPoint:p=>{pinPoint(p);workspaces.open('detail',p.id);},minimizePanel:key=>shell.minimize?.(key)});
  workspaces=window.AtlasExperienceWorkspaces.mount({getContext:context,panel,focusPoint,pinPoint,showRelations:id=>drawRelations(id,false),toast,onAction:action});
  const themeLink=document.createElement('button');themeLink.id='exi-theme-summary';themeLink.className='exi-theme-summary';themeLink.type='button';themeLink.onclick=openThemes;document.querySelector('#edgeLayers .tray')?.append(themeLink);updateThemeBadge();
  function dismissEdge(edge){
    if(!edge)return;edge.classList.remove('open');edge.classList.add('ex-edge-dismissed');
    edge.querySelector('.trigger')?.setAttribute('aria-expanded','false');
    if(edge.contains(document.activeElement))document.activeElement.blur();
    edge.addEventListener('pointerleave',()=>edge.classList.remove('ex-edge-dismissed'),{once:true});
  }
  document.querySelectorAll('.edge').forEach(edge=>{
    edge.querySelector('.trigger')?.addEventListener('pointerdown',()=>edge.classList.remove('ex-edge-dismissed'));
    edge.addEventListener('click',e=>{
      if(e.target.closest('.trigger')){if(!edge.classList.contains('open'))dismissEdge(edge);return;}
      if(e.target.closest('.tray button'))dismissEdge(edge);
    });
  });
  document.querySelectorAll('#cartography-quick,#cartography-legend > button').forEach(b=>b.addEventListener('click',()=>shell.minimizeAll(),true));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mapTools.isActive()){mapTools.cancel();over.style.cursor='';e.preventDefault();e.stopImmediatePropagation();}},true);
  window.ATLAS_EXPERIENCE={
    action,getContext:context,focusZone,showRoute,clearRoute,notifyDataChange(){dataVersion++;workspaces?.refresh();dirty=true;},getState:()=>({themes:[...activeThemes],observationYear:year,themeSymbol,spatial:mapTools.getState(),relationId}),
    restore(saved){if(!saved)return;activeThemes=new Set((Array.isArray(saved.themes)?saved.themes:legacy.defaultLayers).filter(id=>legacy.layers.some(l=>l.id===id)));year=Math.max(2018,Math.min(2032,Number(saved.observationYear)||2026));themeSymbol=['points','bubbles','columns'].includes(saved.themeSymbol)?saved.themeSymbol:'points';refreshData();mapTools.restore(saved.spatial||{});relationId=saved.relationId||null;if(relationId)drawRelations(relationId,false);dirty=true;},
    tick(t){shell.tick(t);if(t-lastSync<600)return;lastSync=t;const signature=[month,year,points.length,selected?.id,pins.map(p=>p.id).join(','),[...active].join(',')].join('|');if(signature!==lastSignature){lastSignature=signature;updateWatchStatus();}if(!anim&&!drag)workspaces.refresh();},
    draw(context2d){drawDossierOverlay(context2d);drawThemeSymbols(context2d);drawRoute(context2d);mapTools.renderOverlay(context2d,{...camera(),project:(a,b)=>{const p=project(a,b);return {x:p[0],y:p[1],z:p[2]};}});},
    showDossierOverlay,clearDossierOverlay,getDossierOverlay:()=>dossierOverlay,
    pointer(type,event){const consumed=mapTools.onPointerEvent(type,event,camera());if(consumed){dirty=true;if(!mapTools.isActive())over.style.cursor='';}return consumed;},
    hoverAt(event){if(mapTools.isActive())return true;const p=getPoint(event.clientX,event.clientY);if(!p?._atlasTyped)return false;hover=p;const tip=$('tooltip');tip.innerHTML=`<div class="mono accent">${p.legacyId?'DOSSIER FICTIF':p.legacyEventId?'SIGNAL DE DÉMONSTRATION':'OBSERVATION SYNTHÉTIQUE'}</div><strong>${esc(p.name)}</strong><div>${esc(num(p.measure.value))} ${esc(p.measure.unit)}</div><small>${p.atlasObservation?`${p.year||year} · `:''}${esc(p.measure.label)} · cliquer pour épingler</small>`;tip.style.display='block';tip.style.left=Math.min(W-245,event.clientX+17)+'px';tip.style.top=Math.max(12,Math.min(H-130,event.clientY+17))+'px';return true;},
    registerPanel(el,key,title){return shell.registerPanel(el,key,title,{onClose:()=>{panels.delete(key);el.remove();}});},
    beforeCameraChange(){if(!restoringCamera)shell.beforeCameraChange();},positionCard:(id,rect)=>shell.positionCard(id,rect),shell,mapTools,workspaces
  };
  // Existing panels, if any, become part of the same continuity layer.
  for(const [key,el] of panels)window.ATLAS_EXPERIENCE.registerPanel(el,key,el.querySelector('header strong')?.textContent||key);
  dirty=true;
})();
