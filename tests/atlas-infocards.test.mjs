import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const script = readFileSync(new URL('../public/atlas/infocards.js',import.meta.url),'utf8');
const css = readFileSync(new URL('../public/atlas/infocards.css',import.meta.url),'utf8');

function fixture() {
  const calls = [];
  const body = {hidden:true,scrollTop:80};
  const status = {};
  const title = {focus(){title.focused=true;}};
  const card = {querySelector:q=>q==='h2'?title:status};
  const el = {querySelector:q=>q==='.body'?body:card};
  const window = {
    atlasAnalyzeAt:loc=>calls.push(['lab',loc]),
    atlasMissionAt:loc=>calls.push(['mission',loc]),
    ATLAS_LIVE:{catalog:()=>[{id:'source:water',label:'Hydrologie'}]},
    ATLAS_LIVE_SOURCES:{card:id=>calls.push(['source',id])},
    ATLAS_EXPERIENCE:{action:(task,data)=>calls.push([task,data.id])},
    navigator:{clipboard:{writeText:async str=>calls.push(['copy',str])}},
  };
  const ctx = {
    window,URL,zoom:20,
    focus:(where,z)=>calls.push(['focus',where.lat,where.lon,z]),
    panel(key,title,html){assert.equal(key,'infocard');el.html=html;return el;},
  };
  vm.runInNewContext(script,ctx);
  const click = async action=>{
    const button = {dataset:{icAction:action}};
    await card.onclick({target:{closest:()=>button}});
    assert.ok(!button.disabled);
  };
  return {open:window.atlasInfoCard,el,body,status,title,click,calls,window};
}

const water = {kind:'live',nature:'real',geometry:'line',name:'Loire',lat:47,lon:0,
  id:'river-1',layerId:'source:water',source:'Observatoire',provider:{name:'Agence'},
  license:'Ouverte',attribution:'IGN',sourceUrl:'https://example.org/info?a=1&b=2',
  date:'2023-01-01',readAt:'2024-04-04T11:20:30Z',loadedAt:Date.UTC(2025,4,6),
  attributes:{amont:false,mesure:0},value:0,unit:'m³/s'};

test('observation, provenance, lecture et chargement restent distincts',()=>{
  const {open,body,title} = fixture();
  const {html} = open({...water,derived:true,error:'private stack trace',missing:2});
  assert.equal(body.scrollTop,0);
  assert.equal(body.hidden,false);
  assert.equal(title.focused,true);
  for (const s of ['Ligne','Hydrologie','Observatoire','Agence','Ouverte','IGN','Source publiée','m³/s',
    'amont</dt><dd>Non','mesure</dt><dd>0','Position représentative calculée','2 éléments manquants',
    'actualisation en échec','aria-labelledby="ic-name"','role="status"','rel="noopener noreferrer"','?a=1&amp;b=2'])
    assert.ok(html.includes(s),s);
  assert.match(html,/Observation[^]*2023[^]*Lecture source[^]*2024[^]*Chargement[^]*2025/);
  assert.doesNotMatch(html,/private stack trace/);
});

test('les actions conservent la position de la fiche et transmettent uniquement le contexte attendu',async()=>{
  const {open,click,calls} = fixture();
  const p = {...water};
  open(p);
  p.lat = -5;
  for (const task of ['analyze','mission','focus','copy','source']) await click(task);
  const loc = {name:'Loire',source:'Observatoire',lat:47,lon:0,id:'river-1',layerId:'source:water',readAt:water.readAt};
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[
    ['lab',loc],['mission',loc],['focus',47,0,20],['copy','47.00000, 0.00000'],['source','water'],
  ]);
  open({legacyId:'ref',id:'new',lat:-15,lon:179});
  await click('relations');
  await click('mission');
  assert.deepEqual(calls.at(-2),['relations','new']);
  assert.equal(calls.at(-1)[1].lat,-15);
});

test('aucune origine inventée ni action impossible pour les données absentes',async()=>{
  const {open,click,calls,window} = fixture();
  assert.equal(open(null),false);
  for (const lat of ['',false,null,undefined,91,NaN,'  ']) {
    const {html} = open({lat,lon:0,kind:'live',readAt:'not-a-date'});
    assert.match(html,/Localisation indisponible/);
    assert.match(html,/Date inconnue/);
    assert.doesNotMatch(html,/data-ic-action|Invalid Date/);
    await click('mission');
  }
  assert.equal(calls.length,0);
  delete window.atlasMissionAt;
  delete window.navigator.clipboard;
  assert.doesNotMatch(open(water).html,/data-ic-action="(mission|copy)"/);
});

test('les valeurs importées et les liens non fiables restent inertes',()=>{
  const {open} = fixture();
  const x = '<img src=x onerror="alert(0)">';
  for(const sourceUrl of ['javascript:alert(1)','data:text/html,hello','https://secret@example.org']) {
    const {html} = open({name:x,attributes:{[x]:x},source:x,layerName:x,sourceUrl,
      kind:'private',imported:true,sales:0,stock:0,margin:0,lat:0,lon:0});
    assert.doesNotMatch(html,/<img|<a href=|Démo synthétique/);
    assert.match(html,/&lt;img/);
    assert.match(html,/Ventes importées/);
    assert.match(html,/Stock<\/dt><dd>0/);
  }
});

test('la fiche rend les échecs accessibles et les actions utilisables sur écran étroit',async()=>{
  const {open,click,status,window} = fixture();
  window.navigator.clipboard.writeText = async()=>{throw Error('denied');};
  window.atlasAnalyzeAt = ()=>false;
  open(water);
  await click('copy');
  assert.match(status.textContent,/Copie impossible/);
  await click('analyze');
  assert.match(status.textContent,/indisponible/);
  assert.match(css,/:focus-visible/);
  assert.match(css,/@container/);
  assert.match(css,/min-height:44px/);
});

test('une année seule reste une année et la valeur technique des villes reste masquée',()=>{
  const {open} = fixture();
  const {html} = open({...water,date:2023});
  assert.match(html,/Observation<\/dt><dd>2023<\/dd>/);
  assert.doesNotMatch(open({kind:'city',value:0,name:'Nantes'}).html,/Indice illustratif/);
});
