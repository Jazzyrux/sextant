import assert from 'node:assert/strict'
import {test} from 'node:test'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const source = name => readFileSync(new URL('../public/atlas/'+name+'.js', import.meta.url), 'utf8')
const scripts = [source('globe-gestures'), source('app')]
const near = (x,y,epsilon=1e-7) => assert.ok(Math.abs(x-y)<epsilon, x+' ≠ '+y)
function globe(lens='Globe') {
  const nodes = new Map()
  let now=0, frame, draws=0
  const ctx = new Proxy({}, {get:()=>()=>{}})
  const el = id => {
    if(!nodes.has(id)) nodes.set(id, {
      events:{},style:{},classList:{remove(){},toggle(){},add(){}},
      addEventListener(k,f){(this.events[k]??=[]).push(f)},
      emit(k,e){for(const f of this.events[k])f(e)},
      getContext(kind){return kind==='2d'?ctx:null},
      querySelectorAll:()=>[],setPointerCapture(){},focus(){},
    })
    return nodes.get(id)
  }
  const env={
    ATLAS_DATA:{categories:[],points:[],cities:[],entries:[],views:[]},
    innerWidth:1100,innerHeight:820,devicePixelRatio:1.5,Image:class{},
    document:{createElement:()=>el('canvas'),getElementById:el,querySelectorAll:()=>[],addEventListener(){}},
    performance:{now:()=>now},setInterval(){},addEventListener(){},matchMedia:()=>({matches:false}),
    requestAnimationFrame(f){frame=f},onDraw(){draws++}
  }
  env.window=env
  const run = code => vm.runInNewContext(code,env)
  for(const code of scripts)run(code)
  run('lens='+JSON.stringify(lens)+'; render=()=>{syncAtlasCamera();onDraw()}')
  const cam=env.ATLAS_LIVE_CAMERA
  const emit=(k,e)=>el('overlay').emit(k,{preventDefault(){},...e})
  const touch=(type,...points)=>emit('touch'+type,{touches:points.map(([clientX,clientY])=>({clientX,clientY}))})
  const wheel=(deltaY,x,y,deltaMode=0)=>emit('wheel',{deltaY,deltaMode,clientX:x,clientY:y})
  return {cam,env,el,emit,touch,run,wheel,draws:()=>draws,advance(ms){now+=ms;cam();frame(now)}}
}
for(const lens of ['Carte','Globe']) {
  test(lens+' · ancrage de la molette, rafales, inversion et animation interrompue',()=>{
    const {cam,env,el,run,wheel,advance,draws}=globe(lens)
    env.ATLAS_SET_CAMERA({lon:179,lat:63,zoom:6})
    el('home').onclick()
    const x=679,y=341, p=env.unprojectAt(cam(),x,y)
    for(let i=0;i<20;i++)wheel(-3,x,y,1)
    const z=cam().zoom
    assert.ok(z>6)
    near(env.__atlasCam.R,cam().baseR*z)
    assert.equal(run('anim'),null)
    assert.equal(draws(),0)
    advance(16)
    assert.equal(draws(),1)
    assert.equal(cam().moving,true)
    const [u,v]=env.project(p.lat,p.lon)
    near(x,u);near(y,v)
    for(let i=0;i<20;i++)wheel(48,x,y)
    near(cam().zoom,6);near(cam().lon,179);near(cam().lat,63)
    advance(16);advance(160)
    assert.equal(cam().moving,false)
    assert.equal(draws(),3)
    advance(16);assert.equal(draws(),3)
  })
  test(lens+' · le point suit le milieu du pincement puis le dernier doigt',()=>{
    const {cam,env,touch}=globe(lens)
    env.ATLAS_SET_CAMERA({lat:57,zoom:4})
    const p=env.unprojectAt(cam(),605,345)
    touch('start',[555,345],[655,345])
    touch('move',[540,321],[740,321])
    near(cam().zoom,8)
    let [x,y]=env.project(p.lat,p.lon)
    near(x,640);near(y,321)
    touch('end',[740,321])
    const q=env.unprojectAt(cam(),740,321)
    touch('move',[726,333])
    ;[x,y]=env.project(q.lat,q.lon)
    near(x,726);near(y,333)
    touch('cancel')
    touch('end')
    assert.equal(env.ATLAS_GESTURES.stats.tap,0)
  })
}
test('Les boutons sont réciproques, les bornes résistantes et le rayon suit le redimensionnement',()=>{
  const {cam,el,env,wheel,run}=globe()
  el('plus').onclick();el('minus').onclick()
  near(cam().zoom,1)
  for(let i=0;i<40;i++)wheel(-1,550,401.8,2)
  assert.equal(cam().zoom,20000)
  for(let i=0;i<40;i++)wheel(1,550,401.8,2)
  assert.equal(cam().zoom,.65)
  wheel(NaN,0,0)
  near(cam().zoom,.65)
  env.innerWidth=390;env.innerHeight=844
  run('resize()')
  near(cam().R,390*.46*.65)
  near(cam().CX,195)
})
test('Un glissement annulé libère la caméra et le pincement repart de la butée',()=>{
  const {cam,env,run,emit,touch}=globe()
  emit('pointerdown',{pointerId:1,clientX:300,clientY:200})
  emit('pointercancel',{pointerId:1})
  assert.equal(run('drag'),null)
  env.ATLAS_SET_CAMERA({zoom:19000})
  touch('start',[500,400],[600,400])
  touch('move',[450,400],[650,400])
  near(cam().zoom,20000)
  touch('move',[451,400],[649,400])
  near(cam().zoom,19800)
})
