import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
const src=readFileSync(new URL('../public/atlas/scenarios.js',import.meta.url),'utf8')
const api={}
vm.runInNewContext(src.replace('window.atlasScenarios=', 'window.methods={parse,fit,project,evaluate,render};window.atlasScenarios='),{window:api})
const {parse,evaluate,project,render}=api.methods
const line=i=>[new Date(Date.UTC(2024,i,1)).toISOString().slice(0,7),10+2*i-3*(i%2),i,i%2].join(',')
const csv=(n=24)=>['date,objectif,prix,trafic',...Array.from({length:n},(_,i)=>line(i))].join('\n')

test('regular monthly and daily series across year and leap day, tab and decimal comma',()=>{
 const s=parse(csv())
 assert.equal(s.next,'2026-01')
 assert.equal(s.rows.length,24)
 const dates=Array.from({length:24},(_,i)=>new Date(Date.UTC(2024,1,i+7)).toISOString().slice(0,10))
 const daily=parse(['date;ventes;prix',...dates.map(d=>d+';3,5;1,2')].join('\n'))
 assert.equal(daily.next,'2024-03-02')
 assert.equal(daily.rows[0].y,3.5)
 assert.equal(parse(csv().replaceAll(',','\t')).next,s.next)
})
test('reject insufficient, malformed, missing, duplicate and irregular rows',()=>{
 for(const input of ['',csv(23),csv().replace('2024-01','2024-02'),csv().replace('2024-10','2023-12'),
  csv().replace('2024-03','2024-13'),csv().replace('prix','trafic'),csv().replace(',10,',',,'),
  csv().replace(',10,',',NaN,'),csv().replace('2024-05','2024-05-01')])assert.throws(()=>parse(input))
})
test('strict temporal validation never uses held-out outcome or factors for its own forecast',()=>{
 const s=parse(csv(48)),v=evaluate(s)
 assert.equal(v.folds.length,12)
 const i=38
 s.rows[i].x=[100,-500];s.rows[i].y=5000
 const changed=evaluate(s)
 for(let j=0;j<=2;j++)assert.equal(v.folds[j].forecast,changed.folds[j].forecast)
 assert.notEqual(v.folds[2].actual,changed.folds[2].actual)
 assert.equal(changed.folds[2].baseline,s.rows[i-1].y)
 assert.equal(changed.folds[2].trainedThrough,s.rows[i-1].date)
 assert.notEqual(changed.folds[3].forecast,v.folds[3].forecast)
})
test('scenario sensitivity, baseline, empirical spread and extrapolation warnings',()=>{
 const s=parse(csv()),v=evaluate(s),r=project(s,v,[12,0])
 assert.equal(r.baseline,s.rows.at(-1).y)
 assert.equal(v.preferred,v.mae<v.baselineMAE?'ridge':'persistence')
 assert.ok(Math.abs(r.forecast-r.unchanged-r.effects[0]-r.effects[1])<1e-8)
 assert.ok(v.model.slopes[0]>0 && v.model.slopes[1]<0)
 assert.equal(v.p90,Math.max(...v.folds.map(f=>f.error)))
 assert.equal(r.historicalErrorBand[0],r.forecast-v.p90)
 const outside=project(s,v,[70,0])
 assert.equal(outside.historicalErrorBand,null)
 assert.equal(outside.outside[0],'prix')
 assert.match(render(s,v,outside),/Extrapolation/)
 assert.throws(()=>project(s,v,['',0]))
})
test('flat, collinear or unobserved factors do not produce fabricated effects',()=>{
 const s=parse(csv())
 for(const row of s.rows){row.x=[3,3];row.y=45}
 const v=evaluate(s)
 assert.equal(v.preferred,'persistence')
 assert.equal(v.mae,0)
 assert.equal(project(s,v,[3,3]).forecast,45)
 assert.throws(()=>project(s,v,[4,3]),/constant/)
})
test('local UI exports only after explicit calculation and clears stale results and file reads',async()=>{
 const elements={},window={},inputs=[{value:'23'},{value:'1'}]
 const get=name=>elements[name]??=( {querySelectorAll:()=>inputs,querySelector:()=>get('button')} )
 const body={querySelector:s=>get(s.slice(6,-1))}
 let saved
 const env={window,selected:{name:'Port',lat:1,lon:2},panel:()=>({querySelector:()=>body}),
  document:{createElement:()=>({click(){}})},URL:{createObjectURL:blob=>{saved=blob;return 'local'}},Blob,setTimeout(){}}
 vm.runInNewContext(src,env)
 window.atlasScenarios()
 get('series-text').value=csv().replace('objectif','<script>')
 get('fit').onclick()
 assert.match(get('result').innerHTML,/&lt;script&gt;/)
 get('export').onclick()
 const data=JSON.parse(await saved.text())
 assert.equal(data.context.name,'Port')
 assert.equal(data.series.rows.length,24)
 inputs[0].value='';get('controls').oninput()
 assert.equal(get('export').hidden,true)
 let finish
 get('series-file').files=[{name:'x.csv',text:()=>new Promise(resolve=>{finish=resolve})}]
 const pending=get('series-file').onchange()
 get('clear').onclick();finish(csv());await pending
 assert.equal(get('series-text').value,'')
 assert.equal(get('result').innerHTML,'')
})

