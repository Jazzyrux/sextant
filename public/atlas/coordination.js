(()=>{
const key='atlas.coordination.1'
let db={missions:[],studies:[],tasks:[],events:[]},current=0,view=0,experiment=null,remote=[],status='Catalogue local'
try{db=JSON.parse(localStorage.getItem(key))||db}catch{}
const names=['Missions','Études','Starnet','Sources','Cockpit']
const icons=['M4 21V4L12 2L20 5V15L12 12L4 14','M9 3H15M10 3V10L4 20H20L14 10V3M8 14H16','M12 2L22 19H2ZM12 2V13L2 19M12 13L22 19','M2 7L12 2L22 7L12 12ZM2 12L12 17L22 12M2 17L12 22L22 17','M3 20V10H7V20ZM10 20V3H14V20ZM17 20V7H21V20Z']
const nav=document.createElement('nav')
nav.id='atlasNav';nav.setAttribute('aria-label','Espaces ATLAS')
nav.innerHTML=names.map((n,i)=>`<button><svg viewBox="0 0 24 24"><path d="${icons[i]}"/></svg>${n}</button>`).join('')
document.body.append(nav)
Array.from(nav.children).forEach((b,i)=>b.onclick=()=>show(i))
const field=(name,label,type='text',extra='')=>`<label>${label}<input required name="${name}" type="${type}" maxlength="240" ${extra}></label>`
const btn=(id,label)=>`<button type="button" data-action="${id}">${label}</button>`
const form=(id,content,label)=>`<form data-form="${id}">${content}<button class="submit">${label}</button></form>`
const tile=html=>`<div class="tile">${html}</div>`
const when=ts=>new Date(ts).toLocaleString('fr-FR')
const total=m=>Math.round(m.items.reduce((s,p)=>s+Number(p.cost),0)*100)/100
const ready=m=>m.items.length>0&&m.items.every(p=>p.ok)&&total(m)<=Number(m.budget)&&db.tasks.filter(t=>t.mid===m.id).every(t=>t.proof)
const location=()=>{const p=selected||{name:place,lat,lon};return {name:p.name,lat:p.lat,lon:p.lon}}
function save(event){
 db.events.unshift({date:Date.now(),event});db.events.length=Math.min(db.events.length,200)
 try{localStorage.setItem(key,JSON.stringify(db))}catch{toast('Stockage saturé · exporte le dossier')}
 show(view)
}
function missions(m){
 const newForm=form('mission',field('title','Résultat attendu','text','placeholder="Ex. Sortie de 12 passagers"')+field('owner','Responsable')+field('due','Échéance','date')+field('budget','Plafond en AUD','number','min="0" step="0.01"')+`<small>Lieu · ${esc(location().name)}</small>`,'Créer la mission')
 if(!m)return '<h2>Nouvelle mission</h2>'+newForm
 const count=m.items.filter(p=>p.ok).length
 return `<select aria-label="Mission active" id="missionPick">${db.missions.map((x,i)=>`<option value="${i}" ${i===current?'selected':''}>${esc(x.title)}</option>`).join('')}</select>
 <h2>${esc(m.title)}</h2><small>${esc(m.owner)} · ${esc(m.due)}</small><p>${btn('locate',esc(m.loc.name))} ${btn('task','Mandats Starnet')}</p>
 ${tile(`<div class="amount">${fmt(total(m))} / ${fmt(m.budget)} AUD</div><div class="progress"><i style="width:${100*count/(m.items.length||1)}%"></i></div>${count} / ${m.items.length} engagements confirmés · ${m.proof?'Clôturée':ready(m)?'Prête à clôturer':'En préparation'}`)}
 ${m.items.map((p,j)=>tile(`<strong>${esc(p.name)}</strong> · ${esc(p.provider)}<p>${esc(p.cost)} AUD</p>${m.proof?'Confirmé':btn('confirm-'+j,p.ok?'Retirer la confirmation':'Confirmer')+' '+btn('remove-'+j,'Retirer')}`)).join('')}
 ${m.proof?tile('Preuve déclarée · '+esc(m.proof)):`<details open><summary>Ajouter une ressource</summary>${form('resource',field('name','Ressource','text','placeholder="Navire, équipage, transport…"')+field('provider','Fournisseur')+field('cost','Coût en AUD','number','min="0" step="0.01"'),'Ajouter')}</details>
 ${ready(m)?form('finish',field('proof','Référence de la preuve de réalisation'),'Clôturer'):'<p>Pour clôturer, confirme les ressources, respecte le plafond et documente les mandats.</p>'}`}
 <details><summary>Nouvelle mission</summary>${newForm}</details>`
}
function studies(){
 return '<h2>Protocole et revue</h2>'+form('study',field('question','Question de recherche')+field('author','Auteur')+field('method','Méthode et critère de décision')+field('limits','Limites et biais attendus'),'Enregistrer le protocole')+
 db.studies.map((s,i)=>tile(`<strong>${esc(s.question)}</strong><p>${esc(s.author)} · ${when(s.at)}</p><p>${esc(s.method)}</p><small>Limites · ${esc(s.limits)}</small>
 ${s.run?`<p>${esc(s.run.origin.name)} · ${esc(s.run.c.kind)} · ${s.run.total} points</p>A · ${s.run.c.radius} km / ${s.run.a} points<br>B · ${s.run.c.other} km / ${s.run.b} points<p>${when(s.run.date)}</p>${btn('studyMap-'+i,'Localiser')}`:btn('lab','Calculer sur le globe')}
 ${s.review?`<p>${esc(s.decision)} · ${esc(s.reviewer)}</p>${esc(s.review)}`:s.run?form('review-'+i,field('reviewer','Relecteur distinct')+'<select name="decision" aria-label="Décision"><option>À réviser</option><option>Validée</option><option>Rejetée</option></select>'+field('review','Justification'),'Consigner la revue'):experiment&&experiment.date>=s.at?btn('attach-'+i,'Joindre le dernier calcul'):''}`)).join('')
}
function tasks(m){
 return '<h2>Mandats Starnet</h2><p>Registre local. Les affectations et les preuves sont déclaratives.</p>'+
 (!m||m.proof?btn('missions','Choisir une mission ouverte'):'<strong>'+esc(m.title)+'</strong>'+form('task',field('role','Agent ou équipe')+field('human','Responsable humain')+field('goal','Livrable attendu')+field('stop','Condition d’arrêt')+field('date','Échéance','date'),'Créer le mandat'))+
 db.tasks.map((t,i)=>tile(`<small>${esc(t.mission)} · ${esc(t.date)}</small><h3>${esc(t.role)} · ${esc(t.human)}</h3><p>${esc(t.goal)}</p>Arrêt · ${esc(t.stop)}
 ${t.proof?'<p>Preuve · '+esc(t.proof)+'</p>':t.state==='En cours'?form('proof-'+i,field('proof','Référence du livrable'),'Terminer')+btn('pause-'+i,'Suspendre'):btn('start-'+i,t.state==='Suspendu'?'Reprendre':'Démarrer')}`)).join('')
}
function cockpit(){
 const open=db.missions.filter(m=>!m.proof)
 return '<h2>Pilotage</h2>'+tile(`<div class="amount">${open.length} missions ouvertes</div>${fmt(open.reduce((s,m)=>s+total(m),0))} AUD de ressources prévues<p>${db.tasks.filter(t=>!t.proof).length} mandats en attente · ${db.studies.filter(s=>s.run&&!s.review).length} études à relire</p>`)+open.map(m=>tile(esc(m.title)+' · '+(ready(m)?'Prête':m.items.length?'Engagements à vérifier':'Ressources manquantes'))).join('')+btn('export','Exporter le dossier JSON')+'<h3>Activité locale</h3>'+db.events.slice(0,30).map(e=>`<p><small>${when(e.date)}</small><br>${esc(e.event)}</p>`).join('')
}
function show(i){
 view=i
 const m=db.missions[current]
 const html=[()=>missions(m),studies,()=>tasks(m),()=>'<h2>Catalogue des sources</h2><small>'+esc(status)+'</small><input id="sourceQuery" placeholder="Filtrer par nom ou identifiant" aria-label="Filtrer les sources"><div id="sourceRows"></div>',cockpit][i]()
 const el=panel('coord',names[i],html)
 el.querySelector('header strong').textContent=names[i]
 const body=el.querySelector('.body');body.hidden=false;body.scrollTop=0
 if($('missionPick'))$('missionPick').onchange=e=>{current=+e.target.value;show(0)}
 if(i===3){
 const filter=()=>{const q=$('sourceQuery').value.toLowerCase()
 $('sourceRows').innerHTML=D.categories.filter(c=>c[1].toLowerCase().includes(q)).map(c=>tile(esc(c[1])+' · '+points.filter(p=>p.kind===c[0]).length+' points<p>'+btn('layer-'+c[0],active.has(c[0])?'Masquer':'Afficher')+' '+(c[0]==='private'?'Imports et démo':'Démo')+'</p>')).join('')+remote.filter(x=>JSON.stringify(x).toLowerCase().includes(q)).slice(0,50).map(x=>tile(esc(x.id)+'<p>'+esc(x.label||x.nom||'')+'</p><small>'+esc(x.readAt||'Horodatage indisponible')+' · '+esc(x.points??'—')+' points</small>')).join('')}
 $('sourceQuery').oninput=filter;filter()
 }
 body.onsubmit=e=>{
 e.preventDefault()
 const [action,j]=e.target.dataset.form.split('-'),v=Object.fromEntries([...new FormData(e.target)].map(([k,x])=>[k,x.trim()]))
 if(Object.values(v).some(x=>!x))return toast('Champ vide')
 if(action==='mission'){db.missions.unshift({...v,id:crypto.randomUUID(),items:[],loc:location()});current=0}
 if(action==='resource'){if(m.proof||!Number.isFinite(+v.cost)||+v.cost<0)return;if(total(m)+Number(v.cost)>Number(m.budget)+1e-8)return toast('Plafond dépassé');m.items.push({...v,ok:false})}
 if(action==='finish'&&ready(m))m.proof=v.proof
 if(action==='study')db.studies.unshift({...v,at:Date.now()})
 if(action==='review'){const s=db.studies[j];if(s.author.toLowerCase()===v.reviewer.toLowerCase())return toast('Choisis un autre relecteur');Object.assign(s,v)}
 if(action==='task')db.tasks.unshift({...v,mid:m.id,mission:m.title,state:'À faire'})
 if(action==='proof')db.tasks[j].proof=v.proof
 save(names[i]+' · '+(v.title||v.name||v.question||v.goal||v.decision||'Preuve enregistrée'))
 }
 body.onclick=e=>{
 const id=e.target.closest('[data-action]')?.dataset.action;if(!id)return
 const [a,j]=id.split('-')
 if(a==='missions')return show(0)
 if(a==='task')return show(2)
 if(a==='locate')return focus(m.loc,4)
 if(a==='studyMap')return focus(db.studies[j].run.origin,3)
 if(a==='lab')return window.atlasLab()
 if(a==='layer'){active.has(j)?active.delete(j):active.add(j);updateLayers();updateMetrics();dirty=true;return show(3)}
 if(a==='confirm')m.items[j].ok=!m.items[j].ok
 if(a==='remove')m.items.splice(+j,1)
 if(a==='attach')db.studies[j].run=experiment
 if(a==='start'||a==='pause')db.tasks[j].state=a==='start'?'En cours':'Suspendu'
 if(a==='export'){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));link.download='ATLAS-coordination.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);return}
 save(({attach:'Résultat joint',start:'Mandat démarré',pause:'Mandat suspendu',remove:'Ressource retirée',confirm:'Confirmation modifiée'})[a])
 }
}
window.newStudy=({rows,...r})=>{experiment=r;show(1);toast('Joins ce calcul à un protocole enregistré avant son exécution')}
if(document.documentElement.hasAttribute('data-sextant'))fetch('/data/layers/index.json').then(r=>r.json()).then(d=>{remote=d.layers||[];status=remote.length+' relevés Sextant · métadonnées';if(view===3&&$('sourceRows'))show(3)}).catch(()=>{status='Relevés Sextant indisponibles'})
const start=names.findIndex(n=>encodeURIComponent(n)===locationHash())
function locationHash(){return window.location.hash.slice(1)}
if(start>=0)show(start)
})()
