import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../public/atlas/insights.js',import.meta.url),'utf8')
function prepare(layers){
 const views={place:{},origin:{},radius:{},report:{}}, actions=[]
 const body={querySelector:q=>views[q.slice(6,-1)]}
 const window={
   ATLAS_LIVE:{catalog:()=>layers,isOn:id=>!layers.find(l=>l.id===id).off,
    samples:id=>layers.find(l=>l.id===id).points,
    inspect:id=>layers.find(l=>l.id===id)},
   atlasAnalyzeAt:l=>actions.push(['analysis',l]),atlasMissionAt:l=>actions.push(['mission',l])}
 const env={window,lat:5,lon:15,selected:{name:'Port',lat:0,lon:179.95},
   panel:(id,title,html)=>{assert.equal(id,'insights');return {isConnected:true,querySelector:()=>body}},setTimeout}
 vm.runInNewContext(source,env)
 return {window,views,body,actions,env,click:(insight,index)=>body.onclick({target:{closest:()=>({dataset:{insight,index}})}})}
}
test('distances cross the antimeridian and actions include the real observation provenance',async()=>{
 const t=prepare([{id:'dock',label:'<port>',provider:'Harbour',at:1700012345000,license:'CC',points:[
  {name:'<img>',lat:0,lon:-179.95,id:'pier'},{lat:null,lon:0},{lat:89,lon:0}]}])
 await t.window.atlasInsights()
 const html=t.views.report.innerHTML
 assert.match(html,/11,12 km/)
 assert.match(html,/1 rejetées/)
 assert.match(html,/&lt;img&gt;/)
 assert.doesNotMatch(html,/<port>|<img>/)
 t.click('analyze','0');t.click('mission','1');t.click('analyze','1')
 assert.equal(t.actions[0][1].lon,179.95)
 assert.equal(t.actions[1][1].id,'pier')
 assert.equal(t.actions[1][1].source,'Harbour')
 assert.equal(t.actions[1][1].readAt,1700012345000)
 assert.equal(t.actions[2][1].layerId,'dock')
 assert.equal(t.actions[2][1].lon,-179.95)
})
test('inactive, partial and nonpoint layers do not yield false recommendations',async()=>{
 const t=prepare([{id:'partial',missing:2,points:[{lat:0,lon:180}]},{id:'line',type:'lines'},{id:'secret',off:true}])
 await t.window.atlasInsights()
 assert.match(t.views.report.innerHTML,/2 couches écartées/)
 assert.doesNotMatch(t.views.report.innerHTML,/secret|Préparer une mission/)
 assert.match(t.views.report.innerHTML,/Active une couche/)
})
test('radius and camera updates recalculate instead of using prior selection',async()=>{
 const t=prepare([{id:'towns',points:[{lat:5.4,lon:15}]}])
 t.env.selected=null
 await t.window.atlasInsights()
 assert.equal(t.views.place.value,'center')
 assert.match(t.views.report.innerHTML,/Élargis le rayon à 100 km/)
 t.views.radius.value='100'
 await t.body.onchange()
 assert.match(t.views.report.innerHTML,/1 dans le rayon/)
})
test('late computations are discarded and lists stay bounded on large inputs',async()=>{
 const t=prepare([{id:'stations',points:Array(8200).fill({lat:0,lon:180})}])
 const slow=t.window.atlasInsights()
 t.views.place.value='center'
 const latest=t.body.onchange()
 await Promise.all([slow,latest])
 assert.match(t.views.report.innerHTML,/0 dans le rayon/)
 await t.window.atlasInsights()
 assert.equal((t.views.report.innerHTML.match(/Préparer une mission/g)||[]).length,3)
})
