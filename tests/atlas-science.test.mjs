import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const source=path=>readFileSync(path,'utf8')
const points=[{kind:'private',country:'AU',sales:100,imported:true},{kind:'private',country:'FR',sales:300,imported:true},{kind:'private',country:'AU',sales:200}].map((p,id)=>({...p,id,lat:0,lon:0}))
function lab(data,kind){
 const window={atlasSalesRows:()=>points.filter(p=>p.imported),ATLAS_LIVE:{catalog:()=>[],inspect:()=>({at:12}),samples:()=>data}}
 const document={body:{append(){}},createElement:()=>({getContext(){}})}
 const code=source('public/atlas/studio.js').replace('function analyze(){','window.analyze=analyze;protocolId="example";Object.assign(config,{kind,radius:5,other:150});function analyze(){')
 vm.runInNewContext(code,{window,document,points,kind,$:()=>({after(){}}),performance,selected:{country:'AU'},lat:0,lon:0,rad:Math.PI/180})
 return window.analyze
}
test('imported sales scope matches local assistant and lab',()=>{
 const chat=[]
 const code=source('public/atlas/experience-integration.js')
 vm.runInNewContext(code.slice(code.indexOf('function assistantReply('),code.indexOf('function renderChat('))+";assistantReply('ventes')",{chat,points,window:{atlasSalesRows:()=>points.filter(p=>p.imported)},norm:String,selected:{country:'AU'},value:p=>p.sales,money:String,renderChat(){}})
 assert.match(chat[0].response,/AU · 100/)
 assert.equal(lab([], 'private')().weight.total,100)
})
test('distinguish grid cells and counts, flag exclusions and input drift',()=>{
 const sample=[{lat:0,lon:0,count:1},{lat:0,lon:1,count:1000},{lat:null,lon:0,count:40}]
 const analyze=lab(sample,'obs:fr-dvf-sales')
 const r=analyze()
 assert.deepEqual([r.a,r.b,r.weight.a,r.weight.b,r.excluded,r.protocolId],[1,2,1,1001,1,'example'])
 assert.equal(r.fingerprint,analyze().fingerprint)
 sample[0].count=3
 assert.notEqual(r.fingerprint,analyze().fingerprint)
})
test('unseen company tokens do not classify by prior alone',()=>{
 const js=source('services/starnet/agents/sectorModel.js')
 const fn=vm.runInNewContext(js.slice(js.indexOf('export function tokenizeCompanyName'),js.indexOf('const sectorModel =')).replace('export ','')+js.slice(js.indexOf('export function classifyCompanyName'),js.indexOf('/** Metrics')).replace('export ','')+';classifyCompanyName')
 const model={vocabulary:['bank'],labels:['finance','service'],logPrior:[-3,-1],logLikelihood:[[0],[-6]]}
 assert.equal(fn('Qxqzzyyp',{model}),null)
 assert.equal(fn('Qxqzzyyp Bank',{model}).sector,'finance')
})
