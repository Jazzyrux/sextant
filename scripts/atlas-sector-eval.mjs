/**
 * node scripts/atlas-sector-eval.mjs heldout.jsonl > metrics.json
 * One company per line, e.g.
 * {"id":"no-1","country":"NO","name":"Example Bank","sector":"finance"}
 * Use a separate labelled holdout, grouped by company, excluded from training
 * and tuning. Input isolation from training cannot be inferred from this file.
 * Optional split field must be "validation" or "test", consistent across rows.
 * Missing model labels (e.g. automotive) remain in the denominator.
 * Recall and accuracy penalize abstentions. Precision excludes abstentions.
 * Null means undefined (zero denominator). No names are emitted.
 */
import {createReadStream} from 'node:fs'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const ratio=(n,d)=>d===0?null:n/d
const group=()=>({n:0,answered:0,correct:0,counts:new Map()})

function sectorCounts(g,label){
  if(!g.counts.has(label))g.counts.set(label,{actual:0,predicted:0,correct:0,answered:0})
  return g.counts.get(label)
}

function observe(g,actual,predicted){
  g.n++
  const truth=sectorCounts(g,actual)
  truth.actual++
  if(predicted===null)return
  truth.answered++
  g.answered++
  sectorCounts(g,predicted).predicted++
  if(predicted===actual){truth.correct++;g.correct++}
}

function summarize(g,prior){
  const sorted=[...g.counts.keys()].sort()
  const majority=sorted.reduce((a,b)=>g.counts.get(b).actual>g.counts.get(a).actual?b:a)
  const sectors=Object.fromEntries(sorted.map(label=>{
    const c=g.counts.get(label)
    return [label,{...c,abstentions:c.actual-c.answered,
      coverage:ratio(c.answered,c.actual),precision:ratio(c.correct,c.predicted),
      recall:ratio(c.correct,c.actual),prevalence:ratio(c.actual,g.n)}]
  }))
  return {n:g.n,answered:g.answered,abstentions:g.n-g.answered,correct:g.correct,
    coverage:ratio(g.answered,g.n),accuracy:ratio(g.correct,g.n),
    precisionMicro:ratio(g.correct,g.answered),recallMicro:ratio(g.correct,g.n),
    trainingPriorBaseline:{label:prior,accuracy:ratio(g.counts.get(prior)?.actual||0,g.n)},
    observedMajorityBaseline:{label:majority,accuracy:ratio(g.counts.get(majority).actual,g.n)},
    sectors}
}

export async function evaluate(lines,{classify,model}){
  if(!model?.labels?.length||model.labels.length!==model.logPrior?.length||
      !model.logPrior.every(Number.isFinite))throw Error('Invalid or missing sector model')
  const prior=model.labels[model.logPrior.indexOf(Math.max(...model.logPrior))]
  const all=group(), countries=new Map(),ids=new Set(),hash=createHash('sha256')
  let count=0,split
  for await(const line of lines){
    count++
    if(!line.trim())continue
    let row
    try{row=JSON.parse(line)}catch{throw Error('Invalid JSON line '+count)}
    if(!row||!['id','name','country','sector'].every(k=>typeof row[k]==='string'&&row[k].trim())||
       !/^[a-z]{2}$/i.test(row.country)||!(/^[a-z][a-z0-9_-]*$/.test(row.sector)))
      throw Error('Invalid holdout row '+count)
    const tag=row.split===undefined?'unspecified':row.split
    if((row.split!==undefined&&!['validation','test'].includes(tag))||(split&&tag!==split))
      throw Error('Training or mixed split on line '+count)
    split=tag
    const country=row.country.toUpperCase(), id=country+':'+row.id.trim()
    if(ids.has(id))throw Error('Duplicate company on line '+count)
    ids.add(id)
    hash.update(line+'\n')
    if(!countries.has(country))countries.set(country,group())
    const prediction=classify(row.name,{model})
    if(prediction!==null&&!model.labels.includes(prediction?.sector))
      throw Error('Invalid prediction line '+count)
    const outcome=prediction?.sector??null
    observe(all,row.sector,outcome)
    observe(countries.get(country),row.sector,outcome)
  }
  if(!all.n)throw Error('Empty holdout')
  return {modelVersion:model.version??null,split,holdoutSha256:hash.digest('hex'),
    modelSha256:createHash('sha256').update(JSON.stringify(model)).digest('hex'),
    unseenLabels:[...all.counts.keys()].filter(k=>!model.labels.includes(k)).sort(),
    overall:summarize(all,prior),
    countries:Object.fromEntries([...countries.keys()].sort().map(k=>[k,summarize(countries.get(k),prior)]))}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==3)throw Error('Usage: node scripts/atlas-sector-eval.mjs heldout.jsonl')
  const {classifyCompanyName,loadSectorModel}=await import('../services/starnet/agents/sectorModel.js')
  const model=loadSectorModel()
  if(!model)throw Error('Sector model unavailable')
  const input=createReadStream(process.argv[2],{encoding:'utf8'})
  try{
    const lines=createInterface({input,crlfDelay:Infinity})
    console.log(JSON.stringify(await evaluate(lines,{model,classify:classifyCompanyName}),null,2))
  }finally{input.destroy()}
}
