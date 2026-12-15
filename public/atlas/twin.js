// Archives locales du périmètre. Le suivi nécessite un consentement explicite par session.
(()=>{
  'use strict';
  const key='atlas.twin.1', overlay='twin:history', cap=240, max=64, rad=Math.PI/180;
  const coord=(x,limit)=>['string','number'].includes(typeof x)&&String(x).trim()!==''&&Math.abs(x)<=limit;
  const valid=p=>p&&coord(p.lat,90)&&coord(p.lon,180);
  const display=d=>d!=null&&Number.isFinite(+new Date(d))?new Date(d).toLocaleString('fr-FR'):'date inconnue';
  let dispose;
  function distance(a,b){
    const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2;
    return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
  }
  function ring(o){
    const d=o.radius/6371, l=o.lat*rad;
    return Array.from({length:121},(_,i)=>{
      const t=i*Math.PI/60;
      const a=Math.asin(Math.max(-1,Math.min(1,Math.sin(l)*Math.cos(d)+Math.cos(l)*Math.sin(d)*Math.cos(t))));
      const b=o.lon+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(l),Math.cos(d)-Math.sin(l)*Math.sin(a))/rad;
      return {lat:a/rad,lon:((b+540)%360)-180};
    });
  }
  const sameZone=(a,b)=>a.lat===b.lat&&a.lon===b.lon&&a.radius===b.radius;
  function difference(a,b){
    if(!a||!sameZone(a.zone,b.zone))return 'Aucune capture antérieure sur ce périmètre';
    if(a.invalid||b.invalid||a.unit!==b.unit||a.derived!==b.derived||a.provider!==b.provider||a.id!==b.id)
      return 'Comparaison suspendue · couverture ou définition différente';
    if(a.readAt==null||b.readAt==null||!(new Date(b.readAt)>new Date(a.readAt)))
      return 'Aucun relevé ultérieur daté · évolution indéterminée';
    const delta=b.count-a.count;
    return (delta>0?'+':'')+delta.toLocaleString('fr-FR')+(Math.abs(delta)===1?' position':' positions')+' depuis la capture du '+display(a.date);
  }
  async function capture(api,id,zone,cancel){
    const rows=api.samples(id),meta=api.inspect(id);
    if(!api.isOn(id)||meta.loading||meta.missing||!rows?.length)throw Error('Choisis un relevé actif, complet et chargé.');
    const desc=api.catalog().find(x=>x.id===id)||{};
    const snap={zone,id,label:desc.label||id,unit:desc.unit||null,provider:meta.provider||null,
      derived:!!meta.derived,readAt:meta.at??null,date:Date.now(),total:rows.length,invalid:0,count:0,
      sample:[],method:'Haversine · rayon terrestre 6371 km · v1',
      layers:typeof snapshotLayers==='function'?snapshotLayers():null};
    for(let i=0;i<rows.length;i++){
      if(i&&i%12000===0){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(cancel())return null;
      }
      const p=rows[i];
      if(!valid(p)){snap.invalid++;continue}
      if(distance(zone,p)>zone.radius)continue;
      snap.count++;
      if(snap.sample.length<cap)snap.sample.push({lat:+p.lat,lon:+p.lon});
    }
    if(!api.isOn(id)||api.samples(id)!==rows||api.inspect(id).loading)
      throw Error('La couche a changé. Relance la capture.');
    if(snap.invalid===snap.total)throw Error('Aucune position exploitable.');
    return snap;
  }
  const time=d=>d==null?NaN:+new Date(d);
  const alike=(a,b)=>sameZone(a.zone,b.zone)&&a.id===b.id&&a.unit===b.unit&&a.provider===b.provider&&
    a.derived===b.derived&&a.method===b.method;
  function series(list,ref){
    const samples=new Map();
    for(const s of list){
      if(!alike(ref,s)||s.invalid||!Number.isFinite(time(s.readAt)))continue;
      if(samples.has(time(s.readAt))&&samples.get(time(s.readAt))!==s.count)
        throw Error('Valeurs divergentes pour une même date de relevé.');
      samples.set(time(s.readAt),s.count);
    }
    const rows=[...samples].sort((a,b)=>a[0]-b[0]);
    const step=rows[1]?.[0]-rows[0]?.[0];
    return {
      regular:rows.every(([t],i)=>!i||t-rows[i-1][0]===step),
      count:rows.length,
      csv:['date,positions',...rows.map(([t,n])=>new Date(t).toISOString()+','+n)].join('\n')
    };
  }
  // La date source décide si le lecteur doit rafraîchir les points.
  async function probe(api,id,zone,history,signal){
    if(window.ATLAS_OPEN_BASES?.has(id))throw Error('Le suivi exige un index publié avec date de relevé.');
    const response=await fetch('/data/layers/index.json',{cache:'no-store',signal});
    if(!response.ok)throw Error('Index indisponible.');
    const manifest=await response.json();
    const desc=manifest.layers?.find(l=>l.id===id);
    if(!desc||!Number.isFinite(time(desc.readAt)))throw Error('Horodatage source absent.');
    const prior=history.filter(s=>s.id===id&&sameZone(zone,s.zone)&&Number.isFinite(time(s.readAt)));
    if(prior.some(s=>time(s.readAt)>=time(desc.readAt)))return null;
    if(desc.bytes>16*1024*1024||Number(Array.isArray(desc.parts)?desc.parts.length:desc.parts)>16)
      throw Error('Relevé trop volumineux pour le suivi.');
    if(signal.aborted||!api.isOn(id))throw Error('Lecture interrompue.');
    const before=time(api.inspect(id).at);
    if(before>time(desc.readAt))throw Error('Index plus ancien que le relevé chargé.');
    if(before!==time(desc.readAt))await api.load(id,{descriptor:desc,signal});
    if(signal.aborted||time(api.inspect(id).at)!==time(desc.readAt))
      throw Error('Version du relevé non confirmée.');
    const item=await capture(api,id,zone,()=>signal.aborted);
    if(item?.invalid)throw Error('Coordonnées incomplètes.');
    return item;
  }
  function read(){
    const list=JSON.parse(localStorage.getItem(key)||'[]');
    if(!Array.isArray(list)||list.some(s=>!valid(s?.zone)||typeof s.zone.lat!=='number'||typeof s.zone.lon!=='number'||typeof s.count!=='number'||!Array.isArray(s.sample)||!s.sample.every(valid)||!Number.isFinite(s.zone.radius)))throw Error('Historique local illisible.');
    return list;
  }
  window.atlasTwin=()=>{
    dispose?.();
    const api=window.ATLAS_LIVE, win=panel('twin','Historique territorial',''), body=win.querySelector('.body');
    body.hidden=false;
    let history;
    try{history=read()}catch{body.textContent='Historique inaccessible. Vérifie le stockage du navigateur.';return}
    let zone=history[0]?.zone||null, choice=history[0]?.id, message='', playing=null, closed=false, revision=0;
    if(!api){body.textContent='Le lecteur des relevés est indisponible.';return}
    function stop(){
      if(playing!==null)api.setExternal(overlay,[]);
      playing=null;
    }
    let watcherState=null,interval=15;
    const visible=()=>!document.hidden&&!win.hidden&&!body.hidden&&win.isConnected&&
      !['minimized','closing'].includes(win.dataset.exState);
    function endWatch(){
      if(!watcherState)return;
      clearTimeout(watcherState.timer);watcherState.abort?.abort();watcherState=null;
    }
    function store(snap){
      const latest=read();
      if(latest.some(s=>alike(snap,s)&&(
        Number.isFinite(time(snap.readAt))?time(s.readAt)===time(snap.readAt):
        s.readAt==null&&s.count===snap.count&&s.total===snap.total&&JSON.stringify(s.sample)===JSON.stringify(snap.sample)
      ))){
        message='Aucun relevé ultérieur daté · évolution indéterminée, capture déjà présente.';
        return;
      }
      if(latest.length>=max)throw Error('Historique plein.');
      const next=[snap,...latest];
      localStorage.setItem(key,JSON.stringify(next));history=next;zone=snap.zone;stop();
      message='Capture enregistrée.';
    }
    async function poll(job){
      if(job!==watcherState||closed)return;
      if(!visible()||!api.isOn(job.id)||history.length>=max){
        endWatch();message='Suivi arrêté · panneau inactif, couche masquée ou historique plein.';show();return;
      }
      job.abort=new AbortController();
      const deadline=setTimeout(()=>job.abort.abort(),20000);
      try{
        const item=await probe(api,job.id,job.zone,read(),job.abort.signal);
        if(job!==watcherState||closed)return;
        if(job.abort.signal.aborted||!visible()||!api.isOn(job.id))throw Error('Lecture interrompue.');
        if(item)store(item);else message='Aucune nouvelle version publiée.';
        job.errors=0;
      }catch(error){
        if(job!==watcherState||closed)return;
        job.errors++;
        message='Dernier relevé conservé · '+(error.name==='AbortError'?'délai dépassé':error.message);
      }finally{clearTimeout(deadline)}
      if(job!==watcherState||closed)return;
      job.cycles++;
      if(job.errors>=3||job.cycles>=48||history.length>=max||!visible()){
        endWatch();message+=' Suivi arrêté.';
      }else job.timer=setTimeout(()=>poll(job),interval*60000);
      show();
    }
    function stopHidden(){
      if(document.hidden&&watcherState){endWatch();message='Suivi arrêté · onglet masqué.';show()}
    }
    document.addEventListener('visibilitychange',stopHidden);
    function show(){
      const ids=api.enabledIds().filter(id=>api.samples(id)?.length&&!api.inspect(id).loading);
      if(!watcherState&&!ids.includes(choice))choice=ids.includes(api.thematicId())?api.thematicId():ids[0];
      const labels=new Map(api.catalog().map(d=>[d.id,d.label||d.id]));
      const center=zone||{lat,lon};
      const focusText=center.lat.toFixed(4)+'°, '+center.lon.toFixed(4)+'°';
      const list=history.map((s,i)=>{
        const prev=history.slice(i+1).find(a=>a.id===s.id&&sameZone(a.zone,s.zone));
        return `<article class="tile"><small>${esc(display(s.date))} · ${s.zone.radius} km</small>
          <h3>${esc(s.label)}</h3><small>${s.zone.lat.toFixed(4)}°, ${s.zone.lon.toFixed(4)}° · ${esc(s.provider||s.id)}</small>
          <div class="big">${s.count.toLocaleString('fr-FR')} ${s.count===1?'position':'positions'}</div>
          <small>Relevé · ${esc(display(s.readAt))} · ${s.invalid} exclues sur ${s.total}${s.derived?' · positions dérivées':''}</small>
          <p>${esc(difference(prev,s))}</p>
          <div class="row"><button data-play="${i}">${playing===i?'Arrêter':'Rejouer'}</button>
          <button data-use="${i}">Reprendre la zone</button><button data-remove="${i}">Supprimer</button>
          ${s.layers?'<button data-scene="'+i+'">Restaurer les couches</button>':''}</div>
          ${playing===i?'<p>En turquoise · '+s.sample.length+' premières positions archivées sur '+s.count+', superposées au globe actuel.</p>':''}
        </article>`;
      }).join('');
      body.innerHTML=`<style>#panel-twin :is(button,input,select){min-height:44px}#panel-twin .body{overflow-wrap:anywhere}#panel-twin label{display:block;margin:8px 0}#panel-twin .save{width:100%;background:var(--accent,#cefa98);color:#142423}</style>
        <h2>${zone?'Périmètre verrouillé':'Centre du globe'}</h2><small>${focusText}</small>
        <label>Rayon en km <input id="twinKm" type="number" min="1" max="5000" value="${zone?.radius||50}" ${zone?'disabled':''}></label>
        <label>Relevé actif<select id="twinLayer" ${watcherState?'disabled':''}>${ids.length?ids.map(id=>`<option value="${esc(id)}" ${id===choice?'selected':''}>${esc(labels.get(id)||id)}</option>`).join(''):'<option>Aucun relevé complet</option>'}</select></label>
        <button class="save" data-save ${ids.length?'':'disabled'}>${zone?'Capturer à nouveau':'Fixer la zone et capturer'}</button>
        <div class="row"><button data-reset>Nouveau périmètre</button><button data-refresh>Actualiser la liste</button></div>
        <label>Vérifier les publications<select id="twinInterval" ${watcherState?'disabled':''}>${[5,15,60].map(n=>`<option value="${n}" ${interval===n?'selected':''}>Toutes les ${n} min</option>`).join('')}</select></label>
        <button data-watch ${watcherState||zone&&choice&&history.length<max&&!window.ATLAS_OPEN_BASES?.has(choice)?'':'disabled'}>${watcherState?'Arrêter le suivi':'Activer le suivi'}</button>
        <small>Zone verrouillée et index daté requis. Relevés publiés de 16 Mio et 16 paquets maximum selon l’index. Arrêt au masquage, après 48 contrôles ou 3 erreurs consécutives.</small>
        <div class="row"><button data-csv>Exporter la série CSV</button><button data-scenario>Scénarios</button></div>
        <p role="status">${esc(message)}</p>
        <small>La capture compte les lignes géolocalisées, y compris les centres de mailles. Une variation peut refléter une modification de couverture. Le rejeu conserve jusqu’à ${cap} positions par capture. Les couches restaurées utilisent les versions disponibles.</small>
        <div class="row"><strong>${history.length} / ${max} captures locales</strong><button data-export ${history.length?'':'disabled'}>Exporter JSON</button></div>
        ${list}`;
    }
    body.onchange=e=>{if(e.target.id==='twinLayer'){choice=e.target.value;show()}if(e.target.id==='twinInterval'&&[5,15,60].includes(+e.target.value))interval=+e.target.value};
    body.onclick=async e=>{
      const button=e.target.closest('button');if(!button||closed)return;
      const d=button.dataset, seq=++revision;
      message='';
      try{
        if('watch' in d){
          if(watcherState){endWatch();message='Suivi arrêté.';show();return}
          if(!zone||!choice||!visible()||history.length>=max)throw Error('Fixe la zone et active un relevé disponible.');
          watcherState={id:choice,zone,cycles:0,errors:0};
          message='Lecture en cours…';show();await poll(watcherState);return;
        }
        if('csv' in d||'scenario' in d){
          const ref=history.find(s=>s.id===choice&&zone&&sameZone(zone,s.zone));
          if(!ref)throw Error('Reprends une zone archivée.');
          const data=series(history,ref);
          if(!data.count)throw Error('Aucune mesure comparable datée.');
          if('scenario' in d){
            if(data.count<24||!data.regular)throw Error(data.count+' dates compatibles · 24 mesures régulières requises, sans interpolation.');
            if(typeof window.atlasScenariosFromHistory!=='function')throw Error('Scénarios indisponibles.');
            window.atlasScenariosFromHistory(data.csv);
          }else{
            const link=document.createElement('a');
            link.href=URL.createObjectURL(new Blob([data.csv],{type:'text/csv;charset=utf-8'}));
            link.download='atlas-positions.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500);
          }
          return;
        }
        if('use' in d||'scene' in d||'reset' in d||'remove' in d)endWatch();
        if('save' in d){
          const radius=Number(body.querySelector('#twinKm').value);
          if(!Number.isInteger(radius)||radius<1||radius>5000)throw Error('Rayon entier entre 1 et 5 000 km.');
          if(history.length>=max)throw Error('Historique plein. Exporte les captures avant de libérer de la place.');
          const target=zone||{lat,lon,radius};
          if(!valid(target))throw Error('Centre géographique invalide.');
          button.disabled=true;
          const snap=await capture(api,choice,target,()=>closed||seq!==revision);
          if(!snap||closed||seq!==revision)return;
          store(snap);
        }else if('reset' in d){stop();zone=null}
        else if('play' in d){
          const i=Number(d.play),same=playing===i;stop();
          if(!same){
            const s=history[i];playing=i;
            api.setExternal(overlay,s.sample,{lines:[ring(s.zone)],color:'#38f9dc',label:'Archive · '+display(s.date)});
            focus({...s.zone,name:s.label},Math.min(2000,Math.max(1,3700/s.zone.radius)));
          }
        }else if('use' in d){
          const s=history[+d.use];stop();zone=s.zone;choice=s.id;
          if(!api.isOn(choice))message='Couche inactive. Restaure les couches de cette capture pour la retrouver.';
        }else if('scene' in d){
          const s=history[+d.scene];stop();zone=s.zone;choice=s.id;
          button.disabled=true;await restoreLayers(s.layers);
          if(closed||seq!==revision)return;
          message='Vérifie la version du relevé avant de comparer.';
        }else if('remove' in d){
          const i=Number(d.remove);
          if(!window.confirm('Supprimer cette capture locale du '+display(history[i].date)+' ?'))return;
          const next=read();
          if(JSON.stringify(next[i])!==JSON.stringify(history[i]))throw Error('Historique modifié. Rouvre le panneau.');
          next.splice(i,1);localStorage.setItem(key,JSON.stringify(next));history=next;stop();
        }else if('export' in d){
          const link=document.createElement('a');
          link.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,history})],{type:'application/json'}));
          link.download='atlas-historique.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1500);return;
        }
      }catch(error){message=error.name==='QuotaExceededError'?'Stockage plein. Exporte ton historique.':error.message}
      if(!closed)show();
    };
    const watcher=new MutationObserver(()=>{
      if(!win.isConnected||win.dataset.exState==='closing')dispose();
      else if(win.hidden||body.hidden||win.dataset.exState==='minimized'){revision++;endWatch();stop();show()}
    });
    watcher.observe(win,{attributes:true,attributeFilter:['hidden','data-ex-state']});
    watcher.observe(body,{attributes:true,attributeFilter:['hidden']});
    if(win.parentElement)watcher.observe(win.parentElement,{childList:true});
    dispose=()=>{closed=true;revision++;endWatch();document.removeEventListener("visibilitychange",stopHidden);watcher.disconnect();stop();body.onclick=null;body.onchange=null};
    show();
  };
})();
