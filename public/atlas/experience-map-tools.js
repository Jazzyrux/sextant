/* ATLAS: local user geometry, geodesic measurements and comparable areas.
   No network calls, no animation loop, no road routing or predictive model. */
(function (global) {
  'use strict';
  const EARTH = 6371.0088, RAD = Math.PI / 180, DEG = 180 / Math.PI;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const wrap = lon => ((lon + 540) % 360 + 360) % 360 - 180;
  const clone = value => JSON.parse(JSON.stringify(value));
  const number = (value,digits=0) => new Intl.NumberFormat('fr-FR',{maximumFractionDigits:digits}).format(value);
  const point = p => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) && Math.abs(Number(p.lat))<=90 ? {lat:Number(p.lat),lon:wrap(Number(p.lon))} : null;
  const lengthLabel = km => km < 1 ? number(km*1000) + ' m' : number(km,km<10?1:0) + ' km';
  const areaLabel = km2 => km2 < .01 ? number(km2*1e6) + ' m²' : km2 < 1 ? number(km2*100,1) + ' ha' : number(km2,km2<10?1:0) + ' km²';
  const familyNames = {city:'Repères géographiques',business:'Entreprises',trade:'Commerce',energy:'Énergie',mobility:'Mobilité',climate:'Climat',nature:'Nature',realestate:'Immobilier',jobs:'Emploi',infra:'Infrastructures',news:'Actualités',science:'Sciences',private:'Mes données privées'};
  const colors = ['#a9edb7','#c4b0f8'];
  function distance(a,b) {
    const dlat=(b.lat-a.lat)*RAD,dlon=wrap(b.lon-a.lon)*RAD;
    const h=Math.sin(dlat/2)**2+Math.cos(a.lat*RAD)*Math.cos(b.lat*RAD)*Math.sin(dlon/2)**2;
    return 2*EARTH*Math.asin(Math.sqrt(clamp(h,0,1)));
  }
  function destination(c,bearing,km) {
    const a=c.lat*RAD,b=c.lon*RAD,d=km/EARTH,t=bearing*RAD;
    const la=Math.asin(clamp(Math.sin(a)*Math.cos(d)+Math.cos(a)*Math.sin(d)*Math.cos(t),-1,1));
    const lo=b+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(a),Math.cos(d)-Math.sin(a)*Math.sin(la));
    return {lat:la*DEG,lon:wrap(lo*DEG)};
  }
  function interpolate(a,b,t) {
    const v=p=>[Math.cos(p.lat*RAD)*Math.cos(p.lon*RAD),Math.cos(p.lat*RAD)*Math.sin(p.lon*RAD),Math.sin(p.lat*RAD)];
    const x=v(a),y=v(b),omega=Math.acos(clamp(x.reduce((sum,n,i)=>sum+n*y[i],0),-1,1)),sin=Math.sin(omega);
    if(Math.abs(sin)<1e-6)return {lat:a.lat+(b.lat-a.lat)*t,lon:wrap(a.lon+wrap(b.lon-a.lon)*t)};
    const p=x.map((n,i)=>n*Math.sin((1-t)*omega)/sin+y[i]*Math.sin(t*omega)/sin);
    return {lat:Math.atan2(p[2],Math.hypot(p[0],p[1]))*DEG,lon:wrap(Math.atan2(p[1],p[0])*DEG)};
  }
  function rectangle(a,b) {
    const south=Math.min(a.lat,b.lat),north=Math.max(a.lat,b.lat),span=wrap(b.lon-a.lon);
    const west=span>=0?a.lon:b.lon,east=wrap(west+Math.abs(span));
    return {south,north,west,east,width:Math.abs(span),center:{lat:(south+north)/2,lon:wrap(west+Math.abs(span)/2)}};
  }
  function area(zone) {
    if(zone.type==='circle')return 2*Math.PI*EARTH**2*(1-Math.cos(zone.radiusKm/EARTH));
    const box=rectangle(zone.a,zone.b);
    return EARTH**2*box.width*RAD*Math.abs(Math.sin(box.north*RAD)-Math.sin(box.south*RAD));
  }
  function contains(zone,p) {
    if(zone.type==='circle')return distance(zone.center,p)<=zone.radiusKm+1e-7;
    const box=rectangle(zone.a,zone.b);
    return p.lat>=box.south && p.lat<=box.north && Math.abs(wrap(p.lon-box.center.lon))<=box.width/2+1e-8;
  }
  function boundary(zone) {
    if(zone.type==='circle')return Array.from({length:97},(_,i)=>destination(zone.center,i*360/96,zone.radiusKm));
    const box=rectangle(zone.a,zone.b),out=[];
    for(let i=0;i<=24;i++)out.push({lat:box.south,lon:wrap(box.west+box.width*i/24)});
    for(let i=1;i<=24;i++)out.push({lat:box.south+(box.north-box.south)*i/24,lon:box.east});
    for(let i=1;i<=24;i++)out.push({lat:box.north,lon:wrap(box.west+box.width*(1-i/24))});
    for(let i=1;i<=24;i++)out.push({lat:box.north-(box.north-box.south)*i/24,lon:box.west});
    return out;
  }
  function centerOf(zone){return zone.type==='circle'?zone.center:rectangle(zone.a,zone.b).center;}
  function clipLongitude(points,limit,greater) {
    const result=[];
    for(let i=0;i<points.length;i++) {
      const a=points[i],b=points[(i+1)%points.length],ain=greater?a[0]>=limit:a[0]<=limit,bin=greater?b[0]>=limit:b[0]<=limit;
      if(ain)result.push(a);
      if(ain!==bin){const t=(limit-a[0])/(b[0]-a[0]);result.push([limit,a[1]+(b[1]-a[1])*t]);}
    }
    return result;
  }
  function polygonGeometry(zone) {
    const center=centerOf(zone),ring=boundary(zone).slice(0,-1).map(p=>[center.lon+wrap(p.lon-center.lon),p.lat]);
    const polygons=[];
    for(const shift of [-360,0,360]){
      let clipped=clipLongitude(ring,-180+shift,true);if(clipped.length<3)continue;
      clipped=clipLongitude(clipped,180+shift,false);if(clipped.length<3)continue;
      const translated=clipped.map(p=>[p[0]-shift,p[1]]);translated.push(translated[0].slice());polygons.push([translated]);
    }
    return polygons.length===1?{type:'Polygon',coordinates:polygons[0]}:{type:'MultiPolygon',coordinates:polygons};
  }
  function lineGeometry(points) {
    const sampled=[];for(let i=1;i<points.length;i++)for(let j=i===1?0:1;j<=64;j++)sampled.push(interpolate(points[i-1],points[i],j/64));
    const lines=[];let line=[];
    sampled.forEach((p,i)=>{
      if(i){const a=sampled[i-1],jump=p.lon-a.lon;if(Math.abs(jump)>180){const unwrapped=a.lon+wrap(jump),edge=unwrapped>180?180:-180,t=(edge-a.lon)/(unwrapped-a.lon),latitude=a.lat+(p.lat-a.lat)*t;line.push([edge,latitude]);if(line.length>1)lines.push(line);line=[[-edge,latitude]];}}
      line.push([p.lon,p.lat]);
    });
    if(line.length>1)lines.push(line);
    return lines.length===1?{type:'LineString',coordinates:lines[0]}:{type:'MultiLineString',coordinates:lines};
  }
  function unproject(x,y,camera) {
    if(!camera||!(camera.radius>0))return null;
    const qx=(x-camera.cx)/camera.radius,qy=(camera.cy-y)/camera.radius;
    if(camera.flat) {
      if(Math.abs(qx)>1.85||Math.abs(camera.lat+qy*180/1.92)>90)return null;
      return {lat:camera.lat+qy*Math.PI/1.92*DEG,lon:wrap(qx*Math.PI/1.85*DEG+camera.lon)};
    }
    const rr=qx*qx+qy*qy;if(rr>1)return null;
    const z=Math.sqrt(Math.max(0,1-rr)),l=camera.lat*RAD;
    const la=Math.asin(clamp(qy*Math.cos(l)+z*Math.sin(l),-1,1));
    const lo=camera.lon*RAD+Math.atan2(qx,z*Math.cos(l)-qy*Math.sin(l));
    return {lat:la*DEG,lon:wrap(lo*DEG)};
  }
  function create(options={}) {
    let state={mode:'idle',measure:[],zones:[],pending:null},cursor=null,down=null,relations=null;
    let env=null,lastStatsKey='',stats=[],lastPanelMode='',hits=[],prompt=null;
    const context=()=>options.getContext?.()||{};
    const request=()=>options.requestRender?.();
    function enabledPoints() {
      const ctx=context(),active=ctx.active;
      return (ctx.points||[]).filter(p=>point(p)&&(!active||p.kind==='city'||(typeof active.has==='function'?active.has(p.kind):active.includes(p.kind))));
    }
    function statsFor(zone) {
      const rows=enabledPoints().filter(p=>contains(zone,p)),ctx=context(),families={};
      let imported=0,demo=0,cities=0,sales=0,knownSales=0,privateCount=0;
      for(const p of rows){
        families[p.kind||'unknown']=(families[p.kind||'unknown']||0)+1;
        if(p.kind==='city')cities++;else if(p.imported)imported++;else demo++;
        if(p.kind==='private'){
          privateCount++;
          const raw=typeof ctx.value==='function'?ctx.value(p):p.sales;
          if(raw!=null&&Number.isFinite(Number(raw))){sales+=Number(raw);knownSales++;}
        }
      }
      const km2=area(zone),observations=rows.length-cities;
      return {id:zone.id,label:zone.label,type:zone.type,areaKm2:km2,total:rows.length,observations,cities,imported,demo,privateCount,knownSales,sales:knownSales?sales:null,observationDensity:km2?observations/km2:0,families,ids:rows.map(p=>p.id).filter(Boolean),rows:rows.slice(0,12).map(p=>({id:p.id,name:p.name,kind:p.kind,lat:p.lat,lon:p.lon,imported:!!p.imported}))};
    }
    function updateStats(force=false) {
      if(!state.zones.length){const changed=stats.length>0;stats=[];lastStatsKey='';return changed;}
      const ctx=context(),list=enabledPoints();
      let signature=2166136261;for(const p of list){const key=String(p.id)+':'+String(p.sales??p.value??'');for(let i=0;i<key.length;i++)signature=Math.imul(signature^key.charCodeAt(i),16777619);}
      const key=JSON.stringify([ctx.month,signature>>>0,state.zones]);
      if(force||key!==lastStatsKey){lastStatsKey=key;stats=state.zones.map(statsFor);return true;}return false;
    }
    function instruction() {
      const pending=state.pending;
      if(state.mode==='measure')return state.measure.length?'Touchez le point suivant sur le globe.':'Choisissez le départ sur le globe, puis l’arrivée.';
      if(state.mode==='rectangle')return pending?'Choisissez le coin opposé de la zone.':'Choisissez le premier coin de votre zone.';
      if(state.mode==='compare')return pending?`Définissez le rayon de la zone ${state.zones.length?'B':'A'}.`:`Placez le centre de la zone ${state.zones.length?'B':'A'}.`;
      if(state.mode==='circle')return pending?'Choisissez le bord du périmètre.':'Placez le centre du périmètre sur le globe.';
      return '';
    }
    function refreshPrompt() {
      if(typeof document==='undefined')return;
      if(!prompt){prompt=document.createElement('div');prompt.className='emt-prompt';prompt.setAttribute('role','status');document.body.append(prompt);}
      prompt.hidden=state.mode==='idle';
      if(prompt.hidden)return;
      const title={measure:'Mesure géodésique',circle:'Périmètre circulaire',rectangle:'Zone rectangulaire',compare:'Deux zones, une comparaison'}[state.mode];
      prompt.innerHTML=`<span class="emt-prompt-icon">${state.mode==='measure'?'⌁':'◎'}</span><div><strong>${esc(title)}</strong><span>${esc(instruction())}</span></div><button type="button" aria-label="Annuler le dessin">×</button>`;
      prompt.querySelector('button').onclick=cancel;
    }
    function start(mode,settings={}) {
      if(!['measure','circle','rectangle','compare'].includes(mode))return false;
      state.mode=mode;state.pending=null;cursor=null;down=null;
      if(mode==='measure'&&!settings.extend)state.measure=[];
      if(mode==='compare')state.zones=settings.preserve&&state.zones.length?[state.zones[0]]:[];
      lastPanelMode='';refreshPrompt();request();return true;
    }
    function cancel() {const was=state.mode!=='idle';state.mode='idle';state.pending=null;cursor=null;down=null;refreshPrompt();request();return was;}
    function clear() {state={mode:'idle',measure:[],zones:[],pending:null};cursor=null;stats=[];lastStatsKey='';refreshPrompt();request();openPanel();}
    function finishZone(zone) {
      if(!(area(zone)>.000001)){refreshPrompt();return;}
      if(state.mode==='compare') {
        zone.id='zone-'+(state.zones.length?'b':'a');zone.label='Zone '+(state.zones.length?'B':'A');state.zones.push(zone);
        state.pending=null;cursor=null;
        if(state.zones.length<2){refreshPrompt();request();return;}
      }else {zone.id='zone-a';zone.label='Zone A';state.zones=[zone];}
      state.mode='idle';state.pending=null;cursor=null;refreshPrompt();updateStats(true);openPanel();emitResult();request();
    }
    function accept(p) {
      if(state.mode==='measure'){
        if(state.measure.length>=12){cancel();openPanel();return;}
        if(state.measure.length&&distance(state.measure.at(-1),p)<.00001)return;
        state.measure.push(p);
        if(state.measure.length>=2){state.mode='idle';cursor=null;refreshPrompt();openPanel();emitResult();}else refreshPrompt();
      }else if(!state.pending){state.pending=p;refreshPrompt();}
      else if(state.mode==='rectangle')finishZone({type:'rectangle',a:state.pending,b:p});
      else finishZone({type:'circle',center:state.pending,radiusKm:Math.min(10000,distance(state.pending,p))});
      request();
    }
    function onPointerEvent(type,event,provided) {
      if(state.mode==='idle')return false;
      const c=provided?.camera||provided||context().camera||env;
      const p=unproject(event.clientX,event.clientY,c);
      if(type==='down'||type==='pointerdown') {
        down={x:event.clientX,y:event.clientY,id:event.pointerId};
        event.currentTarget?.setPointerCapture?.(event.pointerId);cursor=p;request();
      }else if(type==='move'||type==='pointermove'){cursor=p;request();}
      else if(type==='up'||type==='pointerup'){
        const moved=down&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>9;
        if(!moved&&p)accept(p);
        try{if(event.currentTarget?.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}catch{}
        down=null;
      }else if(type==='cancel'||type==='pointercancel'||type==='leave'||type==='pointerleave'){down=null;cursor=null;request();}
      return true;
    }
    function summary() {
      updateStats();
      const segments=state.measure.slice(1).map((p,i)=>distance(state.measure[i],p));
      const overlap=stats.length===2?stats[0].ids.filter(id=>stats[1].ids.includes(id)).length:0;
      return {kind:'spatial-analysis',month:context().month??11,year:2026,measure:{points:clone(state.measure),segmentsKm:segments,distanceKm:segments.reduce((s,n)=>s+n,0)},zones:clone(stats),overlapCount:overlap,notice:'Distances géodésiques et agrégats des objets actifs du prototype. Aucun itinéraire routier, temps de trajet ou prévision.'};
    }
    function getGeoJSON() {
      const result=summary(),features=[];
      if(state.measure.length>=2)features.push({type:'Feature',id:'measurement',geometry:lineGeometry(state.measure),properties:{name:'Mesure géodésique',distanceKm:result.measure.distanceKm,calculation:'Great-circle, spherical Earth',radiusKm:EARTH}});
      state.zones.forEach((zone,i)=>{const details={...result.zones[i]};delete details.ids;delete details.rows;features.push({type:'Feature',id:zone.id,geometry:polygonGeometry(zone),properties:{...details,shape:zone.type,radiusKm:zone.radiusKm??null,month:result.month+1,year:2026,nature:'User-drawn area; prototype observations',importedValues:'Local user data when present; other business observations synthetic'}});});
      return {type:'FeatureCollection',features,atlas:{notice:result.notice,overlapCount:result.overlapCount}};
    }
    function emitResult(){options.onResult?.(summary());}
    function exportResult(format='geojson') {
      const content=format==='json'?summary():getGeoJSON(),type='application/'+(format==='json'?'json':'geo+json');
      if(typeof document==='undefined')return content;
      const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type})),link=document.createElement('a');link.href=url;link.download='atlas-analyse-spatiale.'+(format==='json'?'json':'geojson');link.click();setTimeout(()=>URL.revokeObjectURL(url),600);return content;
    }
    function onResultHtml() {
      const result=summary(),measure=result.measure;
      let html='';
      if(measure.points.length>=2)html+=`<section class="emt-result"><div class="emt-heading"><h3>Votre mesure</h3><span>Géodésique</span></div><div class="emt-big">${lengthLabel(measure.distanceKm)}</div><p class="emt-meta">${measure.points.length} points · ${measure.segmentsKm.length} tronçon${measure.segmentsKm.length>1?'s':''}</p><div class="emt-segments">${measure.segmentsKm.map((v,i)=>`<span>${String.fromCharCode(65+i)} – ${String.fromCharCode(66+i)} <b>${lengthLabel(v)}</b></span>`).join('')}</div><div class="emt-actions"><button data-emt-action="extend">Prolonger la mesure</button><button data-emt-action="measure-focus">Voir le parcours</button></div></section>`;
      if(result.zones.length) {
        html+=`<section class="emt-result"><div class="emt-heading"><h3>${result.zones.length===2?'Comparer les périmètres':'Votre périmètre'}</h3><span>Objets actifs</span></div><div class="emt-zone-cards">${result.zones.map((z,i)=>`<article style="--emt-zone:${colors[i]}"><strong>${esc(z.label)}</strong><b>${areaLabel(z.areaKm2)}</b><span>${number(z.observations)} observations</span><button data-emt-zone="${i}">Centrer</button></article>`).join('')}</div><table class="emt-comparison"><thead><tr><th>Dans chaque zone</th>${result.zones.map(z=>`<th>${esc(z.label)}</th>`).join('')}</tr></thead><tbody>${[['Repères géographiques',z=>number(z.cities)],['Observations de démonstration',z=>number(z.demo)],['Points importés',z=>number(z.imported)],['Points de vente',z=>number(z.privateCount)],['Ventes connues',z=>z.sales==null?'—':number(z.sales)+' €'],['Densité des objets affichés',z=>(z.observationDensity>0&&z.observationDensity<.001?'&lt; 0,001':number(z.observationDensity,z.observationDensity<1?3:1))+' /km²']].map(([label,fn])=>`<tr><th>${label}</th>${result.zones.map(z=>`<td>${fn(z)}</td>`).join('')}</tr>`).join('')}</tbody></table>${result.zones.length===2?`<p class="emt-meta">${result.overlapCount?number(result.overlapCount)+' objets appartiennent aux deux zones ; les totaux sont indépendants.':'Aucun objet commun aux deux zones.'}</p>`:'<button data-emt-action="compare-existing" class="emt-wide">Dessiner une zone B et comparer</button>'}<div class="emt-breakdown">${result.zones.map((z,i)=>`<div><h4>${esc(z.label)} · familles</h4>${Object.entries(z.families).sort((a,b)=>b[1]-a[1]).slice(0,7).map(([k,v])=>`<div><span>${esc(familyNames[k]||k)}</span><b>${number(v)}</b></div>`).join('')||'<p>Aucun point actif dans ce périmètre.</p>'}</div>`).join('')}</div>${result.zones.some(z=>z.rows.length)?`<details class="emt-points"><summary>Explorer les objets des périmètres</summary>${result.zones.map(z=>z.rows.map(p=>`<button data-emt-point="${esc(p.id)}"><span>${esc(p.name||p.id)}</span><small>${esc(z.label)} · ${p.imported?'Import personnel':p.kind==='city'?'Géographie':'Démo'}</small></button>`).join('')).join('')}</details>`:''}</section>`;
      }
      return html;
    }
    function openPanel() {
      if(!options.panel)return null;
      updateStats();
      const completed=state.measure.length>=2||state.zones.length>0;
      const html=`<div class="emt-intro"><span class="emt-kicker">SUR LE GLOBE</span><h2>Mesurer & explorer</h2><p>Tracez un périmètre, lisez ses données et comparez deux endroits sans changer de carte.</p></div><div class="emt-tool-grid">${[['measure','Mesurer','Deux points ou un parcours'],['circle','Périmètre','Un centre et un rayon'],['rectangle','Rectangle','Deux coins sur la carte'],['compare','Comparer','Deux zones circulaires']].map(([id,title,subtitle])=>`<button data-emt-start="${id}"><strong>${title}</strong><span>${subtitle}</span></button>`).join('')}</div><div id="emt-results">${onResultHtml()}</div>${completed?'<div class="emt-actions emt-export"><button data-emt-action="export">Exporter GeoJSON</button><button data-emt-action="report">Ajouter au dossier</button><button data-emt-action="clear">Effacer les tracés</button></div>':'<div class="emt-empty">Choisissez un outil, puis placez ses points directement sur le globe. Vous pouvez zoomer pendant le dessin.</div>'}<p class="emt-note">Les mesures utilisent la surface sphérique de la Terre. Les statistiques concernent les objets actifs de cette maquette, pas la population ou le marché réel. Les ventes importées restent locales ; aucune date ne leur est inventée.</p>`;
      const el=options.panel('map-tools','Mesurer & explorer',html);if(!el)return null;
      const panelBody=el.querySelector('.body');if(panelBody)panelBody.hidden=false;
      lastPanelMode='open';
      el.querySelectorAll('[data-emt-start]').forEach(b=>b.onclick=()=>{start(b.dataset.emtStart);minimizePanel(el);});
      el.querySelectorAll('[data-emt-action]').forEach(b=>b.onclick=()=>{
        const action=b.dataset.emtAction;
        if(action==='extend'){start('measure',{extend:true});minimizePanel(el);}
        if(action==='compare-existing'){start('compare',{preserve:true});minimizePanel(el);}
        if(action==='clear')clear();
        if(action==='export')exportResult();
        if(action==='report'){emitResult();options.onReport?.(summary());b.textContent='Ajouté au dossier';b.disabled=true;}
        if(action==='measure-focus'&&state.measure.length)focusMeasure();
      });
      el.querySelectorAll('[data-emt-zone]').forEach(b=>b.onclick=()=>focusZone(state.zones[+b.dataset.emtZone]));
      el.querySelectorAll('[data-emt-point]').forEach(b=>b.onclick=()=>{const p=enabledPoints().find(p=>p.id===b.dataset.emtPoint);if(p)options.onPoint?.(p);});
      return el;
    }
    function minimizePanel(el) {
      if(options.minimizePanel){options.minimizePanel('map-tools');return;}
      const body=el.querySelector('.body');if(body)body.hidden=true;
    }
    function focusZone(zone) {
      const camera=context().camera||{},center=centerOf(zone),radius=zone.type==='circle'?zone.radiusKm:distance(zone.a,zone.b)/2;
      const base=camera.radius/(camera.zoom||1)||300;
      options.onFocus?.({...center,zoom:clamp(160*EARTH/(base*Math.max(.01,radius)),.75,20000),place:zone.label});
    }
    function focusMeasure() {
      const a=state.measure[0],b=state.measure.at(-1),center=interpolate(a,b,.5),camera=context().camera||{},base=camera.radius/(camera.zoom||1)||300;
      options.onFocus?.({...center,zoom:clamp(270*EARTH/(base*Math.max(.1,distance(a,b))),.75,20000),place:'Votre mesure géodésique'});
    }
    function project(p){const result=env.project(p.lat,p.lon);return Array.isArray(result)?{x:result[0],y:result[1],z:result[2]}:result;}
    function isFront(p){return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.z>=0;}
    function screenPoint(p){return isFront(p)&&p.x>=-24&&p.x<=env.width+24&&p.y>=-24&&p.y<=env.height+24;}
    function screenPath(ctx,coords,style={}) {
      ctx.save();ctx.strokeStyle=style.color||'#c4f7bd';ctx.lineWidth=style.width||1.5;ctx.globalAlpha=style.alpha??1;ctx.setLineDash(style.dashed?[5,5]:[]);ctx.beginPath();
      let previous=null,started=false;
      for(const raw of coords){const p=project(raw);if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)){previous=null;started=false;continue;}
        if(previous&&Math.abs(p.x-previous.x)>env.radius*1.85){previous=p;started=false;continue;}
        if(previous&&(p.z>=0)!==(previous.z>=0)&&!env.flat){const t=previous.z/(previous.z-p.z),cut={x:previous.x+(p.x-previous.x)*t,y:previous.y+(p.y-previous.y)*t};if(previous.z>=0)ctx.lineTo(cut.x,cut.y);else ctx.moveTo(cut.x,cut.y);started=p.z>=0;}
        if(isFront(p)){if(!started)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);started=true;}else started=false;previous=p;
      }ctx.stroke();ctx.restore();
    }
    function surfaceClip(ctx) {
      ctx.beginPath();if(env.flat)ctx.rect(env.cx-env.radius*1.85,env.cy-env.radius*(.96-(env.lat||0)*1.92/180),env.radius*3.7,env.radius*1.92);else ctx.arc(env.cx,env.cy,env.radius,0,Math.PI*2);ctx.clip();
    }
    function fillZone(ctx,zone,color,preview=false) {
      const ring=boundary(zone),projected=ring.map(project),center=project(centerOf(zone));
      const good=projected.filter(isFront);if(!good.length)return;
      ctx.save();surfaceClip(ctx);
      // A tessellated fan avoids closing long polygon edges through the hidden hemisphere.
      ctx.fillStyle=color;ctx.globalAlpha=preview?.055:.09;
      for(let i=0;i<projected.length-1;i++) {
        const triangle=[center,projected[i],projected[i+1]];if(triangle.some(p=>!p||!Number.isFinite(p.x)))continue;
        if(env.flat&&Math.max(...triangle.map(p=>p.x))-Math.min(...triangle.map(p=>p.x))>env.radius*1.85)continue;
        let clipped=[];
        for(let j=0;j<3;j++){const a=triangle[j],b=triangle[(j+1)%3];if(a.z>=0)clipped.push(a);if((a.z>=0)!==(b.z>=0)){const t=a.z/(a.z-b.z);clipped.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:0});}}
        if(clipped.length<3)continue;ctx.beginPath();ctx.moveTo(clipped[0].x,clipped[0].y);clipped.slice(1).forEach(p=>ctx.lineTo(p.x,p.y));ctx.closePath();ctx.fill();
      }
      ctx.restore();screenPath(ctx,ring,{color,width:preview?1.2:2,alpha:.9,dashed:preview});
      if(screenPoint(center)){ctx.save();ctx.fillStyle=color;ctx.beginPath();ctx.arc(center.x,center.y,4,0,Math.PI*2);ctx.fill();ctx.font='12px system-ui';ctx.strokeStyle='#06141c';ctx.lineWidth=3;const label=(zone.label||'Zone')+(zone.type==='circle'?' · '+lengthLabel(zone.radiusKm):'');ctx.strokeText(label,center.x+9,center.y-10);ctx.fillText(label,center.x+9,center.y-10);ctx.restore();hits.push({type:'zone',id:zone.id,zone,x:center.x,y:center.y,r:12});}
    }
    function measurePath(ctx,coords,preview=false) {
      for(let i=1;i<coords.length;i++){const a=coords[i-1],b=coords[i],samples=Array.from({length:65},(_,n)=>interpolate(a,b,n/64));screenPath(ctx,samples,{color:'#f3d49a',width:preview?1.2:2,dashed:preview});}
      coords.forEach((p,i)=>{const screen=project(p);if(!screenPoint(screen))return;ctx.save();ctx.fillStyle='#101e25';ctx.strokeStyle='#f3d49a';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(screen.x,screen.y,7,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillStyle='#ffedc7';ctx.fillText(String.fromCharCode(65+i),screen.x,screen.y-13);ctx.restore();hits.push({type:'measure-point',index:i,x:screen.x,y:screen.y,r:9});});
      if(coords.length>=2){const p=project(interpolate(coords[0],coords.at(-1),.5));if(screenPoint(p)){const total=coords.slice(1).reduce((sum,n,i)=>sum+distance(coords[i],n),0);ctx.save();ctx.font='12px system-ui';ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle='#07141c';ctx.strokeText(lengthLabel(total),p.x,p.y-13);ctx.fillStyle='#ffe2a9';ctx.fillText(lengthLabel(total),p.x,p.y-13);ctx.restore();}}
    }
    function drawRelations(ctx) {
      if(!relations?.edges?.length)return;
      for(const edge of relations.edges.slice(0,48)){const a=point(edge.from),b=point(edge.to);if(!a||!b)continue;const coords=Array.from({length:49},(_,i)=>interpolate(a,b,i/48)),color=edge.color||'#a1cdf6';screenPath(ctx,coords,{color,width:1+clamp(Number(edge.weight)||.4,0,1),alpha:.64,dashed:edge.inferred!==false});const middle=project(coords[24]);if(screenPoint(middle))hits.push({type:'relation',edge,x:middle.x,y:middle.y,r:8});}
      const c=point(relations.center);if(c){const s=project(c);if(screenPoint(s)){ctx.save();ctx.strokeStyle='#b6e5ff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(s.x,s.y,11,0,Math.PI*2);ctx.stroke();ctx.restore();}}
    }
    function renderOverlay(ctx,provided={}) {
      const camera=context().camera||{};env={...camera,...provided};if(!env.project||!env.radius)return;
      hits=[];ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
      drawRelations(ctx);state.zones.forEach((z,i)=>fillZone(ctx,z,colors[i]||colors[0]));
      if(state.measure.length)measurePath(ctx,state.measure);
      if(cursor&&state.mode==='measure'&&state.measure.length)measurePath(ctx,[state.measure.at(-1),cursor],true);
      if(cursor&&state.pending&&state.mode!=='measure'){
        const preview=state.mode==='rectangle'?{type:'rectangle',a:state.pending,b:cursor,label:'Zone'}:{type:'circle',center:state.pending,radiusKm:Math.min(10000,distance(state.pending,cursor)),label:state.mode==='compare'?'Zone '+(state.zones.length?'B':'A'):'Zone'};
        fillZone(ctx,preview,colors[state.zones.length]||colors[0],true);
      }
      ctx.restore();
      const changed=updateStats();
      if(changed&&lastPanelMode==='open'){
        const root=typeof document==='undefined'?null:document.getElementById('panel-map-tools');
        const body=root?.querySelector('.body');
        if(root&&!root.hidden&&root.getAttribute('aria-hidden')!=='true'&&root.getClientRects().length&&body&&!body.hidden)openPanel();
      }
    }
    function pick(x,y){for(let i=hits.length-1;i>=0;i--)if(Math.hypot(x-hits[i].x,y-hits[i].y)<=hits[i].r)return hits[i];return null;}
    function restore(saved) {
      if(!saved||typeof saved!=='object')return;
      state.mode='idle';state.pending=null;cursor=null;
      state.measure=(saved.measure||[]).map(point).filter(Boolean).slice(0,12);
      state.zones=(saved.zones||[]).filter(z=>z&&((z.type==='circle'&&point(z.center)&&Number(z.radiusKm)>0)||(z.type==='rectangle'&&point(z.a)&&point(z.b)))).slice(0,2).map((z,i)=>z.type==='circle'?{id:'zone-'+(i?'b':'a'),label:'Zone '+(i?'B':'A'),type:'circle',center:point(z.center),radiusKm:clamp(Number(z.radiusKm),.001,10000)}:{id:'zone-'+(i?'b':'a'),label:'Zone '+(i?'B':'A'),type:'rectangle',a:point(z.a),b:point(z.b)});
      updateStats(true);refreshPrompt();request();
    }
    return {start,cancel,clear,openPanel,onPointerEvent,renderOverlay,pick,summary,getGeoJSON,export:exportResult,getState:()=>({measure:clone(state.measure),zones:clone(state.zones)}),restore,isActive:()=>state.mode!=='idle',setRelations(next){relations=next?{center:next.center,edges:(next.edges||[]).slice(0,48)}:null;request();},onKeyDown(event){if(event.key==='Escape')return cancel();return false;},destroy(){cancel();prompt?.remove();prompt=null;}};
  }
  global.AtlasMapTools={create,geometry:{distance,destination,interpolate,rectangle,area,contains,boundary,unproject}};
})(window);
