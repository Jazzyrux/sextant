// Local map overlays. Never forward feature properties or modify the sales table.
(() => {
  'use strict';
  const files = new Map();
  const colors = ['#80e7ff', '#ffb675', '#c6a6ff', '#baf778', '#ff87aa'];
  let sequence = 0, body, reading = false, errors = [];

  function position(pair) {
    if (!Array.isArray(pair)) return null;
    const [lon,lat] = pair;
    return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon)<=180 && Math.abs(lat)<=90
      ? {lon,lat} : null;
  }
  function parse(text) {
    const points=[], lines=[];
    let excluded=0, contours=0;
    const single = pair => {
      const p=position(pair);
      if(p) points.push(p);
      else excluded++;
    };
    // Reject a broken path instead of silently bridging unknown positions.
    function path(pairs, ring=false) {
      if(!Array.isArray(pairs)||pairs.length<(ring?4:2)) { excluded++; return; }
      const line=pairs.map(position);
      if(line.includes(null)){excluded++;return}
      if(ring) {
        const a=line[0],b=line.at(-1);
        if(a.lon!==b.lon || a.lat!==b.lat){excluded++;return}
        contours++;
      }
      lines.push(line);
    }
    function each(items,fn) {
      if(!Array.isArray(items)||!items.length){excluded++;return}
      for(const item of items)fn(item);
    }
    function polygon(rings){each(rings,ring=>path(ring,true))}
    function geo(item,depth=0) {
      if(depth>64) throw Error('Imbrication géographique trop profonde.');
      const c=item?.coordinates;
      switch(item?.type){
        case 'FeatureCollection': return each(item.features,x=>geo(x,depth+1));
        case 'Feature': return geo(item.geometry,depth+1);
        case 'GeometryCollection': return each(item.geometries,x=>geo(x,depth+1));
        case 'Point': return single(c);
        case 'MultiPoint': return each(c,single);
        case 'LineString': return path(c);
        case 'MultiLineString': return each(c,line=>path(line));
        case 'Polygon': return polygon(c);
        case 'MultiPolygon': return each(c,polygon);
        default: excluded++;
      }
    }
    function gpx(xml) {
      if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Les déclarations DTD ne sont pas acceptées.');
      const doc=new DOMParser().parseFromString(xml,'application/xml');
      const root=doc.documentElement;
      if(root?.localName!=='gpx'||doc.getElementsByTagNameNS('*','parsererror').length)throw Error('GPX illisible.');
      const children=(el,tag)=>Array.from(el.children).filter(e=>e.localName===tag&&e.namespaceURI===root.namespaceURI);
      const attr=(el,key)=>{
        const raw=el.getAttribute(key)?.trim();
        return raw && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)?Number(raw):NaN;
      };
      const pair=el=>[attr(el,'lon'),attr(el,'lat')];
      function segment(el,tag) {
        const coords=children(el,tag).map(pair);
        if(coords.length===1)single(coords[0]);
        else path(coords);
      }
      for(const p of children(root,'wpt'))single(pair(p));
      for(const r of children(root,'rte'))segment(r,'rtept');
      for(const t of children(root,'trk'))for(const s of children(t,'trkseg'))segment(s,'trkpt');
    }
    const src=text.trim();
    if(src.startsWith('<'))gpx(src);
    else {
      let data;
      try{data=JSON.parse(src)}catch{throw Error('GeoJSON illisible.')}
      geo(data);
    }
    if(!points.length&&!lines.length)throw Error('Aucune géométrie WGS84 exploitable.');
    // Minimum longitude arc, including tracks crossing the date line.
    const xs=[];
    let south=90,north=-90;
    function visit(p){
      xs.push(p.lon);south=Math.min(south,p.lat);north=Math.max(north,p.lat);
    }
    points.forEach(visit);
    lines.forEach(line=>line.forEach(visit));
    xs.sort((a,b)=>a-b);
    let gap=xs[0]+360-xs.at(-1),west=xs[0];
    for(let i=1;i<xs.length;i++){
      const d=xs[i]-xs[i-1];
      if(d>gap){gap=d;west=xs[i]}
    }
    const span=360-gap;
    const center={lon:((west+span/2+540)%360)-180,lat:(south+north)/2};
    const zoom=Math.min(25000,Math.max(1,55/Math.max(span,north-south,0.02)));
    return {points,lines,excluded,contours,center,zoom};
  }

  function display(f,shown){
    const live=window.ATLAS_LIVE;
    if(!live?.setExternal)throw Error('Le moteur cartographique est indisponible.');
    // Rings already end at the first coordinate. Never close an open GPX route.
    if(shown)live.setExternal(f.id,f.points,{lines:f.lines,color:f.color,label:f.name,closed:false});
    else live.setExternal(f.id,[]);
    f.shown=shown;
  }
  function center(f){
    if(!f.shown)display(f,true);
    focus({...f.center,id:f.id,name:f.name},f.zoom);
  }
  const count=(n,label)=>n+' '+label+(n===1?'':'s');
  function draw(){
    if(!body?.isConnected)return;
    const list=body.querySelector('.geo-list');
    const picker=body.querySelector('input');
    const active=body.ownerDocument?.activeElement;
    const row=active && list.contains(active) && active.closest('[data-geo]');
    // The entire list is redrawn, even when only one file changes.
    // Prefer the same row, then its next neighbour, then its previous one.
    const target=row && (files.has(row.dataset.geo) ? row : row.nextElementSibling || row.previousElementSibling);
    const operation=active?.dataset?.op;
    picker.disabled=reading;
    body.querySelector('[role=status]').textContent=reading?'Lecture des fichiers…':
      files.size ? [...files.values()].filter(f=>f.shown).length+' / '+files.size+' visibles' : 'Aucun fichier chargé.';
    body.querySelector('[role=alert]').textContent=errors.join(' · ');
    list.innerHTML=[...files.values()].map(f=>
      `<article class="tile" data-geo="${f.id}">
        <strong style="color:${f.color};overflow-wrap:anywhere">${esc(f.name)}</strong>
        <p>${count(f.points.length,'point')} · ${count(f.lines.length-f.contours,'tracé')} · ${count(f.contours,'contour')}</p>
        ${f.excluded?`<p class="amber">${f.excluded} ${f.excluded===1?'élément écarté':'éléments écartés'}</p>`:''}
        <div class="row">
          <button data-op="toggle" aria-pressed="${f.shown}">${f.shown?'Masquer':'Afficher'}</button>
          <button data-op="center">Centrer</button>
          <button data-op="remove">Retirer</button>
        </div>
      </article>`).join('');
    if(row){
      const next=target && list.querySelector(`[data-geo="${target.dataset.geo}"]`);
      const fallback=picker.disabled ? body.querySelector('[role=status]') : picker;
      const button=next?.querySelector(`[data-op="${operation}"]`) || next?.querySelector('button');
      (button || fallback).focus();
    }
  }
  async function read(batch){
    if(reading||!batch.length)return;
    errors=[];reading=true;draw();
    let first;
    try{
      for(const file of batch){
        try{
          const data=parse(await file.text());
          const item={...data,color:colors[sequence%colors.length],id:'geofile:'+(++sequence),name:file.name};
          display(item,true);
          files.set(item.id,item);
          first ||= item;
        }catch(error){errors.push(file.name+' · '+error.message)}
        draw();
      }
      if(first&&files.has(first.id)&&first.shown)center(first);
    }finally{reading=false;draw()}
  }
  window.atlasGeoFiles=()=>{
    const el=panel('geofiles','Fichiers géographiques',`
      <h2>Ajouter des couches locales</h2>
      <p>GeoJSON en longitude et latitude WGS84, ou GPX avec étapes, routes et traces. Les polygones apparaissent en contours.</p>
      <label>Choisir un ou plusieurs fichiers
        <input type="file" multiple accept=".geojson,.json,.gpx">
      </label>
      <p class="muted">Les fichiers restent dans cet onglet jusqu’au rechargement. Retirer une couche conserve le fichier d’origine.</p>
      <p role="status" tabindex="-1"></p><p role="alert" class="amber" style="overflow-wrap:anywhere"></p>
      <section class="geo-list"></section>`);
    body=el.querySelector('.body');
    body.hidden=false;
    body.querySelector('input').onchange=e=>{
      const batch=Array.from(e.target.files||[]);
      e.target.value='';
      return read(batch);
    };
    body.onclick=e=>{
      const button=e.target.closest('[data-op]');
      const item=files.get(button?.closest('[data-geo]')?.dataset.geo);
      if(!item)return;
      try{
        if(button.dataset.op==='center')center(item);
        if(button.dataset.op==='toggle')display(item,!item.shown);
        if(button.dataset.op==='remove'){display(item,false);files.delete(item.id)}
      }catch(error){errors=[error.message]}
      draw();
    };
    draw();
  };
})();
