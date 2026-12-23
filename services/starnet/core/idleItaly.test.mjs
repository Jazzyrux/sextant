import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {atlasCockpitSnapshot} from './atlasCockpit.js'
test('Exclut les mesures non recoupées et les auto-validations',t=>{
 const root=mkdtempSync(join(tmpdir(),'atlas-it-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'data/atlas/idle-it')
 mkdirSync(dir,{recursive:true})
 copyFileSync(new URL('../../../data/atlas/italy-health-reference.json', import.meta.url),join(dir,'../italy-health-reference.json'))
 const read=()=>atlasCockpitSnapshot({root}).spaces.observations.italyHealth
 const ref=read().reference
 assert.equal(ref.regions.length,20)
 assert.equal(ref.regions.reduce((n,r)=>n+r.stats.all.rows,0)+ref.excluded,ref.input)
 const {region,stats}=ref.regions[0]
 const id='it-'+region+'-all-towns-20261216'
 const save=(reviewer,value)=>writeFileSync(join(dir,id+'.json'),JSON.stringify({id,mission:'atlas-it-1',author:1,reviewer,summary:'test',review:'test',output:{region,activity:'all',measure:'towns',rows:stats.all.rows,value}}))
 save(2,-1);assert.equal(read().deliveries.length,0)
 save(1,stats.all.towns);assert.equal(read().deliveries.length,0)
 save(2,stats.all.towns);assert.equal(read().deliveries.length,1)
})
