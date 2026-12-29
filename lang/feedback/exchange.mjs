import {readSync} from 'node:fs'
import {read} from './store.mjs'
import {client} from './client.mjs'
import {initInbox,ingest,inbox,dashboard,decide} from './intake.mjs'
import {governance,decision} from './governance.mjs'
import {contribution,policyId} from './contribution.mjs'

// Interactive acknowledgement for a trusted operator on this machine.
// This cannot authenticate a GitHub reviewer or isolate hostile same-user code.
function confirm(word,details) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) throw Error('Operator terminal required')
  process.stderr.write(JSON.stringify(details,null,2)+'\nLocal rehearsal only. Type '+word+' to confirm: ')
  const buf=Buffer.alloc(64)
  const n=readSync(0,buf,0,buf.length,null)
  if (buf.toString('utf8',0,n).trim()!==word) throw Error('Cancelled')
}
export function exchange(args) {
  const [action,op,dir,file]=args
  if (action==='policy' && args.length===1) return {policyId,contribution,governance,decision}
  if (action!=='inbox') return client(args,confirm)
  if (args.length===4) {
    if (op==='init') return initInbox(dir,file)
    if (op==='ingest') return ingest(dir,file)
    if (op==='decide') {
      const input=read(file)
      return inbox(dir,(s,now)=>{
        const proposed=decide(s,input,now)
        confirm('simulate',proposed)
        return proposed
      })
    }
  }
  if (args.length===3) {
    if (op==='report') return inbox(dir,dashboard)
    if (op==='history') return inbox(dir,s=>s.reviews)
    if (op==='prune') return inbox(dir,s=>({retained:Object.keys(s.records).length}))
  }
  throw Error('Use cork learn contribute')
}
