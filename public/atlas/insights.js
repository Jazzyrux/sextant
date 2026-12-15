/* ATLAS — lecture géographique locale des relevés. Aucun envoi réseau. */
(() => {
  'use strict';
  const radians = Math.PI / 180;
  const earth = 6371;
  const limit = 3;
  const distances = [1, 5, 25, 100, 500];
  const number = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 2});
  const distance = km => km < 1 ? Math.round(km*1000)+' m' : number.format(km)+' km';
  const safe = v => String(v ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
  const valid = (x,max) => (typeof x==='number'||(typeof x==='string'&&!!x.trim())) && Math.abs(x)<=max;
  const validPlace = p => p && valid(p.lat,90) && valid(p.lon,180);
  const sourceName = v => typeof v==='string'?v:v?.name||v?.label||v?.title;
  const date = v => v && Number.isFinite(+new Date(v)) ? new Date(v).toLocaleString('fr-FR') : 'inconnue';
  let epoch = 0;

  function snapshot(api) {
    const excluded = [], layers = [];
    const unique = new Map((api?.catalog?.()||[]).map(d=>[d.id,d]));
    for (const [id,d] of unique) {
      if (!api.isOn(id)) continue;
      const meta = api.inspect(id)||{};
      const samples = api.samples(id);
      const label = d.label || id;
      const cause = meta.loading?'chargement':meta.missing?'incomplet':meta.error?'échec':
        meta.type && meta.type!=='points'?'non ponctuel':!samples?.length?'aucune position':null;
      if (cause) { excluded.push({label,cause}); continue; }
      layers.push({id,label,samples,provider:sourceName(meta.provider)||sourceName(d.provider)||label,
        at:meta.at??d.readAt,license:meta.license||d.license,
        derived:!!meta.derived||/dvf|cadastre|fr-ban/.test(id),near:[],inside:0,invalid:0,closest:Infinity});
    }
    return {layers,excluded};
  }

  // Bounded nearest-neighbour lists. Yield even when most points are rejected.
  async function scan(layers, origin, radius, cancelled) {
    const cos = Math.cos(origin.lat*radians);
    let seen=0;
    for (const layer of layers) {
      for (const p of layer.samples) {
        if (++seen % 4096===0) {
          await new Promise(res=>setTimeout(res,0));
          if(cancelled()) return false;
        }
        if(!validPlace(p)){layer.invalid++;continue;}
        const q=Math.sin((p.lat-origin.lat)*radians/2)**2+
          cos*Math.cos(p.lat*radians)*Math.sin((p.lon-origin.lon)*radians/2)**2;
        const km=2*earth*Math.asin(Math.sqrt(Math.min(1,q)));
        layer.closest=Math.min(layer.closest,km);
        if(km>radius)continue;
        layer.inside++;
        const list=layer.near;
        if(list.length===limit && km>=list[limit-1].km)continue;
        list.push({km,loc:{lat:+p.lat,lon:+p.lon,id:p.id??null,layerId:layer.id,
          name:String(p.name||p.label||layer.label),source:layer.provider,readAt:layer.at??null}});
        list.sort((a,b)=>a.km-b.km);
        if(list.length>limit)list.pop();
      }
    }
    return true;
  }
  function button(action,title,index='') {
    return `<button type="button" style="min-height:44px;flex:1 1 auto" data-insight="${action}" data-index="${index}">${title}</button>`;
  }
  function report(result, origin, radius, api, actions) {
    const {layers,excluded}=result;
    layers.sort((a,b)=>a.closest-b.closest);
    const covered=layers.filter(l=>l.inside);
    const closest=layers[0]?.closest;
    let advice='Active une couche ponctuelle complète puis actualise ce bilan.';
    if (covered.length) {
      const first=covered[0];
      advice=`Commence par ${safe(first.label)}. Sa position la plus proche se trouve à ${distance(closest)}. `+
        (first.derived?'Vérifie la localisation exacte avant de planifier une visite.':
          'Vérifie la date et la disponibilité sur le terrain avant de planifier une mission.');
    } else if(Number.isFinite(closest)) {
      const next=distances.find(r=>r>=closest);
      advice=`La position la plus proche se trouve à ${distance(closest)}. `+
        (next?`Élargis le rayon à ${next} km.`:'Déplace le centre de recherche.');
    } else if(layers.length)advice='Toutes les coordonnées reçues sont invalides. Vérifie les sources.';
    let html=`<div class="tile"><strong>${covered.length} / ${layers.length} couches avec une position à moins de ${radius} km</strong><p>${advice}</p></div>`;
    if(excluded.length)html+=`<details><summary>${excluded.length} couches écartées</summary>${excluded.map(x=>`<p>${safe(x.label)} · ${x.cause}</p>`).join('')}</details>`;
    if(api?.open)html+=button('catalog','Choisir les relevés');
    for (const l of layers) {
      const atOrigin=actions.push({...origin,layerId:l.id})-1;
      html+=`<details ${l===covered[0]?'open':''}><summary>${safe(l.label)} · ${number.format(l.inside)} dans le rayon</summary>
        <small>${safe(l.provider)} · ${safe(l.id)}<br>Lecture · ${date(l.at)} · Licence · ${safe(l.license||'non précisée')}</small>
        <p>${number.format(l.samples.length-l.invalid)} positions valides · ${number.format(l.invalid)} rejetées${l.derived?' · positions indicatives ou centres de mailles':''}</p>
        ${window.atlasAnalyzeAt&&l.samples.length>l.invalid?button('analyze','Comparer autour de l’origine',atOrigin):''}`;
      for (const {loc,km} of l.near) {
        const index=actions.push(loc)-1;
        html+=`<div class="item"><strong>${safe(loc.name)} · ${distance(km)}</strong><small>${loc.lat.toFixed(5)}°, ${loc.lon.toFixed(5)}°</small><div class="row">
          ${window.atlasAnalyzeAt?button('analyze','Étudier ici',index):''}
          ${window.atlasMissionAt?button('mission','Préparer une mission',index):''}</div></div>`;
      }
      html+='</details>';
    }
    return html+'<p class="muted">Distances à vol d’oiseau. Trois voisins au maximum par couche, sans addition entre sources. Les positions peuvent se recouper. Les mailles ne représentent pas des établissements. Les données manquantes ne prouvent aucune absence.</p>';
  }
  window.atlasInsights = function() {
    const root=panel('insights','Aide à la décision',`<section style="overflow-wrap:anywhere">
      <small>Analyse locale · relevés ponctuels actifs et chargés</small>
      <div class="row"><select aria-label="Point de départ" data-place style="flex:1;min-height:44px"><option value="selected">Sélection</option><option value="center">Centre</option></select>
      <select aria-label="Rayon" data-radius style="flex:1;min-height:44px">${distances.map(r=>`<option value="${r}">${r} km</option>`).join('')}</select>
      ${button('refresh','Actualiser')}</div><h3 data-origin></h3><div data-report aria-live="polite"></div></section>`);
    const body=root.querySelector('.body');
    body.hidden=false;
    const field=name=>body.querySelector('[data-'+name+']');
    const place=field('place'), radius=field('radius'), output=field('report');
    const actions=[];
    place.value=validPlace(selected)?'selected':'center';
    radius.value='25';
    async function refresh(){
      const tick=++epoch;
      const cancelled=()=>epoch!==tick||root.isConnected===false||root.dataset?.exState==='closing';
      actions.length=0;
      const center=place.value==='center';
      const p=center?(window.ATLAS_LIVE_CAMERA?.()||{lat,lon}):selected;
      field('origin').textContent='';
      if(!validPlace(p)){output.textContent='Choisis un point sur la carte ou utilise le centre.';return;}
      const origin={name:center?'Centre de la carte':p.name||'Sélection',id:p.id,lat:+p.lat,lon:+p.lon,source:sourceName(p.source),readAt:p.readAt};
      field('origin').textContent=origin.name+' · '+origin.lat.toFixed(4)+'°, '+origin.lon.toFixed(4)+'°';
      output.textContent='Calcul des distances…';
      try{
        const api=window.ATLAS_LIVE, result=snapshot(api), km=Number(radius.value);
        if(!await scan(result.layers,origin,km,cancelled)||cancelled())return;
        if(result.layers.some(l=>!api.isOn(l.id)||api.samples(l.id)!==l.samples)){
          output.textContent='Les couches ont changé. Actualise le bilan.';return;
        }
        output.innerHTML=report(result,origin,km,api,actions);
      }catch{
        if(!cancelled())output.textContent='Lecture des relevés impossible. Actualise le bilan.';
      }
    }
    body.onchange=refresh;
    body.onclick=e=>{
      const hit=e.target.closest('[data-insight]');
      if(!hit)return;
      const {insight,index}=hit.dataset;
      if(insight==='refresh')return refresh();
      if(insight==='catalog')return window.ATLAS_LIVE?.open?.();
      const loc=actions[Number(index)];
      if(!loc)return;
      if(insight==='mission')return window.atlasMissionAt?.({...loc});
      if(insight==='analyze')return window.atlasAnalyzeAt?.({...loc});
    };
    return refresh();
  };
})();