function historyData(count=24,fn=i=>8+3*i){
 return ['date,positions',...Array.from({length:count},(_,i)=>
  new Date(Date.UTC(2026,11,31,0,i*60)).toISOString()+','+fn(i))].join('\n')
}
test('territorial UTC data uses a one-step trend, with no external factors',()=>{
 const series=parse(historyData()),v=evaluate(series),r=project(series,v)
 assert.equal(series.next,'2027-01-01T00:00:00.000Z')
 assert.equal(series.cadence,'3600 s')
 assert.equal(v.method,'trend')
 assert.equal(v.preferred,'trend')
 assert.equal(v.mae,0)
 assert.equal(v.baselineMAE,3)
 assert.equal(r.forecast,80)
 assert.equal(r.baseline,77)
 assert.equal(v.model.slope,3)
 assert.equal(r.assumptions.length,0)
 assert.doesNotMatch(render(series,v,r),/Facteurs inchangés|undefined|NaN/)
})
test('territorial trend training never includes the tested point and flags weaker accuracy',()=>{
 const series=parse(historyData(24,i=>i<14?0:100)),v=evaluate(series)
 assert.equal(v.preferred,'persistence')
 assert.equal(v.baselineMAE,0)
 assert.ok(v.mae>0)
 assert.match(render(series,v,project(series,v)),/moins précis/)
 series.rows[19].y=1000
 const changed=evaluate(series)
 for(let i=0;i<=3;i++)assert.equal(changed.folds[i].forecast,v.folds[i].forecast)
 assert.notEqual(changed.folds[4].forecast,v.folds[4].forecast)
})
test('irregular or incomplete history and invalid UTC timestamps are rejected',()=>{
 const csv=historyData()
 for(const text of [historyData(23),csv.replace('T06:00','T06:01'),csv.replace('T06:00','T05:00'),
  csv.replace('T06:00','T24:00'),csv.replace('T06:00:00.000Z',''),csv.replace('T06:00:00.000Z','T06:00:00+02:00')])
   assert.throws(()=>parse(text))
})
test('map history bridge computes directly and blocks invalid input without a stale export',()=>{
 const elements={},window={}
 const get=name=>elements[name]??={}
 const body={querySelector:s=>get(s.slice(6,-1))}
 vm.runInNewContext(src,{window,selected:{name:'Melbourne',lat:-37,lon:144},
  panel:()=>({querySelector:()=>body})})
 assert.equal(window.atlasScenariosFromHistory(historyData()),true)
 assert.match(get('info').textContent,/Historique territorial/)
 assert.match(get('result').innerHTML,/tendance linéaire/)
 assert.equal(get('export').hidden,false)
 assert.equal(window.atlasScenariosFromHistory(historyData(4)),false)
 assert.equal(get('export').hidden,true)
 assert.equal(get('result').innerHTML,'')
 assert.match(get('info').textContent,/24/)
})
