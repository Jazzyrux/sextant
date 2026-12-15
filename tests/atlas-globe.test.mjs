import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const app=readFileSync(new URL('../public/atlas/app.js',import.meta.url),'utf8')
const project=app.match(/function project\(a,b\).*?\,z\]\}/)[0]
const inverse=app.match(/function unprojectAt.*?\-180\}\}/)[0]
for(const lens of ['Carte','Globe'])test('Projection et inverse '+lens,()=>{
 for(const [lat,lon] of [[48.8566,2.35],[-37.8,144.9],[5,179.95]]){
  const cam={lat,lon,R:1376,CX:640,CY:392,lens}
  const api=vm.runInNewContext(project+';'+inverse+';({project,unprojectAt})',{...cam,rad:Math.PI/180})
  const [x,y]=api.project(lat,lon)
  assert.ok(Math.hypot(x-640,y-392)<1e-6)
  const b=(lon+.2+540)%360-180
  const [u,v]=api.project(lat+.1,b)
  const back=api.unprojectAt(cam,u,v)
  assert.ok(Math.abs(back.lat-lat-.1)<1e-7&&Math.abs(back.lon-b)<1e-7)
 }
})
test('Les imports restent sélectionnables sur les relevés publics',()=>{
 const code=app.slice(app.indexOf('window.atlasSalesRows='),app.indexOf('function sum(rows'))
 const ctx={window:{},selected:null,active:new Set(['private']),points:[{kind:'private',imported:true},{kind:'private'}],real:true}
 const filter=app.match(/let filtered=real.*?;for\(const p of filtered/)[0].split(';for')[0]
 vm.runInNewContext(code+filter+';window.filtered=filtered;window.rows=privateRows()',ctx)
 assert.equal(ctx.window.filtered.length,1);assert.ok(ctx.window.filtered[0].imported);assert.equal(ctx.window.rows.length,1)
})
test('Scène avec homonymes, thème et opacité',async()=>{
 const connector=()=>{
  const ids=new Set(['X'])
  return {ids,isOn:id=>ids.has(id),placedIds:()=>[...ids],enabledIds:()=>[...ids],entries:()=>[{id:'X'}],catalog:()=>[{id:'X'}],toggle:id=>ids.has(id)?ids.delete(id):ids.add(id)}
 }
 const live=connector(),source=connector(),ckan=connector()
 let theme,alpha
 live.thematicId=()=>'X';live.setThematic=id=>theme=id
 source.opacity=()=>.4;source.setOpacity=(id,a)=>alpha=a
 const window={ATLAS_LIVE:live,ATLAS_LIVE_SOURCES:source,ATLAS_LIVE_DATASETS:ckan,atlasSalesRows:()=>[]}
 const api=vm.runInNewContext(app.slice(app.indexOf('let sceneRevision='))+';({snapshotLayers,restoreLayers})',{window,dirty:false})
 const snapshot=api.snapshotLayers()
 for(const c of [live,source,ckan])c.ids.clear()
 await api.restoreLayers(snapshot)
 assert.ok([live,source,ckan].every(c=>c.isOn('X')))
 assert.equal(theme,'X');assert.equal(alpha,.4)
})
