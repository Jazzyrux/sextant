(()=>{
const launch=document.createElement('button')
launch.id='studioLaunch'
launch.textContent='Labo'
launch.title='Laboratoire de couverture'
$('searchAI').after(launch)
const map=document.createElement('canvas'),g=map.getContext('2d')
map.id='studioMap'
document.body.append(map)
const key='atlas.studio.v1'
let history=[],tab=0,current,shown=false,watch=false,signature='',timer
try{history=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
const config={kind:'business',radius:1500,other:3000,threshold:5,scope:'center'}
const dist=(a,b)=>12742*Math.asin(Math.sqrt(Math.min(1,Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2)))
let protocolId=null,fixedOrigin=null
function resetCalculation(){
 if(watch){clearInterval(timer);watch=false;toast('Veille arrêtée après changement de contexte')}
 display(false);current=null
}
function chooseLayer(id){
 const found=liveOptions().find(layer=>layer.id===id)
 config.kind=found?'obs:'+found.id:''
}
window.atlasLab=(id,studyId)=>{
 // Opening a layer from Sources keeps the currently visible study and origin.
 if(studyId!==undefined)protocolId=studyId||null
 if(typeof id==='string')chooseLayer(id)
 if(current?.protocolId!==protocolId||current?.c.kind!==config.kind)resetCalculation()
 open(0)
}
window.atlasAnalyzeAt=loc=>{
 const coord=(v,max)=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Math.abs(Number(v))<=max
 if(!loc||!coord(loc.lat,90)||!coord(loc.lon,180)){
  toast('Coordonnées du lieu invalides')
  return false
 }
 resetCalculation()
 const {name,lat:latitude,lon:longitude,id,source,readAt,layerId}=loc
 fixedOrigin={name:String(name||'Lieu de la carte'),lat:+latitude,lon:+longitude,id,source,readAt,layerId}
 config.scope='fixed'
 chooseLayer(layerId)
 open(0)
 return true
}
function missionFrom(r){
 if(!r||typeof window.atlasMissionAt!=='function'){toast('Module Missions indisponible');return}
 const {origin,c,a,b,total,weight,algorithm,fingerprint,date,protocolId}=r
 window.atlasMissionAt(origin,{origin,c,a,b,total,weight,algorithm,fingerprint,date,protocolId})
}
const algorithm='atlas-haversine-r6371-v2'
// Non-cryptographic checksum of the effective ordered input, not a signature.
function checksum(){
 let h=2166136261,g=5381
 return {
  add(value){
   const str=JSON.stringify(value)
   for(let i=0;i<str.length;i++){
    const b=str.charCodeAt(i)
    h=Math.imul(h^b,16777619)
    g=Math.imul(g,33)^b
   }
  },
  hex:()=>[h,g].map(v=>(v>>>0).toString(16).padStart(8,'0')).join('')
 }
}
let replay=null
const real=k=>k.startsWith('obs:')
const liveOptions=()=> (window.ATLAS_LIVE?.catalog()||[]).filter(d=>window.ATLAS_LIVE.samples?.(d.id)?.length)
const originLabel=c=>real(c.kind)?esc(c.type||'Relevé'):c.kind==='private'?'Import local':'Démo'
function analyze(){
 const start=performance.now(),c={...(replay?.c||config)}
 delete c.label;delete c.type;delete c.readAt
 if(!c.kind){toast('Choisis une couche à analyser');return null}
 const origin=replay?.origin||fixedOrigin||(c.scope==='selection'&&selected?{name:selected.name,lat:selected.lat,lon:selected.lon}:{name:lat.toFixed(2)+'°, '+lon.toFixed(2)+'°',lat,lon})
 let source
 if(real(c.kind)){
  const id=c.kind.slice(4),api=window.ATLAS_LIVE,records=api.samples(id)
  if(!records?.length){toast('Recharge ce relevé dans Sources');return null}
  const meta=api.inspect(id)
  c.label=api.catalog().find(d=>d.id===id)?.label||id
  c.type=meta.derived?'Positions dérivées':/dvf|ban-|cadastre/.test(id)?'Centres de mailles':'Positions du relevé'
  c.readAt=meta.at
  source=records
 }else if(c.kind==='private'){
  c.country=replay?c.country:fixedOrigin?'':selected?.country||''
  source=(window.atlasSalesRows?.(c.country)||points.filter(p=>p.kind==='private'&&p.imported)).filter(p=>!c.country||p.country===c.country)
  if(!source.length){toast('Aucun import dans ce périmètre');return null}
  c.label='Ventes importées · '+(c.country||'tous pays')
 }else source=points.filter(p=>p.kind===c.kind)
 const digest=checksum()
 digest.add([algorithm,c.kind,c.country,c.readAt,source.length])
 const sales=c.kind==='private'
 let weight=sales||real(c.kind)?{a:0,b:0,total:0,unit:sales?'€':'objets agrégés'}:null
 const rows=[],limit=Math.max(c.radius,c.other)
 let total=0,a=0,b=0
 for(const p of source){
  if(p.lat==null||p.lon==null||p.lat===''||p.lon===''||!(Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180))continue
  total++
  const n=sales?p.sales:p.count
  const id=real(c.kind)?c.kind+':'+(p.id??(p.lat+','+p.lon+':'+(p.name||p.label||''))):p.id
  digest.add([id,+p.lat,+p.lon,n])
  if(weight){
   if(!Number.isFinite(n)||(!sales&&(!Number.isSafeInteger(n)||n<0)))weight=null
   else weight.total+=n
  }
  const km=dist(origin,p)
  if(km>limit)continue
  if(km<=c.radius){a++;if(weight)weight.a+=n}
  if(km<=c.other){b++;if(weight)weight.b+=n}
  rows.push({id,amount:Number.isFinite(n)?n:undefined,name:p.name||p.label||c.label+' '+total,lat:+p.lat,lon:+p.lon,km,country:p.country||'Non renseigné'})
 }
 rows.sort((x,y)=>x.km-y.km)
 return {origin,c,rows,a,b,total,weight,algorithm,protocolId:replay?.protocolId||protocolId,
  coverage:source.length?100*total/source.length:0,excluded:source.length-total,
  fingerprint:digest.hex(),elapsed:+(performance.now()-start).toFixed(2),date:Date.now()}
}
function paint(){
 if(!shown)return
 const stamp=[lat,lon,zoom,lens,W,H,R].join()
 if(signature!==stamp){
 signature=stamp
 const d=Math.min(2,devicePixelRatio)
 map.width=W*d;map.height=H*d;map.style.width=W+'px';map.style.height=H+'px';g.setTransform(d,0,0,d,0,0)
 const {origin:o,c,rows}=current
 for(const [km,color] of [[c.radius,'#87f5ff'],[c.other,'#d5ff83']]){
 const r=km/6371,l=o.lat*rad
 g.beginPath();let prev
 for(let i=0;i<=240;i++){
 const t=i*Math.PI/120,y=Math.asin(Math.sin(l)*Math.cos(r)+Math.cos(l)*Math.sin(r)*Math.cos(t)),x=o.lon+Math.atan2(Math.sin(t)*Math.sin(r)*Math.cos(l),Math.cos(r)-Math.sin(l)*Math.sin(y))/rad
 const [u,v,z]=project(y/rad,x)
 if(z<=0){prev=null;continue}
 if(prev==null||Math.abs(u-prev)>W/2)g.moveTo(u,v);else g.lineTo(u,v)
 prev=u
 }
 g.lineWidth=2;g.strokeStyle=color;g.stroke()
 }
 for(const p of rows){const [x,y,z]=project(p.lat,p.lon);if(z>0){g.beginPath();g.arc(x,y,4,0,7);g.fillStyle=p.km<=c.other?'#d5ff83':'#87f5ff';g.fill()}}
 }
 requestAnimationFrame(paint)
}
function display(on){signature='';map.hidden=!on;if(on&&!shown){shown=true;paint()}else shown=on}
function save(){try{localStorage.setItem(key,JSON.stringify(history))}catch{toast('Stockage local indisponible')}}
function run(background=false){
 const next=analyze();if(!next)return false;current=next
 const {rows,...summary}=current
 history=[summary,...history].slice(0,30);save();if(!background){display(true);open(tab)}else{signature='';if(panels.has('studio')&&tab===1)open(1)}
}
const title=r=>esc(r.c.label||cat[r.c.kind]?.[1]||r.c.kind)+' · '+esc(r.origin.name)
function evidence(r){
 if(!r.fingerprint)return ''
 const w=r.weight
 const volumes=w?`<p>${esc(w.unit)} · A <b>${fmt(w.a)}</b> · B <b>${fmt(w.b)}</b> · Total ${fmt(w.total)}</p>`:''
 return volumes+`<small>Coordonnées exploitables · ${r.coverage.toFixed(1)} % · ${r.excluded} lignes exclues<br>${esc(r.algorithm)} · ${esc(r.fingerprint)}</small>`
}
const stats=r=>`<div class="two"><div><small style="color:#87f5ff">A · ${r.c.radius} km</small><div class="big">${r.a}</div></div><div><small style="color:#d5ff83">B · ${r.c.other} km</small><div class="big">${r.b}</div></div></div><p>Écart de couverture <b>${r.b-r.a>0?'+':''}${r.b-r.a} positions</b></p>${evidence(r)}`
function open(i){
 tab=i
 const r=current
 const available=i===0?liveOptions():[]
 const missing=i===0&&(!config.kind||(real(config.kind)&&!available.some(d=>'obs:'+d.id===config.kind)))
 let html='<nav>'+['Laboratoires','Veille','Journal'].map((s,j)=>`<button data-tab="${j}" class="${j===i?'active':''}">${s}</button>`).join('')+'</nav>'
 if(i===0)html+=`<h2>Comparer deux périmètres</h2><small>Distances à vol d’oiseau. ${fixedOrigin?'Les ventes incluent tous les imports autour de ce lieu.':'Les ventes portent sur les imports du pays sélectionné.'} Les mailles sont comptées par leur centre, les volumes séparément.</small>
 ${protocolId?`<p>Protocole · ${esc(protocolId)} <button id="leaveStudy">Quitter</button></p>`:""}${fixedOrigin?`<p>Origine fixe · <strong>${esc(fixedOrigin.name)}</strong><br><small>${fixedOrigin.lat.toFixed(5)}°, ${fixedOrigin.lon.toFixed(5)}° · ${esc(fixedOrigin.source||fixedOrigin.layerId||'Carte')}</small> <button id="releaseOrigin">Détacher</button></p>`:''}
 ${missing?'<p role="status">Couche absente, incomplète ou non ponctuelle. Choisis une source disponible pour ce calcul.</p>':''}
 <form><label>Origine<select name="scope" ${fixedOrigin?'disabled':''}>${fixedOrigin?'<option value="fixed">Lieu de la carte</option>':''}<option value="center">Centre du globe</option><option value="selection" ${selected?'':'disabled'}>${esc(selected?.name||'Sélectionner un point sur la carte')}</option></select></label>
 <label>Source<select name="kind" required><option value="" disabled>Choisir une source</option>${available.map(d=>`<option value="obs:${esc(d.id)}">${esc(d.label||d.id)} · relevé</option>`).join("")}${D.categories.map(([k,n])=>`<option value="${k}">${k==='private'?'Mes imports locaux':n+' · démo'}</option>`).join('')}</select></label>
 <div class="two">${['radius','other'].map((k,j)=>`<label>Rayon ${j?'B':'A'} en km<input name="${k}" type="number" required min="1" max="20000" value="${config[k]}"></label>`).join('')}</div>
 <button class="run">Calculer sur le globe</button></form>`
 if(i===1)html+=`<h2>Veille locale</h2><p>Surveillance locale de la zone B. Le contrôle reprend les paramètres du laboratoire et suit le centre, la sélection ou le lieu fixé.</p><label>Seuil de points dans B<input type="number" id="limitB" min="1" value="${config.threshold}"></label><button class="run" id="watchB">${watch?'Arrêter la surveillance':'Surveiller toutes les 30 s'}</button><p><small>Actif dans cet onglet uniquement. Les données de démonstration restent statiques.</small></p>`
 if(i===0&&r)html+='<div class="row"><button id="studySave">Joindre à une étude</button><button id="missionResult">Créer une mission avec ce résultat</button></div>'
 if(i!==2&&r)html+=`<section class="tile"><strong>${title(r)}</strong><p><small>${originLabel(r.c)} · ${r.total} positions analysées${r.c.readAt?" · "+new Date(r.c.readAt).toLocaleDateString("fr-FR"):""}</small></p>${stats(r)}
 ${i===1?`<p>Collecte locale · ${r.total} points<br>Filtrage spatial · ${r.rows.length} retenus<br>Contrôle · ${r.b>=r.c.threshold?'Seuil atteint':'Sous le seuil'} (${r.c.threshold})</p>`:''}
 <div class="row"><button id="toggleB">${shown?'Masquer':'Afficher'} les zones</button><button id="exportB">Exporter GeoJSON</button></div></section>
 ${r.rows.length?'<h3>Points les plus proches</h3>':'<p>Aucun point. Élargis les rayons ou change de source.</p>'}
 ${r.rows.slice(0,8).map((p,j)=>`<button class="rank" data-point="${j}" style="--pct:${100*p.km/Math.max(r.c.radius,r.c.other)}%"><span>${esc(p.name)}</span><b>${fmt(p.km)} km</b></button>`).join('')}`
 if(i===2)html+=`<h2>Journal des études</h2><p>${history.length} / 30 calculs locaux · Veille ${watch?'active':'arrêtée'}</p>${history.length?'<button id="clearB">Effacer le journal</button>':'Lance un calcul dans Laboratoires pour enregistrer une étude.'}${history.map((h,j)=>`<div class="report"><small>${new Date(h.date).toLocaleString('fr-FR')} · ${h.elapsed} ms · ${originLabel(h.c)}</small><p>${title(h)}</p>${stats(h)}<button data-replay="${j}">Revoir la zone</button>${h.fingerprint?`<button data-verify="${j}">Vérifier le calcul</button>`:""}</div>`).join('')}`
 const el=panel('studio','ATLAS Studio',html),body=el.querySelector('.body')
 body.hidden=false
 const form=body.querySelector('form')
 if(form){
 form.elements.kind.value=[...form.elements.kind.options].some(o=>o.value===config.kind)?config.kind:''
 form.elements.scope.value=fixedOrigin?'fixed':selected?config.scope:'center'
 form.onsubmit=e=>{e.preventDefault();for(const [k,v] of new FormData(form))config[k]=['radius','other'].includes(k)?+v:v;if(run()===false)return;body.querySelector('.tile')?.scrollIntoView({block:'nearest'})}
 }
 body.onclick=e=>{
 const b=e.target.closest('button');if(!b)return
 const t=b.dataset
 if(t.tab!=null)open(+t.tab)
 if(t.point!=null){const p=points.find(p=>p.id===r.rows[t.point].id);if(p){focus(p,4);pin(p)}else if(real(r.c.kind))focus(r.rows[t.point],4)}
 if(b.id==='leaveStudy'){protocolId=null;resetCalculation();open(0);return}
 if(b.id==='releaseOrigin'){fixedOrigin=null;config.scope='center';resetCalculation();open(0);return}
 if(b.id==='missionResult'){missionFrom(r);return}
 if(t.verify!=null){
  const h=history[t.verify]
  let checked
  replay=h
  try{checked=analyze()}finally{replay=null}
  if(!checked)return
  const ok=checked.fingerprint===h.fingerprint&&checked.algorithm===h.algorithm&&checked.a===h.a&&checked.b===h.b&&JSON.stringify(h.weight)===JSON.stringify(checked.weight)
  toast(ok?'Rejeu identique · données et résultats concordants':'Rejeu différent · données ou méthode modifiées')
  return
 }
 if(t.replay!=null){const h=history[t.replay];resetCalculation();protocolId=null;fixedOrigin=h.origin;Object.assign(config,h.c,{scope:'fixed'});focus(h.origin,Math.min(10,Math.max(1,4000/Math.max(config.radius,config.other))));display(false);current=null;open(0)}
 if(b.id==='studySave')window.newStudy(r)
 if(b.id==='toggleB'){display(!shown);open(i)}
 if(b.id==='clearB'){history=[];save();open(i)}
 if(b.id==='watchB'){
 if(!watch&&!config.kind){toast('Choisis une couche et lance un calcul avant la veille');return}
 clearInterval(timer);watch=!watch
 if(watch){
 config.threshold=Math.max(1,Math.floor(+$('limitB').value)||1)
 const check=(background=true)=>{const prev=current;if(run(background)===false)return;if(current.b>=config.threshold&&(!prev||prev.b<config.threshold||prev.b!==current.b))toast('Veille · '+current.b+' points dans B')}
 check(false);timer=setInterval(check,30000)
 }else open(i)
 }
 if(b.id==='exportB'){
 const features=r.rows.map(({lat,lon,...p})=>({type:'Feature',geometry:{type:'Point',coordinates:[lon,lat]},properties:{...p,A:p.km<=r.c.radius,B:p.km<=r.c.other}}))
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({type:'FeatureCollection',origin:r.origin,parameters:r.c,algorithm:r.algorithm,fingerprint:r.fingerprint,protocolId:r.protocolId,excluded:r.excluded,coverage:r.coverage,weight:r.weight,features})],{type:'application/geo+json'}));a.download='atlas-etude.geojson';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
 }
 }
}
launch.onclick=()=>open(tab)
})()
