import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const code=readFileSync(new URL('../public/atlas/studio.js',import.meta.url),'utf8')
function setup(){
 const alerts=[],calls=[],data=new Map([['ports',[{name:'Private point',lat:0,lon:0,count:6}]],['rain',[{lat:0,lon:0.1}]]])
 const window={ATLAS_LIVE:{catalog:()=>[...data.keys()].map(id=>({id})),samples:id=>data.get(id),inspect:()=>({at:100})},
   atlasMissionAt:(...args)=>calls.push(args)}
 const ctx=new Proxy({},{get:()=>()=>{}})
 const document={createElement:()=>({style:{},getContext:()=>ctx}),body:{append(){}}}
 const form={elements:{kind:{options:[{value:'obs:ports'},{value:'obs:rain'},{value:'business'}]},scope:{}}}
 const body={querySelector:s=>s==='form'?form:null}
 let html=''
 const env={window,document,toast:t=>alerts.push(t),D:{categories:[['business','Démo']]},selected:{name:'Other',lat:5,lon:5},
  performance,rad:Math.PI/180,lat:40,lon:40,W:600,H:600,R:200,lens:'Globe',zoom:1,project:()=>[1,1,1],
  devicePixelRatio:1,requestAnimationFrame(){},localStorage:{getItem:()=>null,setItem(){}},esc:String,fmt:String,
  $:()=>({after(){}}),panel:(_id,_title,out)=>{html=out;return {querySelector:()=>body}},
  FormData:class{constructor(f){return [['kind',f.elements.kind.value],['radius','5'],['other','20']]}}}
 vm.runInNewContext(code,env)
 return {window,data,alerts,calls,env,form,html:()=>html,submit:()=>form.onsubmit({preventDefault(){}}),
   click:id=>body.onclick({target:{closest:()=>({id,dataset:{}})}})}
}
const loc={name:'Dock',id:'42',source:'Port index',readAt:123,layerId:'ports',lat:0,lon:0}
test('map point remains fixed after camera moves and mission receives only the summary',()=>{
 const t=setup()
 t.window.atlasLab(undefined,'study')
 assert.equal(t.window.atlasAnalyzeAt({...loc}),true)
 assert.equal(t.form.elements.kind.value,'obs:ports')
 t.env.lat=60;t.env.lon=-120;t.env.selected=null
 t.submit()
 assert.match(t.html(),/missionResult/)
 t.click('missionResult')
 const [origin,summary]=t.calls[0]
 assert.deepEqual({...origin},loc)
 assert.equal(summary.origin,origin)
 assert.deepEqual([summary.a,summary.b,summary.total,summary.weight.b,summary.protocolId],[1,1,1,6,'study'])
 assert.deepEqual(Object.keys(summary).sort(),'a algorithm b c date fingerprint origin protocolId total weight'.split(' '))
 assert.doesNotMatch(JSON.stringify(summary),/Private point/)
})
test('unknown, empty and missing sources require explicit choice without a demo fallback',()=>{
 for(const layerId of ['missing','empty',undefined]){
  const t=setup()
  t.data.set('empty',[])
  t.window.atlasAnalyzeAt({...loc,layerId})
  assert.equal(t.form.elements.kind.value,'')
  assert.match(t.html(),/Choisis une source/)
  t.submit()
  assert.doesNotMatch(t.html(),/missionResult/)
  t.form.elements.kind.value='obs:rain'
  t.submit();t.click('missionResult')
  assert.equal(t.calls[0][1].c.kind,'obs:rain')
  assert.deepEqual([t.calls[0][1].a,t.calls[0][1].b],[0,1])
 }
})
test('opening a protocol then switching the source keeps the map origin and invalidates old results',()=>{
 const t=setup()
 t.window.atlasAnalyzeAt(loc);t.window.atlasLab(undefined,'study-2');t.submit()
 assert.match(t.html(),/missionResult/)
 t.window.atlasLab('rain')
 assert.doesNotMatch(t.html(),/missionResult/)
 t.submit();t.click('missionResult')
 assert.equal(t.calls[0][1].protocolId,'study-2')
 assert.equal(t.calls[0][0].id,'42')
 t.click('releaseOrigin');assert.equal(t.form.elements.scope.value,'center')
})
test('invalid location rejected, missing mission handler reported',()=>{
 const t=setup()
 for(const lat of [null,91,Infinity,NaN,'',false])assert.equal(t.window.atlasAnalyzeAt({...loc,lat}),false)
 assert.equal(t.html(),'')
 t.window.atlasAnalyzeAt(loc);t.submit();delete t.window.atlasMissionAt;t.click('missionResult')
 assert.match(t.alerts.at(-1),/indisponible/)
})
