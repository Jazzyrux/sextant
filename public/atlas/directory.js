(()=>{
'use strict'
const neutral=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const key='atlas.favorites.v1'
let stars=new Set()
try{stars=new Set(JSON.parse(localStorage.getItem(key)||'[]'))}catch{}
const busy=new Set()
const label=['Relevé','Source','CKAN','Local']
const number=n=>n.toLocaleString('fr-FR')
const date=d=>d&&Number.isFinite(+new Date(d))?new Date(d).toLocaleDateString('fr-FR'):'Date inconnue'
function probeInfo(item){
 const p=item.probe
 const status=p?.ok===false?'Sonde en échec':p?.method==='group-sample'?'Échantillon collectif':p?.ok?'Sonde réussie':'Sonde non documentée'
 return status+' · '+date(p?.checked_at)
}
function build(apis){
 const rows=[],seen=new Set()
 function add(k,item){
  const id=item.id,uid=k+':'+id
  if(id==null||seen.has(uid))return
  seen.add(uid)
  const name=item.label||item.name||item.title||id
  const detail=[item.family,item.region,item.protocol,item.layerKey,item.unit].filter(Boolean).join(' · ')
  rows.push({id,k,uid,name,detail,item,match:neutral([id,name,detail].join(' '))})
 }
 apis[0].catalog().forEach(x=>add(0,x))
 for(const k of [1,2])apis[k].entries().forEach(x=>add(k,x))
 D.categories.forEach(([id,name])=>add(3,{id,name}))
 return rows
}
window.atlasDirectory=root=>{
 if(!root)return
 const apis=[window.ATLAS_LIVE,window.ATLAS_LIVE_SOURCES,window.ATLAS_LIVE_DATASETS]
 const on=r=>r.k===3?active.has(r.id):apis[r.k].isOn(r.id)
 const meta=r=>r.k===0?apis[0].inspect(r.id):{}
 const pos=r=>r.k===0||r.k===3||apis[r.k].located(r.item)
 let rows=[],filtered=[],page=0,timer,stamp='',lastState=''
 const size=24
 root.innerHTML=`<h2>Explorer les couches</h2><div class="catalogHealth"></div><details class="intersection"></details>
 <input type="search" placeholder="Nom, territoire, thème ou identifiant" aria-label="Recherche de couches">
 <div class="controls"><select aria-label="Origine"><option value="">Toutes les origines</option><option value="0">Relevés</option><option value="1">Sources live</option><option value="2">Jeux CKAN lus</option><option value="3">Démo et imports</option></select>
 <select aria-label="État"><option value="">Toutes</option><option value="on">Actives</option><option value="star">Favoris</option><option value="issue">À vérifier</option><option value="point">Avec coordonnées</option></select></div>
 <div class="catalogActions"><button data-do="ckan">Catalogue CKAN</button><button data-do="export">Exporter la sélection</button></div>
 <small class="quantity" aria-live="polite"></small><div class="catalogRows"></div><div class="catalogActions"><button data-do="prev">Précédent</button><span></span><button data-do="next">Suivant</button></div>`
 const q=s=>root.querySelector(s),[origin,mode]=root.querySelectorAll('select')
 function filter(){
  const terms=neutral(q('input[type=search]').value).split(/\s+/).filter(Boolean)
  filtered=rows.filter(r=>{
   if(origin.value!==''&&r.k!==Number(origin.value)||!terms.every(t=>r.match.includes(t)))return false
   switch(mode.value){
    case 'on':return on(r)
    case 'star':return stars.has(r.uid)
    case 'point':return r.k===0?meta(r).type==='points'||r.item.points>0:r.k!==3&&pos(r)
    case 'issue':return !!(meta(r).error||meta(r).missing||r.item.probe?.ok===false)
    default:return true
   }
  })
  render()
 }
 function render(){
  const pages=Math.max(1,Math.ceil(filtered.length/size))
  page=Math.min(Math.max(page,0),pages-1)
  q('.quantity').textContent=number(filtered.length)+' résultats dans les catalogues chargés'
  q('.catalogRows').innerHTML=filtered.slice(page*size,(page+1)*size).map((r,i)=>{
   const m=meta(r),isOn=on(r),star=stars.has(r.uid),issue=m.error||m.missing
   const desc=r.k===0?number(m.size??(r.item.features||r.item.points||r.item.count||0))+' éléments · '+date(r.item.readAt):r.k===3?'Démonstration et imports':pos(r)?'Position disponible':'Sans coordonnées'
   return `<article data-row="${page*size+i}" class="${isOn?'shown':''}"><div><small>${label[r.k]} · ${esc(r.detail||r.id)}</small><strong>${esc(r.name)}</strong></div>
   <button data-do="star" aria-label="Favori" aria-pressed="${star}">${star?'★':'☆'}</button>
   <small>${esc(desc)}${issue?' · '+(m.missing?m.missing+' morceaux manquants':'Échec de lecture'):''}</small>
   <small>${esc([r.k===1?probeInfo(r.item):'',m.provider||r.item.provider,m.license||r.item.license].filter(Boolean).join(' · '))}</small>
   <footer>${pos(r)?`<button data-do="toggle" aria-pressed="${isOn}" ${busy.has(r.uid)||m.loading?'disabled':''}>${m.loading?'Chargement…':isOn?'Masquer':'Afficher'}</button>`:''}
   ${r.k===1?'<button data-do="card">Fiche</button>':''}
   ${r.k===0&&isOn&&m.type==='points'&&m.size&&!issue?`<button data-do="theme" aria-pressed="${apis[0].thematicId()===r.id}">${apis[0].thematicId()===r.id?'Indicateur actif':'Utiliser comme indicateur'}</button>`:''}
   ${issue?'<button data-do="retry">Réessayer</button>':''}
   ${m.size&&m.type==='points'&&!issue?'<button data-do="study">Étudier</button>':''}</footer></article>`
  }).join('')||'<p>Aucun résultat. Modifie les filtres ou ouvre le catalogue CKAN.</p>'
  q('.catalogActions span').textContent=(page+1)+' / '+pages
  q('[data-do=prev]').disabled=!page;q('[data-do=next]').disabled=page>=pages-1
 }
 // Keep the reference to each loaded version so refreshes cannot silently
 // change the population between choosing layers and reading the result.
 let operation,previousLayers=''
 function refreshJoin(){
  const live=apis[0],box=q('.intersection')
  const available=live.catalog().filter(d=>live.isOn(d.id)&&live.entry(d.id)?.status==='chargée'&&!live.entry(d.id).missing)
  const layers=available.map(d=>[d,live.entry(d.id)])
  const stamp=JSON.stringify(layers.map(([d,e])=>[d.id,e.loadedAt,e.kind]))
  if(previousLayers===stamp)return
  previousLayers=stamp
  operation?.abort()
  const choices=kind=>layers.filter(([,e])=>e.kind===kind).map(([d])=>'<option value="'+esc(d.id)+'">'+esc(d.label||d.id)+' · '+date(d.readAt)+'</option>').join('')
  const pts=choices('points'),areas=choices('polygons')
  box.innerHTML='<summary>Comparer des territoires</summary>'+(!pts||!areas?
   '<p>Active un relevé de points et une couche de polygones. Seules les couches complètes sont proposées.</p>':
   '<label>Positions<select>'+pts+'</select></label><label>Périmètres<select>'+areas+'</select></label><label>Zone A<input list="atlasAreas" placeholder="Tous les périmètres"></label><label>Zone B<input list="atlasAreas" placeholder="Comparaison facultative"></label><datalist id="atlasAreas"></datalist><button type="button">Calculer la couverture</button><output aria-live="polite"></output>')
  if(!pts||!areas)return
  const [p,z]=box.querySelectorAll('select'),go=box.querySelector('button'),output=box.querySelector('output')
  const [left,right]=box.querySelectorAll('input')
  function zoneName(f,i){return String(f.label||f.name||f.properties?.name||f.id||'Zone')+(f.nuts?' · '+f.nuts:'')+' #'+(i+1)}
  const list=box.querySelector('datalist')
  const cancel=()=>{operation?.abort();output.textContent='';go.textContent='Calculer la couverture'}
  function suggestions(field){
   const term=neutral(field.value),records=live.entry(z.value)?.records||[]
   const names=[]
   for(let i=0;i<records.length&&names.length<40;i++){
    const name=zoneName(records[i],i)
    if(neutral(name).includes(term))names.push(name)
   }
   list.replaceChildren(...names.map(name=>new Option(name,name)))
  }
  for(const field of [left,right]){
   field.onfocus=()=>suggestions(field)
   field.oninput=e=>{e.stopPropagation();cancel();suggestions(field)}
  }
  box.onchange=e=>{
   e.stopPropagation()
   if(e.target===z){left.value=right.value='';list.replaceChildren()}
   cancel()
  }
  function zones(records){
   if(!left.value&&!right.value)return [{name:'Ensemble des périmètres',features:records}]
   if(!left.value||left.value===right.value)return []
   const selected=[]
   for(const field of [left,right]){
    if(!field.value)continue
    const index=Number(field.value.match(/#(\d+)$/)?.[1])-1
    if(!records[index]||zoneName(records[index],index)!==field.value)return []
    selected.push({name:field.value,features:[records[index]]})
   }
   return selected
  }
  go.onclick=async()=>{
   if(operation&&!operation.signal.aborted){operation.abort();go.textContent='Calculer la couverture';output.textContent='Calcul annulé';return}
   const job=operation=new AbortController()
   const x=live.entry(p.value),y=live.entry(z.value)
   output.textContent='Calcul local en cours…'
   go.textContent='Annuler'
   try{
    const targets=zones(y.records)
    if(!targets.length){output.textContent='Choisis une zone A dans la liste et, si besoin, une zone B différente.';return}
    const results=[]
    for(const target of targets){
     const r=await window.atlasSpatialJoin.async(x.records,target.features,{signal:job.signal})
     if(job.signal.aborted||!root.isConnected)return
     results.push({...r,name:target.name,count:target.features.length})
    }
    if(!live.isOn(p.value)||!live.isOn(z.value)||x!==live.entry(p.value)||y!==live.entry(z.value)){output.textContent='Les couches ont changé. Relance le calcul.';return}
    const caption=x.derived?'Positions dérivées':/dvf|ban-|cadastre/.test(p.value)?'Centres de mailles':'Positions'
    output.innerHTML='<p>'+caption+' du relevé dans chaque territoire</p>'+results.map(r=>{
     const n=r.inside+r.outside
     if(!n||r.invalidPolygons>=r.count)return '<p>'+esc(r.name)+' · couverture indéterminée</p>'
     return '<div class="tile"><strong>'+esc(r.name)+'</strong><br><b class="amount">'+number(r.inside)+'</b> sur '+number(n)+' · '+(100*r.inside/n).toLocaleString('fr-FR',{maximumFractionDigits:1})+' %'+
       '<br><small>'+number(r.outside)+' dehors · '+number(r.invalid)+' positions écartées · '+number(r.invalidPolygons)+' périmètres invalides'+(r.invalidPolygons?' · couverture partielle':'')+'</small></div>'
    }).join('')+'<small>Part de toutes les positions valides du relevé. Une position sur la limite est incluse. Les zones peuvent se chevaucher. Les volumes ne sont pas additionnés.</small>'
   }catch{if(!job.signal.aborted)output.textContent='Calcul indisponible. Vérifie les deux couches.'}
   finally{if(operation===job){operation=null;go.textContent='Calculer la couverture'}}
  }
 }
 let summary='',previous=''
 function health(){
  const s=apis[1].health(),d=apis[2].health()
  const header=`<strong>${apis[0].catalog().length} relevés · ${number(apis[1].count())} sources</strong><small>Paquets live ${s.read}/${s.total} · CKAN ${d.read}/${d.total}</small><small>${esc(summary)}</small>${s.error?'<button data-do="recover">Reprendre les sources</button>':''}${d.error?'<button data-do="recoverCKAN">Reprendre CKAN</button>':''}`
  if(header!==previous){previous=header;q('.catalogHealth').innerHTML=header}
 }
 function sync(){
  if(!root.isConnected){operation?.abort();return}
  refreshJoin()
  const next=[apis[0].catalog().length,apis[1].count(),apis[2].count()].join()
  if(next!==stamp){stamp=next;rows=build(apis);filter()}
  else if(!root.contains(document.activeElement)){
   const state=filtered.slice(page*size,(page+1)*size).map(r=>[on(r),meta(r).loading,meta(r).status]).join()
   if(state!==lastState){lastState=state;filter()}
  }
  health()
  setTimeout(sync,2500)
 }
 root.oninput=e=>{if(e.target.tagName==='INPUT'){clearTimeout(timer);timer=setTimeout(()=>{page=0;filter()},140)}}
 root.onchange=()=>{page=0;filter()}
 root.onclick=async e=>{
  const b=e.target.closest('[data-do]');if(!b)return
  const a=b.dataset.do,r=filtered[b.closest('article')?.dataset.row]
  if(a==='prev'||a==='next'){page+=a==='next'?1:-1;render();q('input[type=search]').scrollIntoView({block:'nearest'});return}
  if(a==='ckan')return apis[2].open()
  if(a==='export'){
   const data=filtered.map(r=>({origin:label[r.k],id:r.id,name:r.name,active:on(r),favorite:stars.has(r.uid),readAt:r.item.readAt,provider:meta(r).provider||r.item.provider,license:meta(r).license||r.item.license,probe:r.item.probe?.checked_at,method:r.item.probe?.method}))
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));link.download='atlas-couches.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);return
  }
  if(a.startsWith('recover')){b.disabled=true;try{await apis[a==='recover'?1:2].load()}catch{toast('Lecture encore indisponible')}health();return}
  if(!r||busy.has(r.uid))return
  if(a==='card')return apis[1].card(r.id)
  if(a==='theme'){apis[0].setThematic(r.id);filter();return}
  if(a==='study')return window.atlasLab(r.id)
  if(a==='star'){
   stars.has(r.uid)?stars.delete(r.uid):stars.add(r.uid)
   try{localStorage.setItem(key,JSON.stringify([...stars]))}catch{toast('Favoris conservés dans cet onglet')}
  }else if(r.k===3){
   on(r)?active.delete(r.id):active.add(r.id);updateLayers();updateMetrics();dirty=true
  }else{
   busy.add(r.uid);b.disabled=true
   try{if(a==='retry'){await apis[0].load(r.id);window.render?.()}else await apis[r.k].toggle(r.id,r.k===0?true:undefined)}
   catch{toast('Couche indisponible · réessaie plus tard')}
   finally{busy.delete(r.uid)}
  }
  filter();refreshJoin()
 }
 sync()
 fetch('/api/atlas/inventory',{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(x=>{
  if(x.version===1)summary=(x.consistent?'Index cohérents':'Index partiels')+' · Fichiers sondés '+(x.sample?.ok??0)+'/'+(x.sample?.tested??0)+' · Audit des flux '+date(x.feeds?.at)
 }).catch(()=>{summary='Inventaire serveur indisponible · lecture locale'}).finally(health)
}
})()
