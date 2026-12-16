import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/atlas/reconstruction-render.js',import.meta.url),'utf8');
function fixture(modern=true){
  const calls=[],events=new Map(),attrs=new Map(),pending=new Map(),state={};
  let serial=0;
  const gl=new Proxy({
    createBuffer:()=>++serial,createShader:()=>++serial,createProgram:()=>++serial,
    getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:(_,name)=>name,
    getExtension:name=>name==='OES_standard_derivatives',
  },{get:(obj,key)=>obj[key]??(key.toUpperCase()===key?key:(...args)=>calls.push([key,...args]))});
  const canvas={
    getContext:name=>name==='webgl2'&&!modern?null:gl,style:{},clientWidth:400,clientHeight:300,
    addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),
    getAttribute:name=>attrs.get(name)??null,setAttribute:(name,x)=>attrs.set(name,x),removeAttribute:name=>attrs.delete(name),
    getBoundingClientRect:()=>({left:100,top:80,width:400,height:300}),setPointerCapture(){},focus(){},
  };
  const window={
    devicePixelRatio:3,ResizeObserver:class{observe(){}disconnect(){state.closed=true}},
    requestAnimationFrame(f){pending.set(++serial,f);return serial},cancelAnimationFrame(id){pending.delete(id)},
  };
  vm.runInNewContext(source,{window,Float32Array,Uint32Array});
  const api=window.AtlasReconstructionRender(canvas);
  function emit(type,data={}){events.get(type)({preventDefault(){},stopPropagation(){},...data})}
  function draw(){for(const [key,fn] of pending){pending.delete(key);fn()}}
  return {calls,api,emit,draw,canvas,attrs,events,pending,state,
    all:name=>calls.filter(a=>a[0]===name),
    uniform:name=>calls.findLast(a=>a[1]===name)?.slice(2)};
}
const mesh={positions:new Float32Array([100,0,0,104,0,0,100,3,0]),indices:new Uint32Array([0,1,2]),color:'#ff0000'};
test('Indexed faces, lines and measured points share one fitted volume and depth buffer',()=>{
  const f=fixture();
  f.api.setScene([mesh,{...mesh,indices:new Uint32Array([0,1]),mode:'lines'},{positions:mesh.positions,mode:'points'}]);
  f.draw();
  assert.deepEqual(f.all('enable')[0],['enable','DEPTH_TEST']);
  assert.deepEqual(f.all('drawElements'),[['drawElements','TRIANGLES',3,'UNSIGNED_INT',0],['drawElements','LINES',2,'UNSIGNED_INT',0]]);
  assert.deepEqual(f.all('drawArrays')[0],['drawArrays','POINTS',0,3]);
  assert.equal(f.canvas.width,800);
  assert.equal(f.attrs.get('tabindex'),'0');
  assert.match(f.attrs.get('aria-label'),/Flèches/);
  assert.deepEqual(f.all('bufferData')[0][2],new Float32Array([-.8,-.6,0,.8,-.6,0,-.8,.6,0]));
  assert.equal(mesh.positions[0],100);
  assert.throws(()=>f.api.setScene([{...mesh,indices:new Uint32Array([0,1,3])}]),/hors limites/);
  assert.throws(()=>f.api.setScene([{positions:new Float32Array([NaN,0,0]),mode:'points'}]),/non finie/);
  assert.equal(f.all('deleteBuffer').length,0);
  f.api.setScene([]);
  assert.equal(f.all('deleteBuffer').length,5);
});
test('Camera orbit, wheel, pan, pinch and keyboard reset only redraw the existing buffers',()=>{
  const f=fixture();f.api.setScene([mesh]);f.draw();
  const before=f.uniform('rightAxis'),scale=f.uniform('scale');
  f.emit('keydown',{key:'ArrowRight'});
  f.emit('keydown',{key:'ArrowDown',shiftKey:true});
  f.emit('wheel',{deltaY:-50,clientX:300,clientY:230});
  assert.equal(f.pending.size,1);
  f.draw();
  assert.notDeepEqual(f.uniform('rightAxis'),before);
  assert.ok(f.uniform('scale')[0]>scale[0]);
  assert.ok(f.uniform('offset')[1]<0);
  f.emit('keydown',{key:'Home'});f.draw();
  assert.deepEqual(f.uniform('rightAxis'),before);
  assert.deepEqual(f.uniform('scale'),scale);
  f.emit('pointerdown',{pointerId:1,clientX:250,clientY:230});
  f.emit('pointerdown',{pointerId:2,clientX:350,clientY:230});
  f.emit('pointermove',{pointerId:2,clientX:450,clientY:230});
  f.draw();
  assert.equal(f.uniform('scale')[0],scale[0]*2);
  assert.equal(f.uniform('offset')[0],.25);
  assert.equal(f.all('bufferData').length,2);
});
test('WebGL1 small indices, context restore and idempotent disposal',()=>{
  const f=fixture(false);
  f.api.setScene([mesh]);f.draw();
  assert.equal(f.all('drawElements')[0][3],'UNSIGNED_SHORT');
  f.emit('webglcontextlost');f.emit('webglcontextrestored');f.draw();
  assert.equal(f.all('bufferData').length,4);
  f.api.reset();f.api.dispose();f.api.dispose();
  assert.equal(f.pending.size,0);assert.equal(f.events.size,0);
  assert.equal(f.attrs.size,0);assert.ok(f.state.closed);
  assert.equal(f.all('deleteProgram').length,1);
  assert.equal(f.all('deleteBuffer').length,2);
});
test('Filtering preserves the same world frame, even through an empty selection',()=>{
  const f=fixture();f.api.setScene([mesh]);f.draw();
  f.emit('keydown',{key:'ArrowRight'});f.emit('keydown',{key:'+'});f.draw();
  const axis=f.uniform('rightAxis'),scale=f.uniform('scale');
  f.api.setScene([],{keepView:true});f.draw();
  f.api.setScene([{...mesh,positions:new Float32Array([101,0,0,105,0,0,101,3,0])}],{keepView:true});
  f.draw();
  assert.deepEqual(f.uniform('rightAxis'),axis);
  assert.deepEqual(f.uniform('scale'),scale);
  assert.ok(f.uniform('offset')[0]>0);
  f.api.reset();f.draw();
  assert.equal(f.uniform('offset')[0],0);
});
