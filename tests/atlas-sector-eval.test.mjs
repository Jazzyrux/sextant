import {test} from 'node:test'
import assert from 'node:assert/strict'
import {evaluate} from '../scripts/atlas-sector-eval.mjs'

const options={model:{labels:['tech','finance'],logPrior:[-0.2,-2],version:'synthetic'},
  classify:name=>name==='Unknown'?null:{sector:name==='Bank'?'finance':'tech'}}
const line=(id,country,name,sector,split='validation')=>JSON.stringify({id,country,name,sector,split})
const rows=[line('1','NO','Bank','finance'),line('2','no','Unknown','finance'),
  line('3','NO','Bank','tech'),line('1','AU','Unknown','automotive'),line('2','AU','Soft','tech')]
test('country and sector denominators distinguish missing predictions and errors',async()=>{
 const r=await evaluate(rows,options)
 assert.equal(r.overall.n,5)
 assert.equal(r.overall.coverage,0.6)
 assert.equal(r.overall.accuracy,0.4)
 assert.equal(r.overall.precisionMicro,2/3)
 assert.equal(r.overall.recallMicro,2/5)
 assert.equal(r.countries.NO.sectors.finance.precision,0.5)
 assert.equal(r.countries.NO.sectors.finance.recall,0.5)
 assert.equal(r.countries.NO.sectors.tech.precision,null)
 assert.equal(r.countries.NO.trainingPriorBaseline.accuracy,1/3)
 assert.equal(r.countries.NO.observedMajorityBaseline.accuracy,2/3)
 assert.equal(r.countries.AU.sectors.automotive.coverage,0)
 assert.deepEqual(r.unseenLabels,['automotive'])
 assert.equal(r.holdoutSha256,(await evaluate(rows,options)).holdoutSha256)
 assert.equal(JSON.stringify(r).includes('Bank'),false)
})
test('abstentions count as missed cases, not false positives',async()=>{
 const {overall}=await evaluate([rows[1]],options)
 assert.equal(overall.coverage,0)
 assert.equal(overall.recallMicro,0)
 assert.equal(overall.precisionMicro,null)
})
test('reject empty, malformed, duplicated, training or mixed validation sets',async()=>{
 for(const bad of [[],['{'],['{}'],[rows[0],rows[0]],[line('3','NO','Bank','finance','train')],
  [rows[0],line('4','FR','Bank','finance','test')]])await assert.rejects(evaluate(bad,options))
})
