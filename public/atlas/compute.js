// A single implementation runs both in the page and in the local worker.
(() => {
  'use strict';
  const RAD=Math.PI/180;
  const SIZE=16384;
  const valid=(v,limit)=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Math.abs(v)<=limit;
  function chunk(xy,origin,limits){
    const counts=[0,0,0,0,0];
    const cos=Math.cos(origin.lat*RAD);
    for(let i=0;i<xy.length;i+=2){
      const lat=xy[i],lon=xy[i+1];
      if(!(Math.abs(lat)<=90&&Math.abs(lon)<=180)){counts[4]++;continue}
      const h=Math.sin((lat-origin.lat)*RAD/2)**2+
        cos*Math.cos(lat*RAD)*Math.sin((lon-origin.lon)*RAD/2)**2;
      const km=12742*Math.asin(Math.sqrt(Math.min(1,h)));
      counts[km<=limits[0]?0:km<=limits[1]?1:km<=limits[2]?2:3]++;
    }
    return counts;
  }
  if(typeof window==='undefined'){
    self.atlasComputeChunk=chunk;
    return;
  }
  const script=document.currentScript?.src;
  const workerURL=script?new URL('compute-worker.js',script):null;
  if(workerURL)workerURL.search=new URL(script).search;
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  function packed(points,start){
    const stop=Math.min(points.length,start+SIZE);
    const xy=new Float64Array((stop-start)*2);
    for(let i=start,k=0;i<stop;i++){
      const p=points[i];
      xy[k++]=valid(p?.lat,90)?+p.lat:NaN;
      xy[k++]=valid(p?.lon,180)?+p.lon:NaN;
    }
    return xy;
  }
  function verify(counts,n){
    if(!Array.isArray(counts)||counts.length!==5||
       !counts.every(v=>Number.isSafeInteger(v)&&v>=0&&v<=n)||
       counts.reduce((a,b)=>a+b,0)!==n)throw Error('Lot incomplet');
  }
  const abort=()=>new DOMException('Calcul annulé','AbortError');
  async function run(points,origin,limits,{signal,progress=()=>{},compare=true}={}){
    if(!Array.isArray(points)||!points.length||!valid(origin?.lat,90)||!valid(origin?.lon,180)||
       !Array.isArray(limits)||limits.length!==3||!limits.every((v,i)=>Number.isFinite(v)&&v>0&&v<=20016&&(!i||v>limits[i-1])))
      throw Error('Vérifie les positions et les trois distances croissantes.');
    const check=()=>{if(signal?.aborted)throw abort()};
    const poolSize=Math.min(4,Math.max(1,(window.navigator?.hardwareConcurrency||2)-1),Math.ceil(points.length/SIZE));
    async function measure(parallel){
      const start=performance.now(),pool=[],counts=[0,0,0,0,0];
      let cursor=0,done=0,stopped=false;
      const pending=new Set();
      function stop(){
        if(stopped)return;
        stopped=true;
        for(const fail of pending)fail(abort());
        for(const worker of pool)worker.terminate();
      }
      function send(worker,xy,id){
        return new Promise((resolve,reject)=>{
          const clear=()=>{pending.delete(fail);clearTimeout(timer);worker.onmessage=worker.onerror=worker.onmessageerror=null};
          const fail=reason=>{clear();reject(reason)};
          const timer=setTimeout(()=>fail(Error('Délai dépassé')),15000);
          pending.add(fail);
          worker.onmessage=({data})=>{
            if(data?.id!==id)return fail(Error('Lot inattendu'));
            clear();resolve(data.counts);
          };
          worker.onerror=worker.onmessageerror=e=>{e.preventDefault?.();fail(Error('Calcul parallèle indisponible'))};
          try{worker.postMessage({id,xy,origin,limits},[xy.buffer])}catch(e){fail(e)}
        });
      }
      async function lane(worker){
        while(cursor<points.length&&!stopped){
          check();
          const id=cursor;
          cursor+=SIZE;
          const xy=packed(points,id);
          const n=xy.length/2;
          const part=worker?await send(worker,xy,id):chunk(xy,origin,limits);
          check();
          if(stopped)return;
          verify(part,n);
          for(let k=0;k<counts.length;k++)counts[k]+=part[k];
          done+=n;
          progress(parallel?'Parallèle':'Séquentiel',done,points.length);
          if(!worker&&cursor<points.length)await pause();
        }
      }
      check();
      signal?.addEventListener('abort',stop,{once:true});
      try{
        if(parallel)for(let i=0;i<poolSize;i++)pool.push(new Worker(workerURL));
        await Promise.all((parallel?pool:[null]).map(lane));
        check();verify(counts,points.length);
        return {counts,ms:performance.now()-start};
      }finally{signal?.removeEventListener('abort',stop);stop()}
    }
    let parallel=null;
    if(workerURL&&typeof Worker==='function'){
      try{parallel=await measure(true)}catch{check()}
    }
    const serial=!parallel||compare?await measure(false):null;
    if(parallel&&serial&&!serial.counts.every((n,i)=>n===parallel.counts[i]))
      throw Error('Résultats divergents. Vérification nécessaire.');
    return {counts:(serial||parallel).counts,workers:parallel?poolSize:0,parallelMs:parallel?.ms,serialMs:serial?.ms};
  }

  async function remote(id,points,origin,limits,meta,signal,counts){
    if(!window.atlasRequest || !Number.isSafeInteger(meta.at))
      return 'Relevé embarqué daté et connexion au serveur requis. Résultat local conservé.';
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    signal.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,20000);
    try{
      const body={id,origin:{lat:+origin.lat,lon:+origin.lon},limits,readAt:meta.at};
      const r=await window.atlasRequest('/api/atlas/shards',body,{signal:controller.signal});
      if(controller.signal.aborted)throw abort();
      const modes={distributed:'Répartition confirmée',mixed:'Répartition partielle',fallback:'Repli sur le serveur principal',local:'Serveur principal seul'};
      verify(r.counts,points.length);
      if(r.id!==id||r.readAt!==meta.at||r.total!==points.length||!Object.hasOwn(modes,r.mode)||
        ![r.remoteParts,r.localParts,r.fallbackParts,r.peers].every(n=>Number.isSafeInteger(n)&&n>=0)||
        !Number.isFinite(r.ms)||r.ms<0)throw Error();
      if(!counts.every((v,k)=>r.counts[k]===v))
        return 'Divergence avec le serveur. Seuls les chiffres locaux sont présentés. Vérifie les versions du relevé.';
      return modes[r.mode]+' · '+r.peers+' instances distantes · '+r.localParts+' lots sur le serveur principal · '+r.remoteParts+' lots distants · '+r.fallbackParts+' reprises · '+number(r.ms)+' ms hors transport navigateur. Comptages identiques.';
    }catch{
      if(signal.aborted)throw abort();
      return 'Contrôle serveur indisponible ou interrompu. Le calcul reste local.';
    }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
  }

  let task;
  const number=n=>n.toLocaleString('fr-FR',{maximumFractionDigits:4});
  const control='style="min-height:44px"';
  window.atlasCompute=()=>{
    task?.abort();
    const live=window.ATLAS_LIVE;
    const layers=(live?.catalog()||[]).filter(d=>live.isOn(d.id)&&!live.inspect(d.id).loading&&live.samples(d.id)?.length);
    const panelEl=panel('compute','Calcul spatial',`
      <h2>Répartition par distance</h2>
      <p>Chaque position du relevé compte une fois. Les distances sont calculées à vol d’oiseau.</p>
      <button data-refresh ${control}>Actualiser les couches</button>
      ${layers.length?`<form>
        <label>Relevé actif<select name="layer" ${control}></select></label>
        <label>Origine<select name="place" ${control}><option value="map">Centre de la carte</option><option value="selection">Sélection actuelle</option></select></label>
        <div class="row">${[5,25,100].map((value,i)=>`<label style="flex:1;min-width:60px">Rayon ${i+1} (km)<input ${control} required type="number" min="0.001" max="20016" step="any" name="r${i}" value="${value}"></label>`).join('')}</div>
        <label><input name="compare" type="checkbox" checked> Vérifier en mode séquentiel et comparer les durées</label>
        <p><label><input name="server" type="checkbox"> Comparer avec les serveurs ATLAS</label></p>
        <small>Sur demande, le centre, les rayons et la référence du relevé public sont transmis au serveur et à ses instances configurées. Les positions du fichier restent ici.</small>
        <p><button class="submit" ${control}>Calculer</button> <button type="button" data-stop hidden ${control}>Annuler</button></p>
      </form>`:'<p>Active un relevé ponctuel dans Sources. Une couche partielle ou encore en chargement est exclue.</p>'}
      <progress style="width:100%" hidden></progress>
      <p role="status"></p><section data-results></section>`);
    const body=panelEl.querySelector('.body');body.hidden=false;
    body.querySelector('[data-refresh]').onclick=window.atlasCompute;
    const form=body.querySelector('form');
    if(!form)return;
    const fields=form.elements;
    for(const d of layers)fields.layer.add(new Option(d.label||d.id,d.id));
    const stop=body.querySelector('[data-stop]'),report=body.querySelector('[data-results]'),status=body.querySelector('[role=status]'),bar=body.querySelector('progress');
    stop.onclick=()=>task?.abort();
    form.onchange=()=>{task?.abort();report.replaceChildren();status.textContent=''};
    form.onsubmit=async event=>{
      event.preventDefault();task?.abort();
      const controller=task=new AbortController();
      const id=fields.layer.value,points=live.samples(id),meta=live.inspect(id);
      const p=fields.place.value==='selection'?selected:{lat,lon};
      const origin={lat:p?.lat,lon:p?.lon};
      const limits=[0,1,2].map(i=>fields['r'+i].valueAsNumber);
      report.replaceChildren();
      if(!live.isOn(id)||meta.loading||!points?.length){status.textContent='Relevé indisponible. Actualise les couches.';return}
      if(!valid(origin.lat,90)||!valid(origin.lon,180)){status.textContent='Sélectionne un lieu sur la carte.';return}
      const progress=(mode,n,total)=>{bar.max=total;bar.value=n;status.textContent=mode+' · '+number(n)+' / '+number(total)};
      const monitor=setInterval(()=>{if(!body.isConnected||!form.isConnected)controller.abort()},200);
      stop.hidden=bar.hidden=false;
      form.querySelector('.submit').disabled=true;
      status.textContent='Préparation du calcul…';bar.value=0;
      try{
        const result=await run(points,origin,limits,{progress,signal:controller.signal,compare:fields.compare.checked});
        let remoteNote='';
        if(task!==controller||controller.signal.aborted)return;
        if(fields.server.checked){
          status.textContent='Vérification auprès du serveur…';
          remoteNote=await remote(id,points,origin,limits,meta,controller.signal,result.counts);
        }
        if(task!==controller||controller.signal.aborted)return;
        if(!live.isOn(id)||live.samples(id)!==points||live.inspect(id).loading)throw Error('Le relevé a changé. Relance le calcul.');
        const {counts,workers,parallelMs,serialMs}=result;
        const n=points.length-counts[4];
        const labels=['Jusqu’à '+number(limits[0])+' km',...limits.slice(1).map((x,i)=>'Plus de '+number(limits[i])+' à '+number(x)+' km'), 'Plus de '+number(limits[2])+' km'];
        const notes=meta.derived?'Positions dérivées':/dvf|cadastre|fr-ban/.test(id)?'Centres de mailles':'Positions du relevé';
        status.textContent=number(n)+' positions valides · '+number(counts[4])+' écartées';
        const duration=ms=>number(ms)+' ms';
        report.innerHTML=`<div class="tile"><strong>${notes}</strong><p>${number(+origin.lat)}° · ${number(+origin.lon)}°</p>
          ${n?labels.map((label,i)=>`<p>${label} · <strong>${number(counts[i])}</strong> (${number(counts[i]*100/n)} %)</p><div style="background:#264257;height:5px"><div style="background:#8ddcc9;height:100%;width:${counts[i]*100/n}%"></div></div>`).join(''):'Aucune coordonnée valide.'}
          </div><div class="tile">${workers?'Calcul parallèle · '+workers+' tâches locales · '+duration(parallelMs):'Calcul parallèle indisponible. Repli séquentiel.'}
          ${serialMs!=null?'<p>Calcul séquentiel · '+duration(serialMs)+'</p>':''}
          ${workers&&serialMs!=null?'<b>Comptages identiques</b> · '+(parallelMs<serialMs?'parallèle':'séquentiel')+' plus rapide de '+duration(Math.abs(parallelMs-serialMs)):''}</div>
          ${remoteNote?'<div class="tile" data-remote>'+remoteNote+'</div>':''}
          <small>Mesure sur cet appareil, démarrage et transfert inclus. Les comptages portent sur des positions, indépendamment des volumes associés.</small>`;
      }catch(error){if(task===controller)status.textContent=controller.signal.aborted?'Calcul annulé.':error.message}
      finally{clearInterval(monitor);if(task===controller){bar.hidden=stop.hidden=true;form.querySelector('.submit').disabled=false}}
    };
  };
})();
