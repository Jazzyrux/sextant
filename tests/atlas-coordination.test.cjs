const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
function fixture(){
 let html,msg,saved
 const body={},nav={children:[{},{},{},{},{}],setAttribute(){}}
 const ctx={document:{createElement:()=>nav,body:{append(){}},documentElement:{hasAttribute:()=>false}},localStorage:{getItem(){},setItem(k,v){saved=JSON.parse(v)}},window:{location:{hash:''}},panel:(k,n,h)=>{html=h;return {querySelector:s=>s==='.body'?body:{}}},esc:String,fmt:String,selected:null,lat:1,lon:2,place:'Port',crypto:require('node:crypto'),URL,$:()=>null,toast:t=>msg=t,FormData:class{constructor(e){return Object.entries(e.fields)}}}
 vm.runInNewContext(fs.readFileSync('public/atlas/coordination.js','utf8'),ctx)
 const click=action=>body.onclick({target:{closest:()=>({dataset:{action}})}})
 const post=(form,fields)=>body.onsubmit({preventDefault(){},target:{dataset:{form},fields}})
 const show=i=>nav.children[i].onclick()
 show(0)
 return {click,post,show,win:ctx.window,get html(){return html},get saved(){return saved},get msg(){return msg}}
}
const mission={account:'ATLAS',title:'Melbourne',owner:'A',start:'2097-01-02T10:00',end:'2097-01-02T12:00',due:'2097-01-03',budget:'500',pax:'12'}
const boat={cost:'400',kind:'vessel',name:'Bateau',provider:'Compagnie',providerId:'B',assetId:'B1',capacity:'12',source:'https://example.org/offre'}
const crew={...boat,assetId:'B2',kind:'crew',cost:'100',capacity:'0',name:'Équipage'}
const proof={proof:'https://example.org/preuve'}
test('Aucun engagement local, plafond, capacité, provenance et séparation économique',async()=>{
 const ui=fixture(),{click,post,show}=ui
 post('mission',mission)
 post('resource',{...boat,cost:'550'});assert.match(ui.msg,/Plafond/)
 post('resource',{...boat,source:'invalid'});assert.match(ui.msg,/HTTPS/)
 post('resource',{...boat,capacity:'10'});post('resource',crew)
 assert.match(ui.html,/Capacité insuffisante/);assert.doesNotMatch(ui.html,/Enregistrer sur le serveur/)
 click('remove-0');post('resource',boat)
 await click('publish');assert.match(ui.msg,/indisponible/)
 assert.doesNotMatch(ui.html,/Clôturer/);assert.equal(ui.saved.missions[0].items[0].ok,false)
 show(4);assert.match(ui.html,/STN-VENTURES/);assert.match(ui.html,/500,00 AUD/)
})
test('Dossier, mandats et protocole traversent les contrôles réels du registre',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-coordination-'))
 const previous=process.env.ATLAS_DB_FILE
 process.env.ATLAS_DB_FILE=path.join(dir,'test.sqlite')
 t.after(()=>{if(previous)process.env.ATLAS_DB_FILE=previous;else delete process.env.ATLAS_DB_FILE;fs.rmSync(dir,{recursive:true,force:true})})
 const {transact}=await import('../scripts/atlas-store.mjs')
 const ui=fixture(),{click,post,show,win}=ui
 let actor={id:'A',role:'owner'}
 win.atlasRequest=async(url,b)=>transact(url.includes('missions')?'mission':'study',b,actor)
 post('mission',mission);post('resource',boat);post('resource',crew)
 click('task');post('task',{role:'Port',human:'B',goal:'Place',stop:'Fermé',date:'2097-01-01'})
 click('missions');await click('publish')
 await post('confirm-0',proof);assert.match(ui.msg,/Fournisseur/)
 actor={id:'B',role:'provider'}
 await post('confirm-0',proof);await post('confirm-1',proof);assert.doesNotMatch(ui.html,/Clôturer/)
 click('task');await post('deliver-0',proof);click('missions')
 assert.match(ui.html,/Clôturer/)
 actor={id:'A',role:'owner'};await post('finish',proof);assert.equal(ui.saved.missions[0].proof,proof.proof)
 show(1);post('study',{question:'Q',author:'A',method:'M',limits:'L'});await click('register-0')
 const r={date:Date.now(),origin:{name:'Port'},c:{kind:'business'},fingerprint:'abc'}
 win.newStudy({...r,protocolId:'wrong'});await click('attach-0');assert.match(ui.msg,/incompatible/)
 win.newStudy({...r,protocolId:ui.saved.studies[0].id});await click('attach-0')
 await post('review-0',{decision:'Validée',review:'OK'});assert.match(ui.msg,/distinct/)
 actor={id:'R',role:'reviewer'};await post('review-0',{decision:'Validée',review:'OK'});assert.equal(ui.saved.studies[0].review,'OK')
 show(4);assert.match(ui.html,/0 missions ouvertes/)
})
