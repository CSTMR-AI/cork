import {createHash} from 'node:crypto'
import {existsSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {issue,listen} from '../../scripts/research/intake.mjs'
import {initInbox,inbox,privateDir} from '../../lang/feedback/intake.mjs'
import {fixture} from './team.mjs'

const slots=['1','2','3']
export function setup(dir) {
  privateDir(dir)
  if (!existsSync(join(dir,'receiver.json'))) initInbox(dir,'owner')
  for (const slot of slots) {
    const file=join(dir,'slot-'+slot)
    if (!existsSync(file)) issue(dir,file)
    const hash=createHash('sha256').update(readFileSync(file)).digest('hex')
    inbox(dir,s=>{
      const g=s.grants?.[hash]
      if (!g || g.expires<=Date.now() || g.slot && g.slot!==slot) throw Error('Check expired or changed grant')
      g.slot=slot
    })
  }
}
export function serve(dir,port) {
  return listen(dir,port,(grant,raw)=>slots.includes(grant.slot) && raw===JSON.stringify(fixture(grant.slot)))
}
export function verify(dir,phase) {
  return inbox(dir,s=>{
    const ids=slots.map(n=>fixture(n).id)
    const rows=Object.values(s.records)
    if (phase==='accepted' && rows.length===3 && slots.every(n=>{
      const expected=fixture(n), r=s.records[expected.id]
      return r && JSON.stringify(r.row)===JSON.stringify(expected) &&
        Object.values(s.grants).some(g=>g.id===r.grant && g.slot===n)
    })) return 'Three independent synthetic fixtures accepted'
    if (phase==='withdrawn' && !rows.length && ids.every(id=>s.removed[id])) {
      s.grants={}
      return 'Three withdrawals verified and grants revoked'
    }
    throw Error('Stage incomplete')
  })
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const [mode,dir]=process.argv.slice(2)
  if (mode==='setup') setup(dir)
  else if (mode==='serve') {
    serve(dir,18473)
    setInterval(()=>inbox(dir,()=>{}),86400000).unref()
  } else console.log(verify(dir,mode))
}
