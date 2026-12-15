import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const code=readFileSync(new URL('../public/atlas/twin.js',import.meta.url),'utf8')
function fixture(){
 let stored,observer,restored,knownAt=10,missing=0,rows=[{lat:0,lon:-179.9},{lat:0,lon:10}]
 const calls=[],win={isConnected:true,dataset:{},querySelector:()=>body}
 const body={querySelector:()=>({value:'50'})}
 const api={catalog:()=>[{id:'a',label:'Station'}],enabledIds:()=>['a'],thematicId:()=>'a',
  samples:()=>rows,isOn:()=>true,inspect:()=>({at:knownAt,missing}),setExternal:(...args)=>calls.push(args)}
 const window={ATLAS_LIVE:api,confirm:()=>true}
 const ctx={window,esc:String,setTimeout,lat:0,lon:179.9,panel:()=>win,focus:()=>{},
  localStorage:{getItem:()=>stored,setItem:(_,s)=>{stored=s}},
  MutationObserver:class{constructor(cb){observer=cb}observe(){}disconnect(){}},
  snapshotLayers:()=>({reports:['a']}),restoreLayers:async s=>{restored=s}}
 vm.runInNewContext(code,ctx);window.atlasTwin()
 return {ctx,calls,body,history:()=>JSON.parse(stored||'[]'),setRows:r=>rows=r,date:d=>knownAt=d,restored:()=>restored,partial:()=>missing++,
  close:()=>{win.isConnected=false;observer()},click:dataset=>body.onclick({target:{closest:()=>({dataset})}})}
}
test('fixed area persists across reload, dates and dateline',async()=>{
 const f=fixture()
 await f.click({save:''});assert.equal(f.history()[0].count,1)
 f.ctx.lon=10;f.ctx.window.atlasTwin();await f.click({save:''})
 assert.match(f.body.innerHTML,/évolution indéterminée/)
 f.date(20);f.setRows([{lat:0,lon:179.8},{lat:0,lon:-179.9}])
 await f.click({save:''})
 assert.equal(f.history()[0].count,2);assert.match(f.body.innerHTML,/\+1 position/)
})
test('partial data rejected and malformed rows prevent misleading comparison',async()=>{
 const f=fixture();await f.click({save:''})
 f.date(11);f.setRows([{lat:null,lon:null},{lat:0,lon:179.8}]);await f.click({save:''})
 assert.match(f.body.innerHTML,/Comparaison suspendue/);assert.equal(f.history()[0].invalid,1)
 f.partial();await f.click({save:''});assert.equal(f.history().length,2)
})
test('bounded overlay, full count, scene handoff and cleanup',async()=>{
 const f=fixture();f.setRows(Array.from({length:300},()=>({lat:0,lon:179.9})))
 await f.click({save:''});await f.click({scene:'0'});assert.equal(f.restored().reports[0],'a')
 await f.click({play:'0'});assert.equal(f.history()[0].count,300);assert.equal(f.calls.at(-1)[1].length,240)
 assert.equal(f.calls.at(-1)[2].lines[0].length,121)
 f.close();assert.equal(f.calls.at(-1)[1].length,0)
})
test('failed save leaves history untouched and deletion requires approval',async()=>{
 const f=fixture();await f.click({save:''});f.ctx.window.confirm=()=>false
 await f.click({remove:'0'});assert.equal(f.history().length,1)
 f.ctx.localStorage.setItem=()=>{throw Error('quota')}
 await f.click({save:''});assert.equal(f.history().length,1)
})
