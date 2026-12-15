import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import crypto from 'node:crypto'

function page(saved=null){
 let html='',msg=''
 const body={},nav={children:[{},{},{},{},{}],setAttribute(){}}
 const window={location:{hash:''}}
 const ctx={window,crypto,URL,document:{createElement:()=>nav,body:{append(){}}},
  localStorage:{getItem:()=>saved,setItem:(key,v)=>{saved=v}},
  panel:(k,n,h)=>{html=h;return {querySelector:s=>s==='.body'?body:{}}},
  esc:String,selected:{name:'Autre sélection',lat:23,lon:23},$:()=>null,toast:t=>msg=t,
  FormData:class{constructor(e){return Object.entries(e.fields)}}}
 vm.runInNewContext(readFileSync('public/atlas/coordination.js','utf8'),ctx)
 return {window,ctx,show:i=>nav.children[i].onclick(),get html(){return html},get msg(){return msg},get data(){return JSON.parse(saved)},
  post:(form,fields)=>body.onsubmit({preventDefault(){},target:{dataset:{form},fields}})}
}
const fields={account:'ATLAS',title:'Navire',owner:'A',start:'2097-01-02T10:00',end:'2097-01-02T12:00',due:'2097-01-03',budget:'500',pax:'12'}
test('Carte vers brouillon : conservation du lieu et de la provenance au changement de sélection',()=>{
 const ui=page()
 ui.show(0);ui.post('mission',fields)
 const point={name:'Docklands',lat:-37,lon:144,id:'A1',layerId:'ports',source:'Source test',readAt:12345}
 const run={c:{label:'Etude'},a:1,b:2,total:4,rows:[{private:true}],fingerprint:'123456',algorithm:'dist'}
 ui.window.atlasMissionAt(point,run)
 assert.match(ui.html,/Nouvelle mission/);assert.match(ui.html,/Source test/)
 point.lat=4;run.c.label='modifiée';ui.ctx.selected.name='Autre'
 ui.post('mission',fields)
 const mission=ui.data.missions[0]
 assert.equal(mission.loc.lat,-37);assert.equal(mission.loc.id,'A1');assert.equal(mission.analysis.c.label,'Etude')
 assert.equal(mission.analysis.rows,undefined)
 const reloaded=page(JSON.stringify(ui.data));reloaded.show(0)
 assert.match(reloaded.html,/Docklands/);assert.match(reloaded.html,/123456/)
 reloaded.window.atlasMissionAt({name:'Invalide',lat:null,lon:10})
 assert.match(reloaded.msg,/invalide/)
})
test('Seuls les reçus vérifiés du serveur sont comptés, séparément des livraisons',async()=>{
 const ui=page()
 const mission={id:'m',title:'Sortie',items:[],tasks:[{id:'t',receipt:{runId:'R1',verified:true}}]}
 ui.window.atlasRequest=async()=>({mission})
 ui.show(0);await ui.post('fetchMission',{id:'m'})
 ui.show(4);assert.match(ui.html,/Fiches Starnet vérifiées<\/small><br>1/);assert.match(ui.html,/Livrables déposés par les fournisseurs<\/small><br>0/)
 mission.tasks=[{id:'t',proof:'https://example.test/recu'}]
 ui.show(0);await ui.post('fetchMission',{id:'m'})
 ui.show(4);assert.match(ui.html,/Fiches Starnet vérifiées<\/small><br>0/);assert.match(ui.html,/Livrables déposés par les fournisseurs<\/small><br>1/)
 assert.equal(ui.data.tasks[0].receipt,undefined)
})
test('Marché vers brouillon ciblé, contrôle du créneau, des doublons et du plafond',()=>{
 const ui=page()
 ui.show(0);ui.post('mission',fields)
 const id=ui.data.missions[0].id
 const offer={id:'a',name:'Navire',capacity:10,kind:'vessel',source:'https://example.org',providerId:'vendor',assetId:'v1',provider:'Port',cost:400,start:'2096-01-01T00:00:00Z',end:'2098-01-01T00:00:00Z'}
 assert.throws(()=>ui.window.atlasAddOffer({...offer,end:'2096-01-02T00:00:00Z'},id))
 assert.equal(ui.window.atlasAddOffer(offer,id),true)
 assert.equal(ui.data.missions[0].items[0].offerId,'a')
 assert.equal(ui.data.missions[0].items[0].ok,false)
 assert.throws(()=>ui.window.atlasAddOffer({...offer,cost:0},id))
 assert.throws(()=>ui.window.atlasAddOffer({...offer,assetId:'v2'},id))
 assert.equal(ui.data.missions[0].items.length,1)
})
test('Composition : aucun ajout partiel si le dernier article dépasse le plafond',()=>{
 const ui=page()
 ui.show(0);ui.post('mission',fields)
 const id=ui.data.missions[0].id
 const boat={id:'a',name:'Navire',capacity:12,kind:'vessel',source:'https://example.org',providerId:'vendor',assetId:'v1',provider:'Port',cost:400,start:'2096-01-01T00:00:00Z',end:'2098-01-01T00:00:00Z'}
 const crew={...boat,id:'b',name:'Équipe',kind:'crew',capacity:0,assetId:'c1',cost:101}
 assert.throws(()=>ui.window.atlasAddBundle([boat,crew],id))
 assert.throws(()=>ui.window.atlasAddBundle([boat],id))
 assert.equal(ui.data.missions[0].items.length,0)
 assert.ok(ui.window.atlasAddBundle([boat,{...crew,cost:100}],id))
 assert.equal(ui.data.missions[0].items.length,2)
 assert.ok(ui.data.missions[0].items.every(o=>!o.ok))
})
