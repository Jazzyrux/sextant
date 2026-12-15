// Régressions audit 9543dbb. Exécution hors ligne depuis la racine du dépôt.
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const read = name => readFileSync('public/atlas/'+name+'.js','utf8')
const worker = (await import(pathToFileURL(resolve('scripts/site-worker.mjs')))).default
const project = read('app').match(/function project\(a,b\).*?\}\s*$/m)?.[0]
for(const [name,lat,lon] of [['Paris',48.8566,2.35],['Melbourne',-37.8136,144.9631],['Équateur',0,179.9]]){
 test('Carte centrée sur '+name,()=>{
  const ctx={lat,lon,CX:640,CY:392,rad:Math.PI/180,R:1376,lens:'Carte'}
  const [x,y]=vm.runInNewContext(project+';project(lat,lon)',ctx)
  assert.ok(Math.hypot(x-640,y-392)<=2,'Centre attendu (640,392), obtenu ('+x+','+y+')')
 })
}
function live(){
 const window={}
 const document={readyState:'loading',addEventListener(){},getElementById(){return null},querySelector(){return null}}
 const src=read('live-layers')
 assert.match(src,/window.ATLAS_LIVE = api;/)
 vm.runInNewContext(src.replace('window.ATLAS_LIVE = api;', 'window.ATLAS_LIVE = api; window.fixture=state;'),{window,document,console,Intl,URL,performance})
 return window
}
for(const n of [59999,60000,60001])for(const reverse of [false,true]){
 test('Intégrité des unités à '+n+' positions, ordre inversé '+reverse,()=>{
 const {fixture,ATLAS_LIVE}=live()
 const entries=[['dvf','€/m²',Array(n-1).fill({lat:48,lon:2,prixM2:10000})],['ban','adresses',[{lat:48,lon:2,count:100}]]]
 fixture.enabled.clear()
 for(const [id,unit,records] of reverse?entries.reverse():entries){
  fixture.enabled.add(id); fixture.layers.set(id,{kind:'points',records,desc:{unit,label:id},loadedAt:1})
 }
 const points=ATLAS_LIVE.cartoPoints()
 assert.equal(new Set(points.map(p=>p.unit)).size,2,'Exemple obtenu : '+JSON.stringify(points[0]))
 assert.ok(points.every(p=>p.value===(p.unit==='adresses'?100:10000)))
 })
}
test('Inventaire avec doublon et zéro date',async()=>{
 const fetch=async r=>Response.json(r.url.includes('live-sources')?{count:1,shards:[{entrees:1,nom:'absent'}]}:{layers:[{id:'a'},{id:'a'}]})
 const response=await worker.fetch(new Request('https://atlas.test/api/atlas/inventory'),{ASSETS:{fetch}})
 assert.equal((await response.json()).complete,false)
})
