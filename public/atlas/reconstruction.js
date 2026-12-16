/* Scene coordinates are metres, +Y up. Survey poles are observations, never a water surface. */
(()=>{
  'use strict';
  const finite=Number.isFinite;
  const located=p=>finite(p?.lat)&&finite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;
  const line=(positions,color,mode='lines')=>({positions:new Float32Array(positions),color,mode});
  function survey(points,origin,scale=1,highlight=-1){
    const rows=[],tips=[],picked=[];
    for(const [i,p] of points.entries()){
      if(!located(p)||!finite(p.height))continue;
      const x=((p.lon-origin.lon+540)%360-180)*111195*Math.cos(origin.lat*Math.PI/180);
      const z=(origin.lat-p.lat)*111195;
      const end=[x,p.height*scale,z];
      rows.push(x,0,z,...end);tips.push(...end);
      if(i===highlight)picked.push(...end);
    }
    return rows.length?[line(rows,'#55cabc'),line(tips,'#a7f8db','points'),
      ...(picked.length?[{...line(picked,'#ffac50','points'),pointSize:13}]:[])]:[];
  }
  function gridFor(observations){
    // Grid on the relative zero plane. No terrain or coastline is inferred.
    const x=[],z=[],grid=[];
    for(let i=0;i<observations.length;i+=3){x.push(observations[i]);z.push(observations[i+2])}
    const step=10000;
    const bounds=values=>[Math.floor(Math.min(...values)/step)-1,Math.ceil(Math.max(...values)/step)+1];
    const [a,b]=bounds(x),[c,d]=bounds(z);
    for(let i=a;i<=b;i++)grid.push(i*step,0,c*step,i*step,0,d*step);
    for(let j=c;j<=d;j++)grid.push(a*step,0,j*step,b*step,0,j*step);
    return line(grid,'#275062');
  }
  function track(events){
    // No line across gaps. Point cloud only, in a local tangent approximation.
    const rows=events.filter(p=>located(p)&&finite(p.altitude));
    if(!rows.length)return [];
    const origin=rows[0];
    return [line(rows.flatMap(p=>[((p.lon-origin.lon+540)%360-180)*111195*Math.cos(origin.lat*Math.PI/180),
      p.altitude,(origin.lat-p.lat)*111195]),'#ffbc70','points')];
  }
  function phases(before,after){
    const current=new Map(after.map(m=>[m.id,m]));
    const past=new Set(before.map(m=>m.id));
    const removed=before.filter(m=>!current.has(m.id));
    const added=after.filter(m=>!past.has(m.id));
    return {removed:removed.length,added:added.length,meshes:[
      ...removed.map(m=>({...m,color:'#f18963'})),
      ...after.map(m=>({...m,color:past.has(m.id)?'#899da6':'#43dab0'}))]};
  }
  function parseSeries(raw){
    const d=JSON.parse(raw);
    if(!d?.name||typeof d.name!=='string'||typeof d.source!=='string'||!d.source.trim()||
       !Array.isArray(d.events)||!d.events.length||d.events.length>5000)throw Error('Nom, source et 1 à 5 000 observations requis.');
    let last=-Infinity;
    const events=d.events.map((e,i)=>{
      const t=Date.parse(e?.time);
      if(!located(e)||!finite(e.altitude)||Math.abs(e.altitude)>1e6||!finite(t)||!/(Z|[+-]\d\d:\d\d)$/.test(e.time)||t<=last)
        throw Error('Observation '+(i+1)+' incorrecte. Vérifiez la date, le fuseau, l’ordre, la position et l’altitude.');
      last=t;
      return {time:e.time,label:String(e.label??'Mesure '+(i+1)),lat:e.lat,lon:e.lon,altitude:e.altitude,source:d.source};
    });
    return {id:'local',name:d.name,source:d.source,events,lat:events[0].lat,lon:events[0].lon,
      date:events[0].time.slice(0,10),description:'Import local · altitudes en mètres. Référentiel déclaré par le fournisseur. Les points ne sont pas interpolés.'};
  }
  function envelopes(data){
    const all=data?.primitives;
    if(data?.etat!=='ok'||!Array.isArray(all)||!all.length||all.length>5000)
      throw Error('Aucune géométrie Revit exploitable ou plus de 5 000 éléments.');
    const seen=new Set();
    return all.map(({id,min,max})=>{
      if(!String(id??'').trim()||seen.has(String(id))||![min,max].every(v=>Array.isArray(v)&&v.length===3&&v.every(finite))||
        min.some((v,i)=>v>max[i]))throw Error('Enveloppe Revit ou identifiant invalide.');
      seen.add(String(id));
      const vertices=[],edges=[];
      for(let i=0;i<8;i++){
        vertices.push((i&1?max:min)[0],(i&4?max:min)[2],-(i&2?max:min)[1]);
        for(const bit of [1,2,4])if(!(i&bit))edges.push(i,i|bit);
      }
      return {id:'revit-'+id,positions:new Float32Array(vertices),indices:new Uint32Array(edges),mode:'lines',color:'#95d7ff'};
    });
  }
  function threshold(meshes,h){
    let count=0;
    const result=meshes.map(m=>{
      let below=false;
      for(let i=1;i<m.positions.length;i+=3)if(m.positions[i]<=h){below=true;break}
      if(below)count++;
      return {...m,color:below?'#42cdf2':'#617681'};
    });
    return {meshes:result,count};
  }
  function profile(rows,n){
    const start=Date.parse(rows[0].time),end=Date.parse(rows.at(-1).time);
    const high=Math.max(...rows.map(r=>r.altitude),1);
    const dots=rows.map((r,i)=>{
      const x=12+376*(Date.parse(r.time)-start)/(end-start||1),y=138-124*r.altitude/high;
      return '<circle cx="'+x+'" cy="'+y+'" r="'+(i===n?6:2.8)+'" fill="'+(i===n?'#ffbc70':'#95e9c9')+'"/>';
    });
    const row=rows[n];
    return '<strong>Hauteur radio · '+row.radioAltitudeFt+' ft</strong> · '+row.airspeedKt+' kt'+
      '<svg viewBox="0 0 400 150" role="img" aria-label="Hauteur radio en fonction du temps"><path d="M8 10 V140 H392" fill="none" stroke="#648190"/>'+dots.join('')+'</svg>'+
      'Temps écoulé · '+((Date.parse(row.time)-start)/1000).toFixed(1)+' s · Profil sans trajectoire GPS';
  }
  function phaseAt(models,instant){
    // A date-only state cannot establish which hour of the same day it represents.
    if(!/^\d{4}-\d{2}-\d{2}/.test(instant))return null;
    return models.filter(m=>m.time<instant.slice(0,10)&&m.type==='Relevé').at(-1)||null;
  }
  window.AtlasReconstructionTools={survey,track,phases,parseSeries,envelopes,threshold,phaseAt};
  const sessions=new Map(),localSites=[];
  let localSequence=0;
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function cite(item){
    const title=escape(item.source||'Source non renseignée');
    try{const u=new URL(item.url);if(u.protocol==='https:'&&!u.username&&!u.password)
      return '<a href="'+escape(u.href)+'" target="_blank" rel="noopener noreferrer">'+title+' ↗</a>'}catch{}
    return title;
  }
  window.atlasReconstruction=function(origin){
    if(document.querySelector('#atlas-replay'))return;
    const sites=[...(window.AtlasTsunamis||[]),...(window.AtlasEvents||[]),...(window.AtlasHistoricalLayers?.()||[])];
    if(located(origin))sites.unshift({...origin,id:'place-'+origin.lat+'-'+origin.lon,name:origin.name||'Lieu sélectionné',
      description:'Point d’ancrage de la fiche. Ajoutez une maquette dans le repère du projet. La position seule ne détermine ni orientation ni altitude.'});
    sites.push(...localSites);
    sites.push({name:'Chantier ou transformation urbaine',id:'project',description:'Ajoutez les états successifs du même site, avec la même origine, les mêmes axes et les mêmes unités.'});
    const dialog=document.createElement('dialog');
    dialog.id='atlas-replay';
    dialog.setAttribute('aria-label','Reconstruction historique 3D');
    dialog.innerHTML=`
      <header><strong>ATLAS <span>/ Reconstruction 3D</span></strong>
        <select aria-label="Site ou événement" data-site></select>
        <button data-close aria-label="Fermer la reconstruction">Fermer ×</button></header>
      <div class="ar-grid"><section class="ar-view">
        <canvas tabindex="0" aria-label="Vue 3D. Flèches pour tourner, Maj pour déplacer, plus ou moins pour zoomer."></canvas>
        <div class="ar-badge"></div><button data-reset>Recadrer</button>
        <div class="ar-empty"></div>
        <footer><span data-key></span><span>Glisser pour tourner · Pincer pour zoomer</span></footer>
      </section>
      <aside>
        <div class="ar-nav"><button data-map>Sur le globe ↗</button><button data-save>Exporter les sources</button></div>
        <h2></h2><p data-desc></p><div data-source></div>
        <label data-scale hidden>Relief vertical<select><option value="1">Échelle réelle</option><option value="100">Hauteurs × 100</option><option value="1000">Hauteurs × 1 000</option></select></label>
        <div data-current></div>
        <details data-import><summary>Importer une phase Revit / GLB</summary>
          <p>Revit → IFC → convertisseur ATLAS → GLB. Utilisez la même origine métrique à chaque export. Les textures et animations ne sont pas lues.</p>
          <label>Date de l’état<input type="date" data-date></label>
          <label>Nature<select data-type><option>Relevé</option><option>Projet</option><option>Simulation</option></select></label>
          <label>GLB ou enveloppes JSON du pont Revit · 64 Mio<input type="file" accept=".glb,.json" data-file></label>
          <p>Conservation en mémoire dans cet onglet. Aucun envoi au serveur.</p>
        </details>
        <details><summary>Importer des observations datées</summary>
          <p>JSON · 5 000 mesures maximum, par ordre chronologique. Une série par objet, altitude en mètres.</p>
          <button data-template>Modèle JSON</button>
          <input type="file" aria-label="Observations JSON" accept=".json" data-json>
        </details>
        <div data-models></div>
        <div role="status"></div>
      </aside></div>
      <section class="ar-time">
        <div><button data-prev aria-label="Précédent">‹</button><button data-play>Lire</button><button data-next aria-label="Suivant">›</button>
          <input aria-label="Étape de la reconstruction" type="range" min="0" value="0" step="1">
          <output></output></div>
        <div class="ar-list"></div>
      </section>`;
    document.body.append(dialog);
    const q=s=>dialog.querySelector(s);
    const canvas=q('canvas'),slider=q('[type=range]'),select=q('[data-site]'),status=q('[role=status]');
    let viewKey,renderer,problem='',timer,site,models,rows,index,sequence=0,mode,compare=false;
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    dialog.showModal();
    try{renderer=window.AtlasReconstructionRender(canvas)}catch(e){problem=e.message}
    function stop(){clearInterval(timer);timer=null;q('[data-play]').textContent='Lire'}
    dialog.onclose=()=>{stop();sequence++;renderer?.dispose();dialog.remove()};
    q('[data-close]').onclick=()=>dialog.close();
    q('[data-reset]').onclick=()=>renderer?.reset();
    q('[data-map]').onclick=()=>{
      const item=rows[index];
      const p=located(item)?item:site;
      if(!located(p))return;
      dialog.close();
      focus({lat:p.lat,lon:p.lon,name:item?.label||site.name,id:site.id},site.points?90:140);
    };
    function download(data,name){
      const a=document.createElement('a');
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    q('[data-template]').onclick=()=>download({name:'',source:'',events:[{time:'AAAA-MM-JJThh:mm:ssZ',lat:null,lon:null,altitude:null,label:''}]},'mesures-atlas.json');
    q('[data-save]').onclick=()=>download({site,phases:models.map(({time,label,type})=>({time,label,type}))},'sources-atlas.json');
    function options(){
      select.innerHTML=sites.map((s,i)=>'<option value="'+i+'">'+escape(s.name)+'</option>').join('');
    }
    function openSite(i){
      stop();sequence++;select.value=String(i);site=sites[i];status.textContent='';
      models=sessions.get(site.id)||[];
      q('h2').textContent=site.name;
      q('[data-desc]').textContent=site.description||'';
      q('[data-source]').innerHTML=site.source?cite(site):'';
      q('[data-import]').open=site.id==='project';
      q('[data-date]').value=site.date?.slice(0,10)||'';
      q('[data-scale] select').value=site.points?'1000':'1';
      compare=false;
      timeline(models.length?'models':'records');
    }
    function timeline(next,at=0){
      stop();mode=next;viewKey=null;
      rows=mode==='models'?models:site.points||site.events||[];
      q('[data-scale]').hidden=mode==='models'||!site.points;
      q('[data-models]').innerHTML=models.length?`
        <button data-switch>${mode==='models'?'Revoir les relevés':'Voir les phases 3D'}</button>
        ${mode==='models'?'<button data-remove>Retirer cette phase</button><label><input type="checkbox" data-diff> Comparer à la phase précédente par identifiant</label><label>Scénario · cote locale en mètres<input type=number data-level step=any placeholder="Sans seuil"></label>':''}`:'';
      if(q('[data-switch]'))q('[data-switch]').onclick=()=>timeline(mode==='models'?'records':'models');
      if(models.length&&mode==='records'&&site.events?.length){
        q('[data-models]').insertAdjacentHTML('beforeend','<label><input type="checkbox" data-sync> Afficher le dernier relevé 3D antérieur au jour de l’étape</label>');
        q('[data-sync]').onchange=()=>draw(index);
      }
      if(q('[data-remove]'))q('[data-remove]').onclick=()=>{
        models.splice(index,1);
        if(!models.length)sessions.delete(site.id);
        timeline(models.length?'models':'records',Math.max(0,index-1));
      };
      if(q('[data-diff]')){
        q('[data-level]').onchange=()=>draw(index);
        q('[data-diff]').checked=compare;
        q('[data-diff]').onchange=e=>{compare=e.target.checked;draw(index)};
      }
      slider.max=Math.max(0,rows.length-1);
      slider.disabled=q('[data-play]').disabled=rows.length<2;
      q('[data-play]').title=site.points&&mode==='records'?'Parcourir les stations, sans simuler la vague':'Une étape par seconde, intervalles non proportionnels';
      draw(at);
    }
    function draw(n){
      index=Math.min(Math.max(0,n),Math.max(0,rows.length-1));
      const item=rows[index],scale=+q('[data-scale] select').value;
      let meshes=[],key='',tag='',note='';
      if(mode==='models'&&item){
        meshes=item.meshes;tag=item.type+' · '+item.time;
        key=meshes.length+' maillages · repère local en mètres';
        const level=q('[data-level]');
        if(level.value && finite(level.valueAsNumber)){
          const result=threshold(meshes,level.valueAsNumber);
          meshes=result.meshes;
          tag='Scénario géométrique · '+level.valueAsNumber+' m';
          key=result.count+' / '+meshes.length+' maillages avec au moins un sommet sous la cote ou à son niveau';
          note='Le bleu signale une exposition géométrique potentielle, sans écoulement ni calcul de dommages. La cote est locale au projet. Comparaison suspendue.';
        }else if(compare&&index>0&&[...rows[index-1].meshes,...meshes].some(m=>m.id.startsWith('glb-'))){
          note='Comparaison impossible sans identifiants stables. Utilisez le convertisseur IFC qui conserve les GUID.';
        }else if(compare&&index>0){
          const delta=phases(rows[index-1].meshes,meshes);meshes=delta.meshes;
          key='Vert · '+delta.added+' nouveaux ID / Orange · '+delta.removed+' ID absents';
          note='Même identifiant en gris. Une modification de forme à identifiant constant reste grise. Vérifiez le repère et la stabilité des GUID.';
        }
      }else if(site.points&&item){
        meshes=survey(rows,site,scale,index);
        meshes.unshift(gridFor(meshes[1].positions));
        tag='Verticale × '+scale+' · '+item.height+' m mesurés';
        key='Grille ≈ 10 km · orange = station choisie · aucune vague simulée';
        note=[item.kind==='runup'?'Altitude maximale atteinte':'Cote d’inondation',item.height+' m',item.datum,finite(item.depth)?'Profondeur locale '+item.depth+' m':''].filter(Boolean).join(' · ');
      }else{
        meshes=track(rows.slice(0,index+1));tag='Chronologie · '+(site.date||'dossier local');
        key=meshes.length?'Positions et altitudes documentées · projection locale':'';
        if(finite(item?.altitude))note='Hauteur indiquée · '+item.altitude.toFixed(2)+' m';
      }
      const sync=q('[data-sync]')?.checked;
      if(sync){
        const ref=phaseAt(models,item?.time);
        if(ref){
          meshes=ref.meshes;tag='Relevé 3D · '+ref.time;
          key=ref.label+' · État antérieur, sans déformation simulée';
        }else note+=' Aucun relevé 3D antérieur à cette date.';
      }
      q('[data-map]').disabled=!located(item)&&!located(site);
      q('.ar-badge').textContent=tag;
      q('[data-key]').textContent=key;
      const empty=q('.ar-empty');
      let err=problem;
      const key3d=mode==='models'?'bim':sync?'archive':site.points?'survey-'+scale:null;
      try{renderer?.setScene(meshes,{keepView:!!key3d&&viewKey===key3d});viewKey=meshes.length?key3d:null}catch(e){err=e.message}
      empty.hidden=!!meshes.length&&!err;canvas.style.visibility=empty.hidden?'visible':'hidden';
      empty.textContent=err||(!meshes.length?(item?'Aucune géométrie 3D vérifiée à cette étape. Consultez le relevé ou ajoutez un état du site.':'Ajoutez une phase datée pour ouvrir la scène 3D.'):'');
      if(item?.altitudeReference==='radio'&&site.id==='asiana-214'&&!meshes.length)empty.innerHTML=profile(rows,index);
      if(item&&site.id==='notre-dame-2019'&&mode==='records'&&!meshes.length)
        empty.innerHTML='<strong>'+escape(item.time)+'</strong><p>'+escape(item.label)+'</p><small>Aucune géométrie vérifiée pour cette étape</small>';
      q('[data-reset]').hidden=!empty.hidden;
      q('[data-current]').innerHTML=item?`<small>${escape(item.time||site.date)} · ${site.points&&mode==='records'?'Station':'Étape'} ${index+1}</small>
        <h3>${escape(item.label||item.name||'Relevé')}</h3>${located(item)?'<p>'+item.lat.toFixed(5)+'°, '+item.lon.toFixed(5)+'°</p>':''}
        <p>${escape(note)}</p>${item.source?cite(item):''}`:'';
      slider.value=index;
      q('output').textContent=rows.length?(index+1)+' / '+rows.length:'—';
      q('[data-prev]').disabled=!index;
      q('[data-next]').disabled=index>=rows.length-1;
      const list=q('.ar-list');list.replaceChildren();let current;
      for(let i=Math.max(0,index-4);i<Math.min(rows.length,index+5);i++){
        const b=document.createElement('button');b.textContent=rows[i].time||rows[i].label||'Station '+(i+1);
        b.setAttribute('aria-current',String(i===index));b.onclick=()=>{stop();draw(i)};list.append(b);
        if(i===index)current=b;
      }
      if(current)list.scrollLeft=current.offsetLeft-list.offsetLeft-list.clientWidth/2+current.clientWidth/2;
    }
    q('[data-prev]').onclick=()=>{stop();draw(index-1)};
    q('[data-next]').onclick=()=>{stop();draw(index+1)};
    q('[data-play]').onclick=()=>{
      if(timer)return stop();
      if(index===rows.length-1)draw(0);
      q('[data-play]').textContent='Pause';
      timer=setInterval(()=>{draw(index+1);if(index===rows.length-1)stop()},1000);
    };
    slider.oninput=()=>{stop();draw(+slider.value)};
    q('[data-scale] select').onchange=()=>draw(index);
    select.onchange=()=>openSite(+select.value);
    async function load(input,json){
      const file=input.files[0];input.value='';
      if(!file)return;
      const token=++sequence;
      const time=q('[data-date]').value,type=q('[data-type]').value;
      stop();
      try{
        if(file.size>(json?4:64)*1024*1024)throw Error('Fichier trop volumineux.');
        if(json){
          const data=parseSeries(await file.text());if(token!==sequence)return;
          if(localSites.length>=20)throw Error('Limite de 20 séries par session.');data.id='series-'+(++localSequence);localSites.push(data);sites.push(data);options();openSite(sites.length-1);return;
        }
        if(!/^\d{4}-\d{2}-\d{2}$/.test(time)||models.some(m=>m.time===time))throw Error('Choisissez une date distincte pour cette phase.');
        status.textContent='Lecture de la maquette…';
        const buf=await file.arrayBuffer();if(token!==sequence)return;
        const box=/\.json$/i.test(file.name);
        const meshes=box?envelopes(JSON.parse(new TextDecoder().decode(buf))):window.AtlasReconstructionGLB(buf);
        const size=meshes.reduce((sum,m)=>sum+m.positions.byteLength+m.indices.byteLength,0);
        const used=[...sessions.values()].flat().reduce((n,m)=>n+m.size,0);
        if(used+size>192*1024*1024)throw Error('Limite de mémoire atteinte. Retirez une phase.');
        const m={time,label:(box?'Enveloppes Revit · ':'')+file.name,type,meshes,size};
        models.push(m);models.sort((a,b)=>a.time.localeCompare(b.time));
        sessions.set(site.id,models);status.textContent='Phase ajoutée localement.';
        timeline('models',models.indexOf(m));
      }catch(e){if(token===sequence)status.textContent=e.message}
    }
    q('[data-file]').onchange=e=>load(e.target,false);
    q('[data-json]').onchange=e=>load(e.target,true);
    options();openSite(0);
  };
})();
