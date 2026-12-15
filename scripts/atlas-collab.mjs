import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {homedir} from 'node:os'
import {resolve} from 'node:path'
import {existsSync} from 'node:fs'

function requireThat(ok,message,status=422){
  if(!ok)throw Object.assign(new Error(message),{status})
}

// Each revision adds one entry. It never edits the mission, books an asset,
// signs a delivery or reuses a client's claims about identity or time.
export function collaborate(body,actor){
  const {action,id,version,replyTo,verdict,before}=body||{}
  requireThat(typeof id==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id),'Identifiant de mission invalide')
  requireThat(['get','comment','opinion','decision'].includes(action),'Action inconnue')
  const file=resolve(process.env.ATLAS_DB_FILE||resolve(homedir(),'.atlas','ledger.sqlite'))
  const denied='Mission absente ou accès refusé'
  requireThat(existsSync(file)&&typeof actor?.id==='string'&&actor.id.trim(),denied,403)
  const db=new DatabaseSync(file)
  try{
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE')
    requireThat(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_docs'").get(),denied,403)
    const row=db.prepare("SELECT body FROM atlas_docs WHERE kind='mission' AND id=?").get(id)
    requireThat(row,denied,403)
    const mission=JSON.parse(row.body)
    const owner=actor.role==='owner'&&actor.id===mission.owner
    requireThat(owner||(actor.role==='provider'&&mission.items.some(p=>p.providerId===actor.id)),denied,403)
    const closed=Boolean(mission.proof)
    db.exec('CREATE TABLE IF NOT EXISTS atlas_discussion (mission TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(mission,revision))')
    let current=db.prepare('SELECT MAX(revision) AS rev FROM atlas_discussion WHERE mission=?').get(id).rev||0
    if(action!=='get'){
      requireThat(!closed,'Discussion archivée après clôture',409)
      requireThat(action!=='decision'||owner,'Décision réservée au mandant',403)
      requireThat(version===current,'Une nouvelle contribution existe. Actualise puis relis avant de publier.',409)
      requireThat(typeof body.text==='string'&&body.text.trim()&&body.text.length<=2000,'Le message doit contenir entre 1 et 2 000 caractères.')
      requireThat(replyTo==null||(Number.isSafeInteger(replyTo)&&replyTo>0&&replyTo<=current),'Réponse sans référence valide')
      const entry={revision:++current,author:actor.id,role:actor.role,action,text:body.text.trim(),at:Date.now(),replyTo:replyTo??null}
      if(action!=='comment'){
        requireThat(['yes','revise','no'].includes(verdict),'Choisis une position')
        entry.verdict=verdict
      }
      const encoded=JSON.stringify(entry)
      db.prepare('INSERT INTO atlas_discussion VALUES (?,?,?)').run(id,current,encoded)
      db.prepare('INSERT INTO atlas_events VALUES (?,?,?,?,?,?)').run('discussion',id,actor.id,action,entry.at,createHash('sha256').update(encoded).digest('hex'))
    }
    const end=action==='get'&&before!=null?before:current+1
    requireThat(Number.isSafeInteger(end)&&end>=1&&end<=current+1,'Page invalide')
    const entries=db.prepare('SELECT body FROM atlas_discussion WHERE mission=? AND revision<? ORDER BY revision DESC LIMIT 40').all(id,end).map(x=>JSON.parse(x.body))
    const earliest=entries.at(-1)?.revision
    db.exec('COMMIT')
    return {id,title:mission.title,owner,closed,version:current,entries,before:earliest>1?earliest:null}
  }finally{
    db.close()
  }
}
