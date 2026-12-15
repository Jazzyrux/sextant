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
 root.innerHTML=`<h2>Explorer les couches</h2><div class="catalogHealth"></div>
 <input type="search" placeholder="Nom, territoire, thème ou identifiant" aria-label="Recherche de couches">
 <div class="controls"><select aria-label="Origine"><option value="">Toutes les origines</option><option value="0">Relevés</option><option value="1">Sources live</option><option value="2">Jeux CKAN lus</option><option value="3">Démo et imports</option></select>
 <select aria-label="État"><option value="">Toutes</option><option value="on">Actives</option><option value="star">Favoris</option><option value="issue">À vérifier</option><option value="point">Avec coordonnées</option></select></div>
 <div class="catalogActions"><button data-do="ckan">Catalogue CKAN</button><button data-do="export">Exporter la sélection</button></div>
 <small class="quantity" aria-live="polite"></small><div class="catalogRows"></div><div class="catalogActions"><button data-do="prev">Précédent</button><span></span><button data-do="next">Suivant</button></div>`
 const q=s=>root.querySelector(s),[origin,mode]=root.querySelectorAll('select')
 function filter(){
  const terms=neutral(q('input').value).split(/\s+/).filter(Boolean)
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
 let summary='',previous=''
 function health(){
  const s=apis[1].health(),d=apis[2].health()
  const header=`<strong>${apis[0].catalog().length} relevés · ${number(apis[1].count())} sources</strong><small>Paquets live ${s.read}/${s.total} · CKAN ${d.read}/${d.total}</small><small>${esc(summary)}</small>${s.error?'<button data-do="recover">Reprendre les sources</button>':''}${d.error?'<button data-do="recoverCKAN">Reprendre CKAN</button>':''}`
  if(header!==previous){previous=header;q('.catalogHealth').innerHTML=header}
 }
 function sync(){
  if(!root.isConnected)return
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
  if(a==='prev'||a==='next'){page+=a==='next'?1:-1;render();q('input').scrollIntoView({block:'nearest'});return}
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
  filter()
 }
 sync()
 fetch('/api/atlas/inventory',{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).then(x=>{
  if(x.version===1)summary=(x.consistent?'Index cohérents':'Index partiels')+' · Fichiers sondés '+(x.sample?.ok??0)+'/'+(x.sample?.tested??0)+' · Audit des flux '+date(x.feeds?.at)
 }).catch(()=>{summary='Inventaire serveur indisponible · lecture locale'}).finally(health)
}
})()
