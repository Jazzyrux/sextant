import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const code=readFileSync('public/atlas/imagery.js','utf8').replace('let pending','window.nearby=nearby;let pending')
const window={}
vm.runInNewContext(code,{URL,URLSearchParams,window})
test('Imagerie : positions valides, provenance et absence de liens non HTTPS',()=>{
 const p={lat:0,lon:179.99}
 const rows=window.nearby([{...p,id:'demo',sourceKind:'fallback'},{id:'none',lat:null,lon:1},
 {id:'far',lat:0,lon:20},{id:'near',lat:0,lon:-179.99,sourceUrl:'javascript:bad()'}],p,false)
 assert.equal(rows.length,2);assert.equal(rows[0].id,'near');assert.equal(rows[0].url,null)
 const photo=window.nearby([{id:'x',geometry:{coordinates:[1,2]},properties:{datetime:'2026-01-01',license:'CC BY'},assets:{thumb:{href:'https://a:b@example.org'}}}],p,true)[0]
 assert.equal(photo.image,null);assert.match(photo.credit,/CC BY/);assert.equal(photo.readAt,'2026-01-01')
})
