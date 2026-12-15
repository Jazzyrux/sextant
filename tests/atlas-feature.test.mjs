import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
function card(feature,extra={}){
 const clicks=[],buttons={}
 let html
 const window={
  ATLAS_CARTO_DATA:{},AtlasCartography:{create:()=>({pick:()=>({type:'bubbles',feature,...extra})})},
  AtlasCartographyControls:{mount:()=>({getState:()=>({indicator:'activity'})})},
  ATLAS_LIVE:{catalog:()=>[{id:'temp'}],inspect:()=>({at:123})},
  atlasMissionAt:loc=>{clicks.push({...loc});loc.name='changed'},atlasAnalyzeAt:loc=>clicks.push({...loc})
 }
 const context={window,month:0,labels:['Janvier'],dirty:false,lens:'Globe',selected:{name:'A',lat:82,lon:67},lat:82,lon:67,
  $:()=>({style:{}}),esc:String,over:{addEventListener(){}},matchMedia:()=>({}),
  document:{createElement:()=>({setAttribute(){}}),body:{append(){}},addEventListener(){}},
  panel:(id,title,markup)=>{html=markup;return {querySelector:key=>buttons[key]??={}}}}
 vm.runInNewContext(readFileSync(new URL('../public/atlas/cartography-integration.js',import.meta.url),'utf8'),context)
 assert.ok(window.ATLAS_CARTOGRAPHY.selectAt(10,20,true))
 return {clicks,html,buttons}
}
test('Both actions use B despite selected A and preserve provenance independently',()=>{
 const {clicks,buttons,html}=card({name:'B',lat:1,lon:-2,id:'temp:42',nature:'real',source:'S'})
 assert.match(html,/Mission ici/);assert.match(html,/Analyser ici/)
 for(const key of ['mission','analyze'])buttons['[data-carto-'+key+']'].onclick()
 const b={name:'B',lat:1,lon:-2,id:'temp:42',source:'S',layerId:'temp',readAt:123}
 assert.deepEqual(clicks,[b,b])
})
test('Missing geometry never reuses A or the default zero point',()=>{
 for(const p of [{},{lat:91,lon:0},{lat:null,lon:2}]){
 const {html}=card(p,{lat:0,lon:0})
 assert.match(html,/Coordonnées absentes/);assert.doesNotMatch(html,/Mission ici|Analyser ici/)
 }
})
test('Explicit zero is valid and unavailable attribution stays null',()=>{
 const {clicks,buttons,html}=card({name:'B',lat:0,lon:0,aggregated:3})
 buttons['[data-carto-analyze]'].onclick()
 assert.match(html,/Position indicative/)
 assert.deepEqual(clicks,[{name:'B',lat:0,lon:0,id:null,source:null,readAt:null,layerId:null}])
})
