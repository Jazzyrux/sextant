import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = name => readFileSync(new URL('../public/atlas/cartography-'+name+'.js', import.meta.url), 'utf8');
const renderer = source('renderer');
const integration = source('integration');

function fixture() {
  let paints = 0;
  const context = {
    save(){}, restore(){}, beginPath(){}, arc(){}, rect(){}, clip(){}, stroke(){}, fill(){},
    setTransform(){}, clearRect(){ paints++; }, drawImage(){},
  };
  const window = { ATLAS_CARTO_DATA: { indicators: [{id:'activity',unit:'u'}] } };
  const sandbox = vm.createContext({window, OffscreenCanvas: class {
    getContext(){ return context; }
  }});
  vm.runInContext(renderer, sandbox);
  return {sandbox, window, context, paints:()=>paints};
}

test('The surface, hit targets and legend follow changes at constant ID and value', () => {
  const {window, context, paints} = fixture();
  const engine = window.AtlasCartography.create({dataset:window.ATLAS_CARTO_DATA});
  const row = {id:'station',kind:'live',nature:'real',lat:0,lon:0,value:10};
  const options = {
    project:(lat,lon)=>[100+lon,100-lat,1], enabled:['bubbles'], points:[row],
    range:{min:0,max:20,unit:'m'},
  };
  const draw = () => engine.render(context,options);
  draw();
  assert.equal(engine.pick(100,100).unit,'m');
  draw();
  assert.equal(paints(),1);
  row.lat = 45;
  row.lon = 80;
  draw();
  assert.equal(engine.pick(100,100),null);
  assert.equal(engine.pick(180,55).id,'station');
  options.range = {min:0,max:40,unit:'km'};
  draw();
  assert.equal(engine.pick(180,55).unit,'km');
  options.zoom = 3;
  draw();
  assert.equal(paints(),4);
});

function mount() {
  const {sandbox:s,window:w,context,paints} = fixture();
  const summaries=[], keys={}, camera=[], tooltip={style:{display:'block'}};
  let rows=[{id:'a',kind:'live',nature:'real',value:10,lat:0,lon:0}];
  Object.assign(w,{
    AtlasCartographyControls:{mount:()=>({
      getState:()=>({indicator:'activity',enabled:['bubbles','borders'],opacity:.8}),
      updateSummary:summary=>summaries.push(summary),
    })},
    ATLAS_LIVE:{surfacePoints:()=>rows,legend:()=>({min:0,max:20,unit:'m'})},
    ATLAS_SET_CAMERA:patch=>camera.push(patch), ATLAS_ZOOM_BY:factor=>camera.push(factor),
  });
  Object.assign(s,{
    performance:{now:()=>100}, lens:'Globe',lat:0,lon:0,zoom:1,W:640,H:400,R:170,CX:320,CY:200,
    density:1,month:0,active:new Set(),points:[],pins:[],selected:null,dirty:false,anim:null,
    $:()=>tooltip,over:{addEventListener:(name,fn)=>keys[name]=fn},matchMedia:()=>({}),
    project:(a,b)=>[s.CX+(b-s.lon)*s.zoom,s.CY-(a-s.lat)*s.zoom,1],
    document:{createElement:()=>({setAttribute(){}}),getElementById:()=>({setAttribute(){}}),
      body:{append(){}},addEventListener(){}},
  });
  vm.runInContext(integration,s);
  const api=w.ATLAS_CARTOGRAPHY;
  return {s,api,paints,summaries,camera,tooltip,
    draw:()=>{s.dirty=false;api.draw(context);},
    moveSource:()=>{rows=[{...rows[0],lon:170}];},
    key:key=>keys.keydown({key,preventDefault(){}}),
  };
}

test('Pan, rapid zoom, resize and projection changes repaint once and discard stale hits', () => {
  const {s,api,draw,paints,summaries,tooltip,moveSource}=mount();
  draw();
  api.tick(101);
  assert.equal(s.dirty,false);
  s.lon=80;
  api.tick(102);
  assert.equal(s.dirty,true);
  assert.equal(api.selectAt(320,200,true),false);
  draw();
  assert.equal(tooltip.style.display,'none');
  s.zoom=50;
  draw();
  assert.equal(summaries.at(-1).counts.bubbles,undefined);
  s.zoom=2;
  draw();
  assert.equal(summaries.at(-1).counts.bubbles,1);
  s.W=400;
  draw();
  s.lens='Carte';
  draw();
  moveSource();
  draw();
  assert.equal(summaries.at(-1).counts.bubbles,undefined);
  assert.equal(summaries.length,7);
  draw();
  assert.equal(paints(),7);
});

test('Keyboard controls use the same camera API as the globe', () => {
  const {key,camera}=mount();
  for(const k of ['ArrowRight','ArrowUp','+','-','Escape'])key(k);
  assert.deepEqual(JSON.parse(JSON.stringify(camera)),[{lon:12},{lat:12},1.6,1/1.6]);
});

test('A positioned observation opens one shared card and retains cartographic actions on demand', () => {
  const {s,api,draw}=mount();
  const buttons={}, cards=[];
  let details, markup;
  s.window.ATLAS_LIVE.catalog=()=>[];
  s.window.ATLAS_LIVE.surfacePoints=()=>[{
    id:'station:42',layerId:'station',kind:'live',nature:'real',value:10,lat:0,lon:0,source:'Station 42',
  }];
  s.window.ATLAS_LIVE.inspect=()=>({provider:'Observatoire',license:'CC BY',at:123});
  s.window.atlasInfoCard=point=>{
    cards.push(point);
    return {querySelector:()=>({append:button=>{details=button;}})};
  };
  s.esc=String;
  s.panel=(key,title,html)=>{
    markup=html;
    return {querySelector:selector=>buttons[selector]??={}};
  };
  draw();
  assert.equal(api.selectAt(320,200,true),true);
  assert.equal(markup,undefined);
  assert.equal(cards[0].source,'Station 42');
  assert.equal(cards[0].readAt,123);
  assert.equal(cards[0].license,'CC BY');
  assert.equal(cards[0].geometry,'point');
  assert.equal(cards[0].value,10);
  assert.equal(cards[0].nature,'real');
  details.onclick();
  assert.equal(cards.length,1);
  for(const action of ['mission','analyze','config','focus'])
    assert.equal(typeof buttons['[data-carto-'+action+']'].onclick,'function');
});
