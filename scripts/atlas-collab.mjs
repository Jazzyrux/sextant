import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {existsSync} from 'node:fs'
import {check, validId, collabAccess, validateCollabWrite, collabPage} from './atlas-compute.mjs'

// Each revision adds one entry. It never edits the mission, books an asset,
// signs a delivery or reuses a client's claims about identity or time.
export function collaborate(body,actor){
  const {action,id,before}=body||{}
  check(validId(id),'Identifiant de mission invalide')
  check(['get','comment','opinion','decision'].includes(action),'Action inconnue')
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'))
  const denied='Mission absente ou accès refusé'
  check(existsSync(file)&&typeof actor?.id==='string'&&actor.id.trim(),denied,403)
  const db=new DatabaseSync(file)
  try{
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    check(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_docs'").get(),denied,403)
    const row=db.prepare("SELECT body FROM atlas_docs WHERE kind='mission' AND id=?").get(id)
    check(row,denied,403)
    const mission=JSON.parse(row.body)
    const {owner,allowed}=collabAccess(mission,actor)
    check(allowed,denied,403)
    const closed=Boolean(mission.proof)
    db.exec('CREATE TABLE IF NOT EXISTS atlas_discussion (mission TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(mission,revision))')
    const stored=db.prepare('SELECT body FROM atlas_discussion WHERE mission=? ORDER BY revision DESC').all(id).map(x=>JSON.parse(x.body))
    const current=stored.reduce((max,entry)=>Math.max(max,Number(entry.revision)||0),0)
    let entries=stored
    if(action!=='get'){
      const entry=validateCollabWrite({body,mission,actor,owner,closed,current,now:Date.now()})
      const encoded=JSON.stringify(entry)
      db.prepare('INSERT INTO atlas_discussion VALUES (?,?,?)').run(id,entry.revision,encoded)
      db.prepare('INSERT INTO atlas_events VALUES (?,?,?,?,?,?)').run('discussion',id,actor.id,action,entry.at,createHash('sha256').update(encoded).digest('hex'))
      entries=[entry,...stored]
    }
    const result=collabPage({id,mission,owner,closed,current:action==='get'?current:entries[0].revision,entries,before:action==='get'?before:null})
    db.exec('COMMIT')
    return result
  }finally{
    db.close()
  }
}
