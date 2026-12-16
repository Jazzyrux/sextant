import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import worker from '../scripts/site-worker.mjs'
const req=path=>new Request('https://atlas.test'+path)
const inventory=fetch=>worker.fetch(req('/api/atlas/inventory'),{ASSETS:{fetch}})
test('inventory counts ids once and verifies shard totals',async()=>{
 const r=await inventory(r=>Response.json(r.url.includes('live-sources')?{count:3,shards:[{entrees:1},{entrees:2}]}:{layers:[{id:'a'},{id:'a'},{id:'b'}]}))
 const data=await r.json()
 assert.equal(data.complete,false);assert.equal(data.consistent,false);assert.equal(data.reports.duplicates,1);assert.equal(data.reports.count,2)
})
test('one missing index does not remove the other',async()=>{
 const r=await inventory(r=>r.url.includes('live-sources')?Response.error():Response.json({layers:[{id:'a'}]}))
 assert.equal((await r.json()).complete,false)
 assert.equal((await inventory(()=>Response.error())).status,503)
})
test('cadastre, CKAN and static routes remain independent',async t=>{
 t.mock.method(globalThis,'fetch',async u=>Response.json({path:u.pathname}))
 for(const path of ['/api/cadastre/asset','/api/catalogue/asset']){
 const url='/Jazzyrux/sextant/releases/download/data/part.json'
 const r=await worker.fetch(req(path+'?url=https://github.com'+url),{})
 assert.equal((await r.json()).path,url)
 assert.equal((await worker.fetch(req(path+'?url=https://example.org'+url),{})).status,400)
 }
 assert.equal(await worker.fetch(req('/atlas/app.js'),{ASSETS:{fetch:r=>r.url}}),'https://atlas.test/atlas/app.js')
})
function client(name,fetch){
 const window={}
 const document={readyState:'loading',addEventListener(){},getElementById(){return null},querySelector(){return null}}
 vm.runInNewContext(readFileSync('public/atlas/'+name+'.js','utf8'),{window,document,fetch,console,Intl,URL,performance,setTimeout})
 return window
}
test('retry only missing source shards, no duplicates',async()=>{
 let a=0,b=0
 const api=client('live-catalogue',async url=>{
 if(url.endsWith('index.json'))return Response.json({shards:[{nom:'a'},{nom:'b'}]})
 if(url.endsWith('a.json'))a++
 else if(++b===1)return Response.error()
 return Response.json({sources:[{id:url}]})
 }).ATLAS_LIVE_SOURCES
 await Promise.all([api.load(),api.load()]);assert.equal(api.count(),1)
 await api.load();assert.deepEqual([api.count(),a,b],[2,1,2])
})
test('CKAN retry and shared downloads',async()=>{
 let n=0
 const api=client('live-datasets',async url=>{
 if(url.includes('ckan.json'))return Response.json({total:1,parts:1,layers:[{layer:'test',parts:[{url:'test.json'}]}]})
 return ++n===1?Response.error():Response.json({entries:[{id:'a'}]})
 }).ATLAS_LIVE_DATASETS
 await Promise.all([api.load(),api.load()]);assert.equal(api.count(),0)
 await api.load();assert.deepEqual([api.count(),n],[1,2])
})
test('complete points are available to the lab, lines stay separate',async()=>{
 const api=client('live-layers',async url=>Response.json(url.includes('line')?{features:[{geometry:'line'}]}:{points:[{lat:1,lon:2}]})).ATLAS_LIVE
 await api.load('point');await api.load('line')
 assert.equal(api.samples('point').length,1);assert.equal(api.samples('line'),null)
})
test('partial data visible but excluded from lab until recovery',async()=>{
 let fail=true
 const api=client('live-layers',async url=>url.endsWith('part.json')?(fail?Response.error():Response.json({points:[{lat:1,lon:2}]})):Response.json({parts:[{file:'part.json'}]})).ATLAS_LIVE
 await api.load('series');assert.equal(api.inspect('series').missing,1);assert.equal(api.samples('series'),null)
 fail=false;await api.load('series');assert.equal(api.samples('series').length,1)
})
test('catalogue preserves same-id sources across connectors and deduplicates within one',()=>{
 const window={}
 const code=readFileSync('public/atlas/directory.js','utf8').replace('window.atlasDirectory=root=>','window.build=build;window.atlasDirectory=root=>')
 vm.runInNewContext(code,{window,D:{categories:[]}})
 const row={id:'a',name:'Énergie'}
 const result=window.build([{catalog:()=>[row,row]},{entries:()=>[row]},{entries:()=>[row]}])
 assert.equal(result.length,3);assert.equal(result[0].match.includes('energie'),true)
})
test('lab counts valid positions across date line with correct source and radius',()=>{
 const window={ATLAS_LIVE:{catalog:()=>[{id:'rain',label:'Rain'}],samples:()=>[{lat:0,lon:-179},{lat:null,lon:0},{lat:0,lon:177},{lat:0,lon:10}],inspect:()=>({at:123})}}
 const document={body:{append(){}},createElement:()=>({getContext(){}})}
 const code=readFileSync('public/atlas/studio.js','utf8').replace('function analyze(){','window.analyze=analyze;Object.assign(config,{kind:"obs:rain",radius:150,other:250});function analyze(){')
 vm.runInNewContext(code,{window,document,$:()=>({after(){}}),performance,lat:0,lon:179.9,rad:Math.PI/180})
 const r=window.analyze()
 assert.deepEqual([r.total,r.a,r.b,r.c.label,r.c.readAt],[3,1,1,'Rain',123])
})
test('inventory reports an unavailable JSON shard even when its totals agree',async()=>{
 const response=await inventory(r=>r.method==='HEAD'?(r.url.includes('live-sources')?Response.error():Response.json({})):
 Response.json(r.url.includes('live-sources')?{count:3,shards:[{nom:'live-sources/example',entrees:3}]}:{layers:[{id:'a',readAt:123}]}))
 const data=await response.json()
 assert.equal(data.consistent,true)
 assert.deepEqual(data.sample,{tested:2,ok:1})
 assert.equal(data.complete,false)
})
test('switching thematic layers never mixes prices and counts in a spatial bin',async()=>{
 const window=client('live-layers',async url=>Response.json({points:url.includes('dvf')?Array(60001).fill({lat:48,lon:2,prixM2:10000}):[{lat:48,lon:2,count:100}]}))
 const api=window.ATLAS_LIVE
 await api.toggle('fr-dvf-sales')
 await api.toggle('fr-ban-adresses')
 assert.equal(api.cartoPoints()[0].value,10000)
 assert.equal(api.legend().unit,'€/m²')
 assert.equal(api.setThematic('fr-ban-adresses'),true)
 assert.equal(api.cartoPoints()[0].value,100)
 assert.equal(api.legend().unit,'adresses')
 assert.equal(api.enabledIds().length,2)
})
test('a source and a CKAN dataset with identical ids can be removed independently',async()=>{
 const globe=client('live-layers',()=>Response.error()).ATLAS_LIVE
 const src=client('live-catalogue',async url=>Response.json(url.endsWith('index.json')?{shards:[{nom:'a'}]}:{sources:[{id:'shared',lat:1,lon:2}]}))
 const ckan=client('live-datasets',async url=>Response.json(url.includes('ckan.json')?{total:1,parts:1,layers:[{layer:'test',parts:[{url:'test.json'}]}]}:{entries:[{id:'shared',geography:{point:{lat:2,lon:3}}}]}))
 src.ATLAS_LIVE=ckan.ATLAS_LIVE=globe
 const a=src.ATLAS_LIVE_SOURCES,b=ckan.ATLAS_LIVE_DATASETS
 await Promise.all([a.load(),b.load()])
 a.toggle('shared');b.toggle('shared')
 assert.equal(globe.externalCount(),2)
 assert.equal(a.setOpacity('shared',.4),true)
 assert.equal(a.opacity('shared'),.4)
 a.toggle('shared')
 assert.equal(globe.externalCount(),1)
 assert.equal(b.placedIds()[0],'shared')
})
test('Actualisation atomique avec annulation, changement de date et dernier lot manquant',async()=>{
 let mode='ok'
 const window={},document={readyState:'loading',addEventListener(){}}
 const script=readFileSync('public/atlas/live-layers.js','utf8').replace('catalog: [],',"catalog: [{id:'port',readAt:1}],")
 vm.runInNewContext(script,{window,document,console,Intl,URL,performance,fetch:async url=>{
   if(mode==='missing'&&url.includes('02.json'))return Response.error()
   return Response.json({id:'port',readAt:mode==='old'?1:2,points:[{lat:1,lon:2}]})
 }})
 const api=window.ATLAS_LIVE
 const first=await api.load('port')
 const descriptor={id:'port',readAt:2,points:2,parts:2}
 for(mode of ['old','missing']){
  await assert.rejects(api.load('port',{descriptor}))
  assert.equal(api.entry('port'),first)
  assert.equal(api.inspect('port').at,1)
 }
 await assert.rejects(api.load('port',{descriptor,signal:AbortSignal.abort()}))
 mode='ok'
 await api.load('port',{descriptor})
 assert.equal(api.samples('port').length,2)
 assert.equal(api.catalog()[0].readAt,2)
 assert.equal(api.inspect('port').at,2)
})
test('un point dérivé est situé avec sa preuve, jamais (0,0)', async()=>{
 const manifest={total:2,parts:1,layers:[{layer:'test',country:'IE',bbox:[-10,51,0,56],parts:[{url:'test.json'}]}],centres:{IE:{name:'Ireland',code3:'IRL',lat:53.5391,lon:-8.1141}}}
 const api=client('live-datasets',async url=>{
  if(url.includes('ckan.json'))return Response.json(manifest)
  return Response.json({entries:[
   {id:'derived',title:'Gritting',country:'IE',geography:{basis:'point-derive',derived:true,point:{lat:53.275,lon:-6.15,name:'DLR'},proof:{kind:'lieu',text:'Dún Laoghaire-Rathdown County Council',geocoder:'Nominatim (OpenStreetMap)',matched:'Dún Laoghaire-Rathdown',precision:'approximatif (nom de lieu géocodé)'}}},
   {id:'zero',title:'Zero',country:'IE',geography:{basis:'point-lu',point:{lat:0,lon:0}}}
  ]})
 }).ATLAS_LIVE_DATASETS
 await api.load()
 const list=api.entries()
 const derived=api.location(list.find(e=>e.id==='derived'))
 assert.equal(derived.derived,true);assert.equal(derived.point.lat,53.275)
 assert.match(api.proofText(derived.proof),/Nominatim/)
 assert.match(api.proofText(derived.proof),/Dún Laoghaire/)
 assert.equal(api.located(list.find(e=>e.id==='derived')),true)
 const zero=api.location(list.find(e=>e.id==='zero'))
 assert.equal(zero.derived,true);assert.equal(zero.basis,'pays-derive')
 assert.equal(zero.point.lat,53.5391);assert.notEqual(zero.point.lat,0)
 assert.match(api.proofText(zero.proof),/centre du pays/)
 assert.match(zero.proof.precision,/approximatif/)
 const s=api.stats();assert.equal(s.withPoint,2);assert.equal(s.derived,2);assert.equal(s.published,0);assert.equal(s.blocked,0)
})
