import {isatty} from 'node:tty'
import {Worker} from 'node:worker_threads'
import {readSync} from 'node:fs'
import {read} from './store.mjs'
import {client} from './client.mjs'
import {compareReleases,initInbox,ingest,inbox,dashboard,decide} from './intake.mjs'
import {governance,decision,githubReview} from './governance.mjs'
import {contribution,policyId} from './contribution.mjs'

// Interactive acknowledgement for a trusted operator on this machine.
// This cannot authenticate a GitHub reviewer or isolate hostile same-user code.
function confirm(word,details) {
  if (!isatty(0) || !isatty(2)) throw Error('Operator terminal required')
  process.stderr.write(JSON.stringify(details,null,2)+'\nLocal rehearsal only. Type '+word+' to confirm: ')
  const buf=Buffer.alloc(64)
  const n=readSync(0,buf,0,buf.length,null)
  if (buf.toString('utf8',0,n).trim()!==word) throw Error('Cancelled')
}
export function exchange(args,json=false) {
  const [action,op,dir,file]=args
  if (action==='demo' && args.length===1) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('rehearsal.mjs',import.meta.url),{execArgv:[]})
      worker.once('message',resolve)
      worker.once('error',reject)
      worker.once('exit',()=>reject(Error('Rehearsal stopped before reporting')))
    })
  }
  if (action==='policy' && args.length===1) return {policyId,contribution,governance,decision}
  if (action!=='inbox') return client(args,confirm)
  if (op==='compare' && args.length===5) return inbox(dir,s=>compareReleases(s,file,args[4]))
  if (args.length===4) {
    if (op==='github') return inbox(dir,s=>githubReview(s.owner,read(file)))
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
    if (op==='board') return inbox(dir,s=>dashboard(s).drafts.map(d=>d.github))
    if (op==='report') {
      const report=inbox(dir,dashboard)
      if (json) return report
      return ['Private local research · '+report.quarantine.length+' quarantined',
        ...report.cohorts.map(c=>c.key+' · '+c.sessions+' statistical submissions · '+c.successes+'/'+c.attempts+
          ' successful compilations · '+c.uncovered+' uncovered · '+c.unclassified+' unclassified runs'),
        ...report.drafts.map(d=>d.draft+' '+d.state+' '+d.queue+' '+d.signal+' ×'+d.frequency+
          ' · linked projects '+(d.linkedProjects??'unknown')+' · unlinked submissions '+d.unlinked)
      ].join('\n')
    }
    if (op==='history') return inbox(dir,s=>s.reviews)
    if (op==='prune') return inbox(dir,s=>({retained:Object.keys(s.records).length}))
  }
  throw Error('Use cork learn contribute')
}
