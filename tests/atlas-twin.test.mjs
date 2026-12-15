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
 const ctx={window,esc:String,document:{addEventListener(){},removeEventListener(){}},AbortController,TextDecoder,setTimeout,clearTimeout,lat:0,lon:179.9,panel:()=>win,focus:()=>{},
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
function feed(f){
 let date=20,fail=false,requests=[],aborted=false
 const timers=new Map()
 let id=0
 f.ctx.setTimeout=(fn,ms)=>{timers.set(++id,{fn,ms});return id}
 f.ctx.clearTimeout=i=>timers.delete(i)
 f.ctx.fetch=async(url,{signal,cache})=>{
  assert.equal(cache,'no-store')
  requests.push(url)
  signal.addEventListener('abort',()=>aborted=true)
  if(url.endsWith('index.json'))return Response.json({layers:[{id:'a',readAt:date,points:2}]})
  if(fail)return Response.error()
  return Response.json({points:[{lat:0,lon:179.8},{lat:0,lon:179.9}]})
 }
 f.ctx.window.ATLAS_LIVE.load=async(id,{descriptor,signal})=>{
   const response=await f.ctx.fetch('/data/layers/'+id+'.json',{signal,cache:'no-store'})
   if(!response.ok)throw Error('Incomplete')
   f.setRows((await response.json()).points);f.date(descriptor.readAt)
 }
 return {requests,timers,date:d=>date=d,fail:()=>fail=true,aborted:()=>aborted,
   async step(){const [n,t]=[...timers][0];assert.equal(t.ms,900000);timers.delete(n);await t.fn()}}
}
test('opt-in refresh, no duplicate ingestion and stop after three failures',async()=>{
 const f=fixture(),source=feed(f)
 await f.click({save:''});await f.click({save:''})
 assert.equal(f.history().length,1);assert.equal(source.requests.length,0)
 await f.click({watch:''});assert.equal(f.history().length,2)
 assert.equal(f.history()[0].count,2);assert.equal(f.history()[0].readAt,20)
 await source.step();assert.equal(f.history().length,2)
 source.date(30);source.fail();await source.step();await source.step();await source.step()
 assert.equal(source.timers.size,0);assert.equal(f.history().length,2)
 assert.match(f.body.innerHTML,/Dernier relevé conservé/)
})
test('opt-out, hidden tab and closure stop follow-up requests',async()=>{
 const f=fixture(),source=feed(f)
 await f.click({save:''});await f.click({watch:''})
 await f.click({watch:''});assert.equal(source.timers.size,0)
 await f.click({watch:''});f.ctx.document.hidden=true;await source.step()
 assert.equal(source.timers.size,0)
 f.ctx.document.hidden=false;await f.click({watch:''});f.close()
 assert.equal(source.timers.size,0)
})
test('scenario bridge requires 24 distinct periodic dates and does not interpolate',async()=>{
 const f=fixture()
 let csv
 f.ctx.window.atlasScenariosFromHistory=s=>csv=s
 for(let i=0;i<23;i++){f.date(i*3600000);await f.click({save:''})}
 await f.click({scenario:''});assert.equal(csv,undefined)
 f.date(23*3600000);await f.click({save:''});await f.click({scenario:''})
 assert.equal(csv.split('\n').length,25);assert.match(csv,/^date,positions\n1970-01-01T00:00:00.000Z,1/)
 csv=null;f.date(25*3600000);await f.click({save:''});await f.click({scenario:''})
 assert.equal(csv,null)
})
