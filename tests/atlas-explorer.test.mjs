import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const code=readFileSync(new URL('../public/atlas/explorer.js',import.meta.url),'utf8')
const A={id:'a',name:'Paris',lat:48.85,lon:2.35,source:'S1'}
const B={id:'b',name:'Melbourne',lat:-37.8,lon:145,imported:true}
function harness(selection=A,others=[A,B]){
 const body={querySelector:()=>null}
 const panel={querySelector:()=>body,isConnected:true,dataset:{exState:'visible'}}
 const timers=new Map(),gestures=new Map(),calls=[]
 let observer,sequence=0
 const canvas={addEventListener:(type,fn)=>gestures.set(type,fn),removeEventListener:type=>gestures.delete(type)}
 const ctx={window:{},document:{addEventListener(){},removeEventListener(){}},
  panel:(key)=>{assert.equal(key,'explore');return panel},$:()=>canvas,
  selected:selection,pins:others,lat:10,lon:20,zoom:2,place:'Départ',spinning:false,anim:null,
  updateMetrics(){},esc:String,focus:(p,z)=>{calls.push([p.name,z]);ctx.selected=p;ctx.anim={}},
  MutationObserver:class{constructor(cb){observer=cb}observe(){}disconnect(){}},
  setTimeout:(cb,ms)=>{assert.equal(ms,6000);timers.set(++sequence,cb);return sequence},
  clearTimeout:id=>timers.delete(id)}
 vm.runInNewContext(code,ctx)
 ctx.window.atlasExplore()
 return {ctx,body,calls,timers,gestures,
  click:tour=>body.onclick({target:{closest:()=>({dataset:{tour}})}}),
  advance(){for(const [id,cb] of [...timers]){timers.delete(id);cb()}},
  state(value){panel.dataset.exState=value;observer()}}
}
test('Selection first, duplicate removed, provenance, next, previous and return',()=>{
 const h=harness()
 assert.match(h.body.innerHTML,/Étape 1 sur 2/);assert.match(h.body.innerHTML,/S1/)
 h.click('next');assert.match(h.body.innerHTML,/Import local/)
 h.click('prev');h.click('home')
 assert.deepEqual(h.calls,[['Melbourne',3.5],['Paris',3.5],['Départ',2]])
 assert.equal(h.ctx.selected,A)
})
test('Playback pauses, resumes and ends once, replay starts at first',()=>{
 const h=harness()
 h.click('play');h.click('play');h.advance();assert.equal(h.calls.length,1)
 h.click('play');h.advance();h.advance();assert.equal(h.timers.size,0)
 assert.match(h.body.innerHTML,/Rejouer/);h.click('play');assert.equal(h.ctx.selected,A)
})
test('Closing and minimizing cancel timers, reopening never duplicates them',()=>{
 const h=harness()
 h.click('play');h.state('minimized');assert.equal(h.timers.size,0)
 h.state('visible');h.click('play');h.ctx.window.atlasExplore();assert.equal(h.timers.size,0)
 h.click('play');h.state('closing');h.advance()
 assert.equal(h.timers.size,0);assert.equal(h.gestures.size,0);assert.equal(h.ctx.anim,null)
})
test('User control cancels travel, invalid locations never enter playback',()=>{
 const h=harness(null,[{lat:null,lon:1},{lat:-98,lon:-100}])
 assert.match(h.body.innerHTML,/Sélectionne un lieu/);assert.equal(h.calls.length,0)
 h.ctx.pins=[A,B];h.click('refresh');h.click('play');h.gestures.get('pointerdown')()
 assert.equal(h.timers.size,0);assert.equal(h.ctx.anim,null)
})
