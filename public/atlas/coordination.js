(()=>{
const key='atlas.coordination.1'
let db={missions:[],studies:[],tasks:[],events:[]},current=0,view=0,experiment=null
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
const knownPrice=n=>(typeof n==='number'||(typeof n==='string'&&/^\d+(?:\.\d{1,2})?$/.test(n)))&&Number.isFinite(+n)&&+n>=0&&Number.isSafeInteger(Math.round(+n*100))&&Math.abs(+n*100-Math.round(+n*100))<1e-4
const total=m=>Math.round(m.items.reduce((s,p)=>s+Number(p.cost),0)*100)/100
const uid=()=>crypto.randomUUID()
const aud=n=>!knownPrice(n)?'Montant inconnu':Number(n).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' AUD'
// Pin the place when the form opens. The map may move before submission.
function missionContext(point,study=null){
 const valid=(v,limit)=>v!==null&&v!==''&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=limit
 if(!point||!valid(point.lat,90)||!valid(point.lon,180))return null
 const loc={name:String(point.name||'Position choisie'),lat:+point.lat,lon:+point.lon}
 for(const k of ['id','source','readAt','layerId']){
  const v=point[k]
  if(typeof v==='string'||typeof v==='number')loc[k]=v
  else if(k==='source'&&v?.name)loc.source=String(v.name)
 }
 const summary={}
 if(study)for(const k of ['origin','c','a','b','total','weight','algorithm','fingerprint','date','protocolId'])summary[k]=study[k]
 return Object.freeze({loc:Object.freeze(loc),analysis:study?JSON.parse(JSON.stringify(summary)):null})
}
function placeCard(loc,analysis){
 if(!loc)return '<p>Lieu indisponible</p>'
 const coords=Number(loc.lat).toFixed(5)+'°, '+Number(loc.lon).toFixed(5)+'°'
 const stamp=new Date(loc.readAt)
 const details=[loc.layerId,loc.id,loc.source,loc.readAt!=null&&Number.isFinite(+stamp)?when(stamp):''].filter(v=>v!==''&&v!=null)
 return tile('<strong>'+esc(loc.name)+'</strong><br><small>'+esc(coords)+'</small>'+
 row('Provenance',details.join(' · ')||'Position cartographique sans référence externe')+
 (analysis?row('Analyse · '+(analysis.c?.label||analysis.c?.kind||'Couverture'),'A · '+analysis.a+' / B · '+analysis.b+' sur '+analysis.total+' positions')+
 row('Méthode et empreinte',[analysis.algorithm,analysis.fingerprint,analysis.protocolId,analysis.date&&when(analysis.date)].filter(Boolean).join(' · ')):''))
}
const row=(title,value)=>`<p><small>${esc(title)}</small><br>${esc(value)}</p>`
const section=(title,html)=>`<details><summary>${title}</summary>${html}</details>`
const proof=()=>field('proof','Preuve · URL HTTPS ou sha256:…')
const validProof=p=>/^sha256:[a-f0-9]{64}$/i.test(p)||validUrl(p)
function validUrl(s){try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}}
const accounts=['ATLAS','STN-VENTURES']
const accountSelect='<label>Compte économique<select name="account">'+accounts.map(a=>'<option>'+a+'</option>').join('')+'</select></label>'
const findTasks=m=>db.tasks.filter(t=>t.mid===m.id)
const capacity=m=>m.items.reduce((a,p)=>a+(p.kind==='vessel'?Number(p.capacity):0),0)
const isDraft=m=>!m.remote&&!m.proof
const reasons=m=>{
 const r=[]
 if(!m.start||!m.end||!m.pax||!m.account)r.push('Ancienne fiche à recréer avec créneau et capacité')
 if(capacity(m)<m.pax)r.push('Capacité insuffisante')
 if(!m.items.some(p=>p.kind==='crew'))r.push('Équipage manquant')
 if(!knownPrice(m.budget)||m.items.some(p=>!knownPrice(p.cost)))r.push('Montant incomplet')
 if(total(m)>m.budget)r.push('Plafond dépassé')
 if(m.items.some(p=>!p.providerId||!p.assetId||!validUrl(p.source)))r.push('Justificatif ou identifiant manquant')
 return r
}
const ready=m=>m.remote&&!m.proof&&!reasons(m).length&&m.items.every(p=>p.ok&&validProof(p.proof))&&findTasks(m).every(t=>validProof(t.proof))
let waiting=false
function save(event){
 db.events.unshift({date:Date.now(),event});db.events.length=Math.min(db.events.length,200)
 try{localStorage.setItem(key,JSON.stringify(db))}catch{toast('Stockage saturé · exporte le dossier')}
 show(view)
}
const session=()=>btn('signin','Identité serveur')
const retrieve=name=>section('Ouvrir par identifiant',form(name,field('id','Identifiant du dossier'),'Charger'))
const newMission=context=>context?form('mission',placeCard(context.loc,context.analysis)+field('title','Résultat attendu','text','placeholder="Ex. Sortie au départ de Melbourne"')+field('owner','Identifiant du mandant')+accountSelect+
 field('pax','Passagers','number','min="1" step="1"')+field('start','Début · heure locale','datetime-local')+field('end','Fin · heure locale','datetime-local')+field('due','Échéance','date')+
 field('budget','Plafond en AUD','number','min="0" step="0.01"'),'Créer un brouillon'):'<p>Choisis une position valide sur la carte.</p>'
function resourceForm(){
 return form('resource','<label>Type<select name="kind"><option value="vessel">Navire</option><option value="crew">Équipage</option><option value="other">Autre</option></select></label>'+
 field('name','Ressource')+field('assetId','Identifiant unique de la ressource')+field('provider','Fournisseur')+field('providerId','Identifiant du fournisseur sur le serveur')+
 field('capacity','Places passagers · 0 hors navire','number','min="0" value="0" step="1"')+field('cost','Prix proposé en AUD','number','min="0" step="0.01"')+
 field('source','Offre ou justificatif HTTPS','url'),'Ajouter une offre')
}
function missions(m,context,explicit){
 if(explicit)return '<h2>Nouvelle mission</h2>'+newMission(context)+btn('missions','Annuler')
 const bar=session()+retrieve('fetchMission')
 if(!m)return '<h2>Mission nautique</h2>'+bar+newMission(context)
 const issues=reasons(m),count=m.items.filter(p=>p.ok&&p.proof).length
 const header=`<select aria-label="Mission active" id="missionPick">${db.missions.map((x,i)=>`<option value="${i}" ${i===current?'selected':''}>${esc(x.title)}</option>`).join('')}</select>`
 const offers=m.items.map((p,j)=>tile(`<strong>${esc(p.name)} · ${aud(p.cost)}</strong>
 <p>${esc(p.provider)} · ${esc(p.providerId)} · ${esc(p.assetId)}</p>
 ${p.kind==='vessel'?esc(p.capacity)+' places · ':''}${validUrl(p.source)?`<a href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">Offre source</a>`:''}
 <p>${m.remote&&p.ok?row('Accord du fournisseur',p.proof):isDraft(m)?btn('remove-'+j,'Retirer'):m.remote&&!m.proof?section('Accepter comme fournisseur',form('confirm-'+j,proof(),'Signer cet engagement')):'Archive locale'}</p>`)).join('')
 return header+`<h2>${esc(m.title)}</h2><small>${esc(m.account||'Non affecté')} · ${esc(m.owner)} · ${esc(m.due)}</small>
 ${m.start?row('Créneau local',when(m.start)+' — '+when(m.end)):''}
 ${placeCard(m.loc,m.analysis)}
 ${btn('locate','Localiser')} ${btn('task','Mandats Starnet')}
 ${isDraft(m)?btn('market','Rechercher une offre'):m.remote?btn('collab','Discussion et décision'):''}
 ${findTasks(m).length?btn('plan','Planifier les agents'):''}
 ${tile(`<div class="amount">${amountOf(m.items)}</div><small>Plafond ${aud(m.budget)} · ${capacity(m)} places pour ${esc(m.pax??'—')} passagers</small>
 <div class="progress"><i style="width:${100*count/(m.items.length||1)}%"></i></div>
 ${m.remote?count+' / '+m.items.length+' accords enregistrés · '+(m.proof?'Clôturée':'Serveur · dernière synchronisation '+when(m.synced)):m.proof?'Archive déclarative locale':'Brouillon local · aucun engagement'}
 ${issues.length&&!m.proof?row('À compléter',issues.join(' · ')):''}
 ${row('Identifiant',m.id)}${m.remote?btn('refresh','Actualiser'):''}`)}
 ${offers}
 ${m.proof?row('Preuve de réalisation',m.proof):isDraft(m)?section('Ajouter une ressource',resourceForm())+(!issues.length?'<p>Enregistrer fige les offres et mandats. Les fournisseurs doivent ensuite accepter avec leur propre identité.</p>'+btn('publish','Enregistrer sur le serveur'):''):ready(m)?form('finish',proof(),'Clôturer comme mandant'):'<p>En attente des accords et des livrables. Actualise après chaque intervention externe.</p>'}
 ${section('Nouvelle mission',newMission(context))}${bar}`
}
function studies(){
 const protocol=form('study',field('question','Question de recherche')+field('author','Auteur')+field('method','Méthode et critère de décision')+field('limits','Limites et biais attendus'),'Préparer le protocole')
 return '<h2>Protocole et revue</h2>'+session()+retrieve('fetchStudy')+section('Nouvelle étude',protocol)+
 db.studies.map((s,i)=>{
 const r=s.run,matched=experiment&&experiment.protocolId===s.id&&experiment.date>=s.at
 return tile(`<strong>${esc(s.question)}</strong><p>${esc(s.author)} · ${when(s.at)}</p>${row('Méthode',s.method)}${row('Limites',s.limits)}
 ${row(s.remote?'Protocole enregistré':'Brouillon local',s.id||'Archive')}${s.remote?btn('reloadStudy-'+i,'Actualiser')+row('Empreinte du protocole',s.hash):s.id&&!r?btn('register-'+i,'Préenregistrer sur le serveur'):''}
 ${r?`<p>${esc(r.origin?.name)} · ${esc(r.c?.label||r.c?.kind)} · ${esc(r.total)} positions</p>A · ${esc(r.c?.radius)} km / ${esc(r.a)} positions<br>B · ${esc(r.c?.other)} km / ${esc(r.b)} positions<p>${when(r.date)}</p>${row('Calcul',r.algorithm||'Historique')}${row('Empreinte des données',r.fingerprint||'Indisponible')}${row('Exclusions',JSON.stringify(r.excluded??'Non renseigné'))}${btn('studyMap-'+i,'Localiser')}`:btn('lab-'+i,'Calculer sur le globe')}
 ${s.review?row((s.remote?'Revue serveur':'Revue locale')+' · '+s.decision+' · '+s.reviewer,s.review):r&&s.remote?form('review-'+i,'<select name="decision" aria-label="Décision"><option>À réviser</option><option>Validée</option><option>Rejetée</option></select>'+field('review','Justification'),'Signer comme relecteur'):!r&&matched&&s.remote?btn('attach-'+i,'Joindre le calcul associé au protocole'):!s.remote?'<small>Pour une revue indépendante, préenregistre avant le calcul.</small>':''}`)
 }).join('')
}
function tasks(m){
 if(!m)return btn('missions','Ouvrir une mission')
 return '<h2>Mandats Starnet</h2>'+btn('missions',esc(m.title))+
 (isDraft(m)?form('task',field('role','Agent ou équipe')+field('human','Responsable humain')+field('goal','Livrable attendu')+field('stop','Condition d’arrêt')+field('date','Échéance','date'),'Ajouter au brouillon'):'<p>Les mandats sont figés après enregistrement.</p>')+
 findTasks(m).map((t,i)=>tile(`<small>${esc(t.date)}</small><h3>${esc(t.role)} · ${esc(t.human)}</h3><p>${esc(t.goal)}</p>Arrêt · ${esc(t.stop)}
 ${m.remote&&t.receipt?.verified===true&&t.receipt?.runId?row('Fiche Starnet vérifiée sur le serveur',t.receipt.runId):''}
 ${t.proof?row(m.remote?'Livrable enregistré':'Archive locale',t.proof):m.proof?'':(m.remote||t.state==='En cours')?`<div id="agentSlot${i}"></div>${!m.remote&&t.proposal?row('Proposition locale',t.proposal):''}${m.remote?form('deliver-'+i,proof(),'Déposer comme fournisseur confirmé'):form('proposal-'+i,field('proposal','Référence provisoire'),'Conserver localement')}${m.remote?'':btn('pause-'+i,'Suspendre')}`:btn('start-'+i,t.state==='Suspendu'?'Reprendre':'Démarrer')}`)).join('')
}
const operationFilter={query:'',state:'open'}
const operationStates={open:'En cours',blocked:'Bloquées',late:'En retard',agreements:'Accords à obtenir',deliveries:'Livrables attendus',ready:'À clôturer',draft:'Brouillons',closed:'Clôturées et archives'}
const normalizeSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const verifiedReceipt=t=>t.receipt?.verified===true&&Boolean(t.receipt.runId)
const amountOf=items=>{
 if(!items.length)return 'Aucune offre'
 if(items.some(p=>!knownPrice(p.cost)))return 'Montant incomplet'
 const cents=items.reduce((n,p)=>n+Math.round(Number(p.cost)*100),0)
 return Number.isSafeInteger(cents)?aud(cents/100):'Montant hors plage'
}
function operations(){
 const now=Date.now()
 const dayEnd=d=>dateOrLast(d?d+'T23:59:59.999':'')
 const dateOrLast=d=>Number.isFinite(Date.parse(d))?Date.parse(d):Infinity
 const byMission=new Map()
 for(const t of db.tasks){
  if(!byMission.has(t.mid))byMission.set(t.mid,[])
  byMission.get(t.mid).push(t)
 }
 return db.missions.map((m,index)=>{
  const tasks=byMission.get(m.id)||[]
  const closed=Boolean(m.proof)
  const issues=closed?[]:reasons(m)
  const approvals=closed||!m.remote?[]:m.items.filter(p=>!p.ok||!validProof(p.proof))
  const pending=closed?[]:tasks.filter(t=>!m.remote||!validProof(t.proof)).sort((a,b)=>dayEnd(a.date)-dayEnd(b.date))
  if(!closed&&(!m.remote||approvals.length)&&dateOrLast(m.end)<=now)issues.unshift('Créneau expiré')
  const next=Math.min(dayEnd(m.due),...pending.map(t=>dayEnd(t.date)),!m.remote||approvals.length?dateOrLast(m.start):Infinity)
  const late=!closed&&next<now
  const state=closed?'closed':issues.length?'blocked':!m.remote?'draft':approvals.length?'agreements':pending.length?'deliveries':'ready'
  const priority=closed?4:late?0:issues.length?1:state==='ready'?3:2
  const query=normalizeSearch([m.title,m.id,m.owner,m.loc?.name,m.account,...issues,...m.items.flatMap(p=>[p.name,p.provider,p.providerId,p.assetId]),...tasks.flatMap(t=>[t.human,t.goal,t.role])].join(' '))
  return {m,index,closed,issues,approvals,pending,next,late,state,priority,query}
 }).sort((x,y)=>x.priority-y.priority||x.next-y.next||x.index-y.index)
}
function operationRows(list){
 const {state,query}=operationFilter
 const words=normalizeSearch(query).trim().split(/\s+/)
 const matches=list.filter(r=>{
  if(!words.every(word=>r.query.includes(word)))return false
  if(state==='open')return !r.closed
  if(state==='late')return r.late
  if(state==='draft')return isDraft(r.m)
  if(state==='deliveries')return r.m.remote&&r.pending.length>0
  if(state==='agreements')return r.approvals.length>0
  return r.state===state
 })
 const actions={closed:'Voir le dossier',blocked:'Examiner le blocage',draft:'Vérifier avant enregistrement',agreements:'Voir les accords',deliveries:'Ouvrir les mandats',ready:'Préparer la clôture'}
 return '<small>'+matches.length+' résultat(s) · retards, blocages puis échéances</small>'+
 matches.map(({m,index,issues,approvals,pending,next,late,state,closed})=>{
  const due=Number.isFinite(next)&&!closed?' · '+new Date(next).toLocaleDateString('fr-FR'):''
  const pendingNames=arr=>arr.map(x=>x||'Non renseigné').join(' · ')
  return tile(`<small>${late?'En retard · ':''}${operationStates[state]}${due}</small>
   <h3>${esc(m.title)}</h3><small>${esc([m.account,m.loc?.name,m.owner].filter(Boolean).join(' · '))}</small>
   ${issues.length?row('Blocages',issues.join(' · ')):''}
   ${approvals.length?row('Accords attendus',pendingNames(approvals.map(p=>p.provider||p.providerId))):''}
   ${pending.length?row(m.remote?'Livrables à déposer':'Mandats prévus',pendingNames(pending.map(t=>t.goal))):''}
   ${!closed?row('Offres',amountOf(m.items)):row(m.remote?'Preuve de clôture':'Archive déclarative',m.proof)}
   ${btn('nextMission-'+index,actions[state])} ${state!=='deliveries'&&pending.length?btn('pendingTasks-'+index,'Voir les mandats'):''}`)
 }).join('')
}
function cockpit(){
 const list=operations(),open=list.filter(x=>!x.closed)
 const remoteIds=new Set(db.missions.filter(m=>m.remote).map(m=>m.id))
 const linked=db.tasks.filter(t=>remoteIds.has(t.mid))
 const reviews=db.studies.filter(s=>s.run&&!s.review)
 const pending=open.reduce((n,x)=>n+x.pending.length,0)
 return '<h2>Pilotage</h2>'+tile(`<div class="amount">${open.length} missions ouvertes</div>
 ${open.filter(x=>x.late).length} en retard · ${open.filter(x=>x.issues.length).length} bloquées<br>
 ${pending} mandats en attente · ${reviews.length} études à relire`)+
 '<label>Rechercher<input id="opsSearch" type="search" placeholder="Mission, lieu, équipe, fournisseur" value="'+esc(operationFilter.query)+'"></label>'+
 '<label>File de travail<select id="opsState">'+Object.entries(operationStates).map(([k,label])=>`<option value="${k}" ${k===operationFilter.state?'selected':''}>${label}</option>`).join('')+'</select></label>'+
 '<div id="opsQueue" aria-live="polite">'+operationRows(list)+'</div>'+
 (reviews.length?section('Études à relire',reviews.map(s=>row(s.question,s.author)).join('')+btn('openStudies','Ouvrir les études')):'')+
 (window.atlasWorkQueue?btn('openQueue','File Starnet'):'')+'<h3>Preuves synchronisées</h3>'+
 tile(row('Fiches Starnet vérifiées',linked.filter(verifiedReceipt).length)+row('Livrables déposés par les fournisseurs',linked.filter(t=>validProof(t.proof)).length)+row('Missions clôturées sur le serveur',list.filter(r=>r.m.remote&&validProof(r.m.proof)).length)+'<small>Une fiche préparatoire ne vaut pas livraison.</small>')+
 '<h3>Comptes des missions ouvertes</h3>'+accounts.map(account=>{
 const grouped=open.filter(r=>r.m.account===account)
 const offers=grouped.flatMap(r=>r.m.items)
 const accepted=grouped.filter(r=>r.m.remote).flatMap(r=>r.m.items.filter(p=>p.ok&&validProof(p.proof)))
 return tile(`<strong>${account}</strong>${row('Offres prévues, brouillons inclus',amountOf(offers))}${row('Dont engagements synchronisés',accepted.length?amountOf(accepted):'Aucun accord')}`)
 }).join('')+'<small>Dernier état connu sur cet appareil. Les offres sont déclaratives. Aucun revenu ni coût d’exécution déduit.</small>'+
 btn('export','Exporter le dossier JSON')+section('Activité locale',db.events.slice(0,30).map(e=>`<p><small>${when(e.date)}</small><br>${esc(e.event)}</p>`).join(''))
}
function mountOperations(){
 const search=$('opsSearch'),state=$('opsState'),queue=$('opsQueue')
 if(!search||!state||!queue)return
 const list=operations()
 search.oninput=state.onchange=()=>{
  operationFilter.query=search.value
  operationFilter.state=state.value
  queue.innerHTML=operationRows(list)
 }
}
function nextMission(index,mandatesOnly){
 const entry=operations().find(r=>r.index===index)
 if(!entry)return
 current=index
 const mandates=mandatesOnly||entry.state==='deliveries'
 show(mandates?2:0)
 const body=$('panel-coord')?.querySelector('.body')
 if(!body)return
 const selector=mandates?'form[data-form^="deliver-"]':({blocked:'form[data-form="resource"]',draft:'[data-action="publish"]',agreements:'form[data-form^="confirm-"]',ready:'form[data-form="finish"]'})[entry.state]
 if(!selector)return
 const target=body.querySelector(selector)
 if(!target)return
 const details=target.closest('details')
 if(details)details.open=true
 target.scrollIntoView({block:'nearest'})
}
function addOffers(offers,id,bundle){
 const i=db.missions.findIndex(m=>m.id===id),m=db.missions[i]
 if(waiting||!m||!isDraft(m))throw Error('Brouillon indisponible')
 if(!Array.isArray(offers)||!offers.length)throw Error('Sélection vide')
 const next={...m,items:[...m.items]}
 for(const o of offers){
  if(!o?.id||o.withdrawnAt||!(Date.parse(o.start)<=Date.parse(m.start)&&Date.parse(o.end)>=Date.parse(m.end)&&Date.parse(m.end)>Date.now()))throw Error('Créneau non couvert')
  if(!knownPrice(o.cost)||!knownPrice(m.budget)||total(next)+Number(o.cost)>m.budget+1e-8)throw Error('Prix inconnu ou plafond dépassé')
  if(m.owner===o.providerId||next.items.some(x=>x.offerId===o.id||x.providerId===o.providerId&&x.assetId===o.assetId))throw Error('Fournisseur identique au mandant ou ressource déjà ajoutée')
  const {assetId,provider,providerId,name,kind,capacity,source,zone}=o
  if(!assetId||!providerId||!validUrl(source)||!['vessel','crew','other'].includes(kind)||kind==='vessel'&&(!Number.isSafeInteger(capacity)||capacity<1))throw Error('Ressource incomplète')
  next.items.push({id:uid(),offerId:o.id,assetId,provider,providerId,name,kind,capacity,cost:Number(o.cost),source,zone,ok:false})
 }
 if(bundle&&reasons(next).length)throw Error(reasons(next).join(' · '))
 const changed={...db,missions:db.missions.map((item,j)=>j===i?next:item),events:[{date:Date.now(),event:'Offres ajoutées · '+offers.length},...db.events].slice(0,200)}
 try{localStorage.setItem(key,JSON.stringify(changed))}catch{throw Error('Stockage local saturé. Aucune offre ajoutée.')}
 db=changed;current=i;show(0)
 return true
}
window.atlasAddBundle=(offers,id)=>addOffers(offers,id,true)
window.atlasAddOffer=(offer,id)=>addOffers([offer],id,false)
window.atlasOperations=()=>show(4)
window.atlasOpenMission=id=>{
 const found=db.missions.findIndex(m=>m.id===id)
 if(found<0){toast('Mission absente du registre local');return false}
 current=found
 show(0)
 return true
}
async function sync(type,id,body){
 if(waiting)return toast('Synchronisation en cours')
 if(!window.atlasRequest)return toast('Serveur indisponible. Brouillon conservé.')
 waiting=true
 try{
 const result=await window.atlasRequest('/api/atlas/'+type+(body?'':'?id='+encodeURIComponent(id)),body)
 if(type==='missions'){
  const m=result.mission
  if(!m||m.id!==id||!Array.isArray(m.items))throw Error('Réponse mission invalide')
  const old=db.missions.findIndex(x=>x.id===id)
  db.tasks=db.tasks.filter(t=>t.mid!==id)
  for(const task of m.tasks||[]){
   db.tasks.push({...task,proof:task.proof||null,mid:id,mission:m.title})
  }
  const record={...m,remote:true,synced:Date.now()}
  if(old<0){db.missions.unshift(record);current=0}else{db.missions[old]=record;current=old}
 }else{
  const s=result.study
  if(!s||s.id!==id||!s.protocol)throw Error('Réponse étude invalide')
  const record={question:s.protocol.question,method:s.protocol.method,limits:s.protocol.limits,...s,at:s.registeredAt,remote:true}
  const old=db.studies.findIndex(x=>x.id===id)
  if(old<0)db.studies.unshift(record);else db.studies[old]=record
 }
 save('Synchronisation · '+(body?.action||'lecture')+' · '+id)
 }catch(error){toast(String(error.message||'Connexion impossible'))}
 finally{waiting=false}
}
function show(i,explicit=null){
 const context=i===0?(explicit||missionContext(selected||{name:place,lat,lon})):null
 view=i
 const m=db.missions[current]
 const html=[()=>missions(m,context,explicit),studies,()=>tasks(m),()=>'<div id=atlasDirectory></div>',cockpit][i]()
 const el=panel('coord',names[i],html)
 el.querySelector('header strong').textContent=names[i]
 const body=el.querySelector('.body');body.hidden=false;body.scrollTop=0
 if($('missionPick'))$('missionPick').onchange=e=>{current=+e.target.value;show(0)}
 if(i===4)mountOperations()
 if(i===3)window.atlasDirectory?.($('atlasDirectory'))
 if(i===2&&m?.remote)findTasks(m).forEach((t,index)=>{
  const node=$('agentSlot'+index)
  if(node&&!t.receipt?.verified)window.ATLAS_STARNET?.mount(node,m,t,async receipt=>{
   const live=db.tasks.find(x=>x.mid===m.id&&x.id===t.id)
   if(!live||live.proof)return
   await sync('missions',m.id)
   if(db.tasks.find(x=>x.mid===m.id&&x.id===t.id)?.receipt?.runId!==receipt.runId)toast('Reçu non synchronisé. Actualise la mission.')
  })
 })
 body.onsubmit=e=>{
 if(!e.target.dataset.form)return
 e.preventDefault()
 if(waiting)return toast('Synchronisation en cours')
 const [action,j]=e.target.dataset.form.split('-'),v=Object.fromEntries([...new FormData(e.target)].map(([k,x])=>[k,x.trim()]))
 if(Object.values(v).some(x=>!x))return toast('Champ vide')
 if(action==='fetchMission'||action==='fetchStudy')return sync(action==='fetchMission'?'missions':'studies',v.id)
 if(action==='mission'){
  if(!accounts.includes(v.account)||!Number.isInteger(+v.pax)||+v.pax<1||!knownPrice(v.budget)||!(Date.parse(v.start)<Date.parse(v.end)))return toast('Vérifie le compte, le créneau, les passagers et le budget')
  if(!context)return toast('Lieu indisponible')
  db.missions.unshift({...v,pax:+v.pax,budget:+v.budget,start:new Date(v.start).toISOString(),end:new Date(v.end).toISOString(),id:uid(),items:[],loc:context.loc,analysis:context.analysis});current=0
 }
 if(action==='resource'){
  if(!isDraft(m)||!knownPrice(v.cost))return toast('Montant invalide')
  if(total(m)+Number(v.cost)>Number(m.budget)+1e-8)return toast('Plafond dépassé')
  if(!validUrl(v.source)||!v.providerId||!v.assetId||v.providerId===m.owner)return toast('Fournisseur distinct, ressource et source HTTPS requis')
  if(!Number.isInteger(+v.capacity)||+v.capacity<0||(v.kind==='vessel'&&!+v.capacity))return toast('Capacité invalide')
  if(db.missions.some(x=>(x===m||x.remote)&&x.start<m.end&&x.end>m.start&&x.items.some(p=>(x===m||p.ok)&&p.providerId===v.providerId&&p.assetId===v.assetId)))return toast('Ressource déjà affectée sur ce créneau')
  m.items.push({...v,id:uid(),cost:+v.cost,capacity:+v.capacity,ok:false})
 }
 if(['finish','confirm','deliver'].includes(action)){
  if(!m.remote||m.proof||!validProof(v.proof))return toast('Preuve HTTPS ou empreinte SHA-256 requise')
  if(action==='finish'&&!ready(m))return toast('Engagements ou livrables manquants')
  const payload={action,id:m.id,proof:v.proof}
  if(action==='confirm')payload.itemId=m.items[j].id
  if(action==='deliver')payload.taskId=findTasks(m)[j].id
  return sync('missions',m.id,payload)
 }
 if(action==='study')db.studies.unshift({...v,id:uid(),at:Date.now()})
 if(action==='review'){
  const s=db.studies[j]
  if(!s.remote||!s.run||s.review)return
  return sync('studies',s.id,{action,id:s.id,decision:v.decision,review:v.review})
 }
 if(action==='task'&&isDraft(m))db.tasks.unshift({...v,id:uid(),mid:m.id,mission:m.title,state:'À faire'})
 if(action==='proposal'&&isDraft(m))findTasks(m)[j].proposal=v.proposal
 save(names[i]+' · '+(v.title||v.name||v.question||v.goal||v.proposal||'Brouillon'))
 }
 body.onclick=e=>{
 const id=e.target.closest('[data-action]')?.dataset.action;if(!id)return
 const [a,j]=id.split('-')
 if(a==='missions')return show(0)
 if(a==='openQueue')return window.atlasWorkQueue?.()
 if(a==='openStudies')return show(1)
 if(a==='nextMission'||a==='pendingTasks')return nextMission(+j,a==='pendingTasks')
 if(a==='pick'){current=+j;return show(0)}
 if(a==='market')return window.atlasMarket(m.id)
 if(a==='collab')return window.atlasCollab(m.id)
 if(a==='plan')return window.atlasOrchestrator(m.id)
 if(a==='task')return show(2)
 if(a==='locate'&&m.loc)return focus({...m.loc},4)
 if(a==='studyMap')return focus(db.studies[j].run.origin,3)
 if(a==='lab')return window.atlasLab(undefined,db.studies[j].id)
 if(a==='signin')return window.atlasSignIn?.()
 if(a==='refresh')return sync('missions',m.id)
 if(a==='publish'&&isDraft(m)&&!reasons(m).length){
  const tasks=findTasks(m).map(({id,goal,role,human,stop,date})=>({id,goal,role,human,stop,date}))
  return sync('missions',m.id,{action:'create',mission:{...m,tasks}})
 }
 if(a==='register'){
  const {id,question,method,limits,author}=db.studies[j]
  return sync('studies',id,{action:'register',id,protocol:{question,method,limits,author}})
 }
 if(a==='reloadStudy')return sync('studies',db.studies[j].id)
 if(a==='attach'){
  const s=db.studies[j]
  if(!s.remote||!experiment||experiment.protocolId!==s.id||experiment.date<s.at)return toast('Calcul incompatible avec le protocole')
  return sync('studies',s.id,{action:'attach',id:s.id,run:experiment})
 }
 if(waiting)return toast('Synchronisation en cours')
 if(a==='remove'&&isDraft(m))m.items.splice(+j,1)
 if(a==='start'||a==='pause')findTasks(m)[j].state=a==='start'?'En cours':'Suspendu'
 if(a==='export'){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));link.download='ATLAS-coordination.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);return}
 if(['remove','start','pause'].includes(a))save(({start:'Mandat démarré',pause:'Mandat suspendu',remove:'Ressource retirée'})[a])
 }
}
window.atlasMissionAt=(loc,study=null)=>{
 if(waiting)return toast('Synchronisation en cours')
 const context=missionContext(loc,study)
 if(!context)return toast('Position invalide')
 show(0,context)
}
window.newStudy=({rows,...r})=>{experiment=r;show(1);toast('Joins le calcul au protocole correspondant')}
const start=names.findIndex(n=>encodeURIComponent(n)===window.location.hash.slice(1))
if(start>=0)show(start)
})()
