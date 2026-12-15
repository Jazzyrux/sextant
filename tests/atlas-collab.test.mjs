import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import vm from 'node:vm'
import {collaborate} from '../scripts/atlas-collab.mjs'

test('Discussion de mission, droits, versions, avis, décision et archivage',async t=>{
 const {transact,readMission}=await import('../scripts/atlas-store.mjs')
 const dir=mkdtempSync(join(tmpdir(),'atlas-collab-'))
 const old=process.env.ATLAS_DB_FILE
 process.env.ATLAS_DB_FILE=join(dir,'ledger.sqlite')
 t.after(()=>{if(old)process.env.ATLAS_DB_FILE=old;else delete process.env.ATLAS_DB_FILE;rmSync(dir,{force:true,recursive:true})})
 const owner={id:'a',role:'owner'},supplier={id:'b',role:'provider'},id=randomUUID()
 const template={name:'Actif',providerId:'b',source:'https://example.org',cost:10}
 const items=[{...template,id:'x',assetId:'x',kind:'vessel',capacity:5},{...template,id:'y',assetId:'y',kind:'crew'}]
 const mission={id,owner:'a',title:'Sortie',account:'ATLAS',start:'2098-01-01T12:00:00Z',end:'2098-01-01T14:00:00Z',due:'2098-01-01',budget:50,pax:5,items}
 transact('mission',{action:'create',mission},owner)
 const read={action:'get',id},message={id,action:'comment',version:0,text:'Lieu ?',author:'fake',at:1}
 for(const outsider of [{id:'c',role:'owner'},{id:'c',role:'provider'},{id:'b',role:'reviewer'}]){
  assert.throws(()=>collaborate(read,outsider),{status:403})
  assert.throws(()=>collaborate(message,outsider),{status:403})
 }
 assert.equal(collaborate(read,owner).version,0)
 const first=collaborate(message,supplier)
 assert.equal(first.entries[0].author,'b')
 assert.ok(first.entries[0].at>1)
 assert.throws(()=>collaborate(message,owner),{status:409})
 const opinion={id,action:'opinion',replyTo:1,version:1,verdict:'revise',text:'Modifier le point de rencontre'}
 assert.throws(()=>collaborate({...opinion,replyTo:9},owner),{status:422})
 assert.equal(collaborate(opinion,supplier).entries[0].replyTo,1)
 const decision={id,action:'decision',version:2,text:'Quai 1',verdict:'yes'}
 assert.throws(()=>collaborate(decision,supplier),{status:403})
 assert.equal(collaborate(decision,owner).version,3)
 assert.equal(collaborate(read,supplier).entries[0].verdict,'yes')
 assert.ok(readMission(id).items.every(x=>!x.ok))
 for(let version=3;version<43;version++)collaborate({...message,version},supplier)
 const result=collaborate(read,owner)
 assert.equal(result.entries.length,40)
 assert.equal(collaborate({...read,before:result.before},owner).entries.length,3)
 const proof='https://example.org/p'
 for(const item of items)transact('mission',{action:'confirm',id,itemId:item.id,proof},supplier)
 transact('mission',{action:'finish',id,proof},owner)
 assert.equal(collaborate(read,supplier).closed,true)
 assert.throws(()=>collaborate({...message,version:43},owner),{status:409})
})
test('Interface française, masquage décision fournisseur et échappement texte',async()=>{
 let html=''
 const field={value:'m'},form={elements:{mission:field}},status={}
 const thread={querySelector:()=>null, set innerHTML(value){html=value}}
 const root={querySelector:s=>s==='[data-load]'?form:s==='[data-thread]'?thread:status,querySelectorAll:()=>[]}
 const window={atlasRequest:async(path,body)=>{
  assert.equal(path,'/api/atlas/collab')
  assert.equal(body.id,'m')
  return {id:'m',owner:false,title:'Sortie',version:1,entries:[{action:'comment',revision:1,author:'John',role:'provider',text:'<img>',at:1}]}
 }}
 vm.runInNewContext(readFileSync('public/atlas/collab.js','utf8'),{window,panel:()=>({querySelector:()=>root})})
 window.atlasCollab('m')
 await new Promise(r=>setImmediate(r))
 assert.match(html,/Publier dans la mission/)
 assert.doesNotMatch(html,/value="decision"/)
 assert.match(html,/&lt;img&gt;/)
 assert.match(status.textContent,/actualisée/)
})
