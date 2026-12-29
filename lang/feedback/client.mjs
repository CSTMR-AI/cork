import {randomUUID} from 'node:crypto'
import {existsSync,readdirSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import * as db from './store.mjs'
import {policyId,reduceBundle,checkContribution} from './contribution.mjs'
import {day,privateDir,transaction,inbox,accept,withdraw,dashboard} from './intake.mjs'
import {uuid,validate} from './schema.mjs'

// A contribution is immutable once queued. Persist its random retry ID before
// touching the receiver, even when both stores happen to be on the same host.
function update(fn,now) {
  return transaction(db.root(),'contributor',s=>{
    if (!s.schema) Object.assign(s,{schema:'cork.client/1',policies:{},items:{}})
    if (s.schema!=='cork.client/1') throw Error('Unsupported client state')
    for (const [id,preview] of Object.entries(s.previews??{})) {
      if (preview.expiry<=now) delete s.previews[id]
    }
    for (const [key,item] of Object.entries(s.items)) {
      if (item.state==='pending' && item.expiry<=now) {
        delete item.payload
        item.state='expired'
      }
      if (Math.max(item.expiry+30*day,item.retainUntil)<=now) delete s.items[key]
    }
    return fn(s)
  })
}
const projectKey=meta=>meta.project+'/'+(meta.synthetic?'synthetic':'field')
const projectPolicy=(s,meta)=>s.policies[projectKey(meta)]
function connected(s,meta) {
  const p=projectPolicy(s,meta)
  if (!p || p.policy!==policyId || p.mode==='off') throw Error('Connect and confirm this contribution policy first')
  return p
}
function receiver(p,fn,now) {
  return inbox(p.dir,(s,time)=>{
    if (s.id!==p.inbox) throw Error('Inbox identity changed')
    return fn(s,time)
  },now)
}
function payload(meta,p,id,review) {
  if (meta.active || meta.expires<=Date.now() || !existsSync(join(db.root(),meta.session,'stop')))
    throw Error('Stop an unexpired session before sharing')
  const rows=db.local(meta.session)
  if (rows.some(r=>r.session!==meta.session || r.project!==meta.project || r.synthetic!==meta.synthetic))
    throw Error('Session provenance mismatch')
  return reduceBundle(db.portable(rows),id,p.project,review)
}
function enqueue(s,meta,p,now,review,confirm) {
  const key=meta.session+'/'+(review?.event??'statistics')
  const prior=s.items[key]
  if (prior) return prior.id
  const preview=s.previews?.[meta.session]
  const id=!review && preview?.inbox===p.inbox && preview?.project===p.project?preview.id:randomUUID()
  const row=payload(meta,p,id,review)
  if (confirm) confirm('submit',{destination:p.dir,payload:row})
  if (!review && s.previews) delete s.previews[meta.session]
  s.items[key]={id,project:projectKey(meta),dir:p.dir,inbox:p.inbox,policy:p.policy,
    payload:row,retainUntil:meta.expires,state:'pending',tries:0,retryAt:0,expiry:Math.min(meta.expires,now+7*day)}
  return id
}
function send(s,item,now) {
  const p=s.policies[item.project]
  if (!p || p.mode==='off' || p.inbox!==item.inbox || p.dir!==item.dir ||
      p.policy!==policyId || item.policy!==policyId) throw Error('Submission paused')
  if (item.state!=='pending') return summary(item)
  checkContribution(item.payload)
  if (item.payload.id!==item.id || item.payload.project!==p.project ||
      item.payload.synthetic!==item.project.endsWith('/synthetic')) throw Error('Queue mismatch')
  let result
  try {
    result=receiver(item,(state,time)=>accept(state,JSON.stringify(item.payload),time),now)
  } catch {
    item.tries++
    item.retryAt=now+Math.min(3600,2**Math.min(item.tries,12))*1000
    return summary(item)
  }
  delete item.payload
  Object.assign(item,result)
  if (result.expires) item.expiry=result.expires
  return summary(item)
}
function summary({id,state,receipt,tries,retryAt,expiry,reason}) {
  return {id,state,receipt,tries,retryAt:state==='pending'?retryAt:undefined,expiry,reason}
}

// A sync is one scheduled pass, separate from compilation and session capture.
// Read metadata only within the operator's private store. No project discovery.
export function sync(now=Date.now()) {
  const scan=update(s=>{
    const issues=[]
    if (!Object.values(s.policies).some(p=>p.mode==='automatic')) return issues
    for (const id of readdirSync(db.root()).sort()) {
      if (!new RegExp(uuid.pattern).test(id)) continue
      try {
        const dir=join(db.root(),id)
        if (!lstatSync(dir).isDirectory() || !existsSync(join(dir,'stop'))) continue
        const meta=db.current(id), p=projectPolicy(s,meta)
        if (p?.mode!=='automatic' || meta.expires<=now) continue
        if (p.policy!==policyId) {issues.push('consent required');continue}
        if (id!==p.first && (p.excluded.includes(id) || lstatSync(join(dir,'meta')).mtimeMs<=p.since)) continue
        enqueue(s,meta,p,now)
      } catch { issues.push('session not eligible') }
    }
    return issues
  },now)
  return update(s=>{
    const results=[]
    for (const item of Object.values(s.items)) {
      const p=s.policies[item.project]
      if (item.state!=='pending' || item.payload.kind!=='statistics' ||
          item.retryAt>now || p?.mode!=='automatic') continue
      try { results.push(send(s,item,now)) } catch { scan.push('queue paused') }
    }
    return {results,issues:scan}
  },now)
}

export function client([action,...args],confirm,now=Date.now()) {
  const [a,b]=args
  if (action==='sync' && !args.length) return sync(now)
  if (['history','pending','purge'].includes(action) && !args.length) return update(s=>{
    const items=Object.values(s.items)
    if (action==='history') return items.map(summary)
    const pending=items.filter(i=>i.state==='pending')
    if (action==='pending') return pending.map(i=>({...summary(i),destination:i.dir,payload:i.payload}))
    for (const i of pending) {delete i.payload;i.state='purged'}
    return {purged:pending.length}
  },now)
  if (['withdraw','receipt','retry'].includes(action) && args.length===1) return update(s=>{
    validate(uuid,a)
    const item=Object.values(s.items).find(i=>i.id===a)
    if (!item) throw Error('Unknown contribution')
    if (action==='retry') return send(s,item,now)
    if (action==='withdraw') {
      // Cancel local retries even when the receiver is unavailable.
      delete item.payload
      item.state='withdrawal-pending'
      try { item.state=receiver(item,(state,time)=>withdraw(state,a,time),now).state }
      catch { return summary(item) }
      return summary(item)
    }
    if (item.state!=='accepted') return summary(item)
    return receiver(item,state=>{
      const record=state.records[a]
      if (!record || record.receipt!==item.receipt) return {id:a,state:'removed'}
      const outcomes=dashboard(state).drafts.filter(d=>d.evidence.includes(a))
        .map(d=>({signal:d.signal,state:d.state,commit:state.reviews[d.draft]?.history.at(-1)?.commit}))
      return {...summary(item),outcomes}
    },now)
  },now)

  if (action==='disable' && args.length===1 && a==='all') return update(s=>{
    for (const p of Object.values(s.policies)) p.mode='off'
    for (const i of Object.values(s.items)) if (i.state==='pending') {
      delete i.payload
      i.state='purged'
    }
    return {mode:'off'}
  },now)
  const meta=db.current(), key=projectKey(meta)
  if (action==='connect' && (args.length===1 || args.length===2 && b==='linked')) {
    const dir=privateDir(a), id=inbox(dir,s=>s.id)
    return update(s=>{
      const old=s.policies[key]
      if (old && old.mode!=='off') throw Error('Disable the prior connection first')
      const linked=b==='linked'
      confirm('connect',{dir,id,linked,synthetic:meta.synthetic,policyId,mode:'manual'})
      s.policies[key]={dir,inbox:id,policy:policyId,mode:'manual',
        ...(linked && {project:old?.inbox===id && old.project || randomUUID()})}
      return {connected:true,mode:'manual',linked}
    },now)
  }
  if (action==='connection' && !args.length) return update(s=>{
    const p=projectPolicy(s,meta)
    return p?{mode:p.mode,dir:p.dir,linked:!!p.project,consentCurrent:p.policy===policyId}:{mode:'off'}
  },now)
  if (action==='disable' && !args.length) return update(s=>{
    const p=projectPolicy(s,meta)
    if (p) p.mode='off'
    for (const i of Object.values(s.items)) if (i.project===key && i.state==='pending') {
      delete i.payload
      i.state='purged'
    }
    return {mode:'off'}
  },now)
  if (action==='enable' && args.length===1 && a==='automatic') return update(s=>{
    const p=connected(s,meta)
    if (!meta.active) throw Error('Enable on an active session')
    confirm('automatic',{destination:p.dir,linked:!!p.project,synthetic:meta.synthetic,policyId,
      fields:'Package version, complexity, tool counts, duration bands, feature exposure, diagnostics, verification counts, finding categories and unmet outcomes. No prose.',
      retention:'Queue up to 7 days, inbox 30 days. Disable to purge pending items. Withdraw individual deliveries.',
      scope:'Current and future stopped sessions for this project and cohort. Local statistics only.'})
    // Snapshot IDs too. Restoring a pre-consent session can change its file times.
    const excluded=readdirSync(db.root()).filter(id=>new RegExp(uuid.pattern).test(id))
    Object.assign(p,{mode:'automatic',since:now,first:meta.session,excluded})
    return {mode:p.mode}
  },now)
  const review=action==='review' && args.length===2?{event:validate(uuid,a),topic:b}:undefined
  if (action==='preview' && !args.length) return update(s=>{
    const prior=s.items[meta.session+'/statistics']
    if (prior) return prior.payload??summary(prior)
    const p=projectPolicy(s,meta)
    if (!p || p.mode==='off' || p.policy!==policyId) return payload(meta,{},randomUUID())
    s.previews??={}
    const preview=s.previews[meta.session]
    if (preview?.inbox!==p.inbox || preview?.project!==p.project)
      s.previews[meta.session]={inbox:p.inbox,project:p.project,id:randomUUID(),expiry:meta.expires}
    return payload(meta,p,s.previews[meta.session].id)
  },now)
  if (action==='submit' && !args.length || review) {
    const id=update(s=>enqueue(s,meta,connected(s,meta),now,review,confirm),now)
    return client(['retry',id],confirm,now)
  }
  throw Error('Use cork learn contribute')
}
