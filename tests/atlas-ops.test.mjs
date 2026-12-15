import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const source=readFileSync('public/atlas/coordination.js','utf8')
const offer={providerId:'f',provider:'Société Marine',assetId:'a',source:'https://example.org',capacity:10,cost:5,ok:true,proof:'https://example.org/p'}
const mission={title:'Prête',id:'r',account:'ATLAS',start:'2099-05-05T12:00:00Z',end:'2099-05-05T15:00:00Z',due:'2099-05-04',pax:10,budget:50,remote:true,items:[{...offer,kind:'vessel'},{...offer,assetId:'b',kind:'crew'}]}
function setup(){
 const missions=[mission,{...mission,id:'d',title:'Départ',items:[{...offer,kind:'vessel',cost:null}]},{...mission,id:'l',title:'Retard',due:'2001-04-01'},{...mission,id:'t',title:'Attente'},{...mission,id:'x',title:'Archive',proof:'https://example.org/x'}]
 const db={missions,studies:[],events:[],tasks:[{id:'task',mid:'t',goal:'Charte',receipt:{verified:true,runId:'a'},date:'2099-04-10'}]}
 const body={},nav={children:[{},{},{},{},{}],setAttribute(){}},fields={opsSearch:{value:''},opsState:{value:'open'},opsQueue:{}}
 let html,title
 const window={location:{hash:''}}
 const ctx={window,document:{createElement:()=>nav,body:{append(){}}},localStorage:{getItem:()=>JSON.stringify(db)},panel:(k,n,h)=>{html=h;title=n;return {querySelector:x=>x==='.body'?body:{}}},$:key=>fields[key],esc:String,URL,selected:null,lat:0,lon:0,place:'Port',toast:()=>{}}
 vm.runInNewContext(source,ctx)
 window.atlasOperations()
 return {window,fields,get html(){return html},get title(){return title},click:action=>body.onclick({target:{closest:()=>({dataset:{action}})}})}
}
test('Priorité des retards et des blocages, coûts inconnus, séparation des preuves',()=>{
 const ui=setup()
 assert.ok(ui.html.indexOf('<h3>Retard')<ui.html.indexOf('<h3>Départ'))
 assert.ok(ui.html.indexOf('<h3>Départ')<ui.html.indexOf('<h3>Attente'))
 assert.doesNotMatch(ui.html,/<h3>Archive/)
 assert.match(ui.html,/Montant incomplet/)
 assert.match(ui.html,/Fiches Starnet vérifiées<\/small><br>1/)
 assert.match(ui.html,/Livrables déposés par les fournisseurs<\/small><br>0/)
})
test('Recherche accentuée, choix de la bonne mission malgré le tri, navigation mandats',()=>{
 const ui=setup(),f=ui.fields
 f.opsSearch.value='societe charte';f.opsSearch.oninput()
 assert.match(f.opsQueue.innerHTML,/1 résultat/)
 assert.match(f.opsQueue.innerHTML,/nextMission-3/)
 ui.click('nextMission-3');assert.equal(ui.title,'Starnet')
 assert.match(ui.html,/Charte/)
 assert.equal(ui.window.atlasOpenMission('l'),true)
 assert.match(ui.html,/<h2>Retard/)
 assert.equal(ui.window.atlasOpenMission('absent'),false)
 ui.window.atlasOperations()
 f.opsState.value='closed';f.opsSearch.value='';f.opsState.onchange()
 assert.match(f.opsQueue.innerHTML,/<h3>Archive/)
})
