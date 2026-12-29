import {randomUUID} from 'node:crypto'
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,rmdirSync,unlinkSync} from 'node:fs'
import {join,dirname,isAbsolute,resolve} from 'node:path'
import {fingerprint} from '../verify/identity.mjs'
import {uuid,validate} from './schema.mjs'
import {write} from './store.mjs'
import {checkContribution} from './contribution.mjs'
import {assess} from './compatibility.mjs'
import {login,assessDecision,issuePreview} from './governance.mjs'

export const day=86400000
const limit=16384
// Use a private local directory on one host. Never create an absent receiver
// on a retry. A replacement inbox must have a new identity and new consent.
export function privateDir(path) {
  if (!isAbsolute(path) || realpathSync(path)!==resolve(path)) throw Error('Use an absolute local directory without symlinks')
  const s=lstatSync(path)
  if (!s.isDirectory() || (process.getuid && (s.uid!==process.getuid() || s.mode&0o077)))
    throw Error('Expected an owner-only directory')
  for (let d=resolve(path);;d=dirname(d)) {
    const git=join(d,'.git')
    if (existsSync(git) && (!lstatSync(git).isDirectory() || existsSync(join(git,'HEAD')))) throw Error('Keep research data outside Git')
    if (dirname(d)===d) break
  }
  return resolve(path)
}

// Serialise short read/modify/write operations. A stale lock fails closed.
export function transaction(path,name,update) {
  const dir=privateDir(path), file=join(dir,name+'.json'), lock=file+'.lock'
  mkdirSync(lock,{mode:0o700})
  const tmp=join(dir,randomUUID()+'.tmp')
  try {
    if (existsSync(file) && !lstatSync(file).isFile()) throw Error('Expected a regular state file')
    const state=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
    const result=update(state)
    write(tmp,state)
    renameSync(tmp,file)
    return result
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
    rmdirSync(lock)
  }
}
export function initInbox(dir,owner) {
  validate(login,owner)
  return transaction(dir,'receiver',s=>{
    if (s.id) throw Error('Inbox already initialised')
    Object.assign(s,{schema:'cork.inbox/1',id:randomUUID(),owner,records:{},removed:{},reviews:{},quarantine:[]})
    return {id:s.id,owner}
  })
}
function forget(s,id,now) {
  delete s.records[id]
  s.removed[id]=now+30*day
  for (const [key,item] of Object.entries(s.reviews)) if (item.evidence.includes(id)) delete s.reviews[key]
}
export function inbox(dir,fn,now=Date.now()) {
  return transaction(dir,'receiver',s=>{
    if (s.schema!=='cork.inbox/1') throw Error('Initialise the local inbox first')
    for (const [id,expiry] of Object.entries(s.removed)) if (expiry<=now) delete s.removed[id]
    for (const [id,r] of Object.entries(s.records)) if (r.expires<=now) forget(s,id,now)
    s.quarantine=s.quarantine.filter(q=>q.expires>now)
    return fn(s,now)
  })
}
export function withdraw(s,id,now) {
  validate(uuid,id)
  forget(s,id,now)
  return {id,state:'withdrawn'}
}
export function accept(s,raw,now) {
  function reject(reason) {
    const incident=randomUUID()
    s.quarantine.push({incident,reason,expires:now+7*day})
    s.quarantine=s.quarantine.slice(-100)
    return {incident,state:'rejected',reason}
  }
  if (typeof raw!=='string' || Buffer.byteLength(raw)>limit) return reject('size')
  let row
  try { row=checkContribution(JSON.parse(raw)) }
  catch { return reject('schema') }
  const id=row.id
  if (s.removed[id]) return reject('removed')
  const previous=s.records[id]
  if (previous && fingerprint(previous.row)!==fingerprint(row)) return reject('conflict')
  const record=s.records[id]??={row,receipt:randomUUID(),expires:now+30*day}
  return {id,state:'accepted',receipt:record.receipt,duplicate:!!previous,expires:record.expires}
}
export function ingest(dir,file) {
  const stat=lstatSync(file)
  if (!stat.isFile()) throw Error('Expected a regular contribution file')
  const raw=stat.size>limit?null:readFileSync(file,'utf8')
  return inbox(dir,(s,now)=>accept(s,raw,now))
}

const sum=(rows,key)=>rows.reduce((n,r)=>n+r.data[key],0)
const rate=(count,total)=>total?count/total:null
function scope(rows) {
  const linked=rows.filter(r=>r.project)
  return {linkedProjects:linked.length?new Set(linked.map(r=>r.project)).size:null,
    unlinked:rows.length-linked.length,evidence:rows.map(r=>r.id).sort()}
}
const priority=['correctness','compatibility','friction','opportunity','positive']
export function dashboard(s) {
  const rows=Object.values(s.records).map(r=>checkContribution(r.row)).sort((a,b)=>a.id.localeCompare(b.id))
  const groups=Map.groupBy(rows,r=>[r.synthetic?'synthetic':'field',r.version,r.complexity].join('/'))
  const cohorts=[],drafts=[]
  for (const key of [...groups.keys()].sort()) {
    const all=groups.get(key), stats=all.filter(r=>r.kind==='statistics')
    const attempts=sum(stats,'attempts'), successes=sum(stats,'successes')
    const totals=field=>Object.fromEntries([...new Set(stats.flatMap(r=>Object.keys(r.data[field])))].sort()
      .map(k=>[k,stats.reduce((n,r)=>n+(r.data[field][k]??0),0)]))
    const diagnostics={}
    for (const code of [...new Set(stats.flatMap(r=>Object.keys(r.data.diagnostics)))].sort()) {
      const pairs=stats.flatMap(r=>r.data.diagnostics[code]?[r.data.diagnostics[code]]:[])
      const total=k=>pairs.reduce((a,b)=>a+b[k],0)
      diagnostics[code]={affected:total('affected'),rate:rate(total('affected'),attempts),
        repeated:total('repeated'),nextSuccess:total('nextSuccess')}
    }
    cohorts.push({key,...scope(all),sessions:stats.length,attempts,successes,successRate:rate(successes,attempts),
      verify:sum(stats,'verify'),failedVerify:sum(stats,'failedVerify'),unclassified:sum(stats,'unclassified'),
      uncovered:sum(stats,'uncovered'),otherUncovered:sum(stats,'otherUncovered'),skipped:sum(stats,'skipped'),
      blocked:sum(stats,'blocked'),unmet:sum(stats,'unmet'),diagnostics,features:totals('features'),
      tools:totals('tools'),durations:totals('durations'),categories:totals('categories')})
    const signals=new Map()
    function add(row,signal,queue,n) {
      if (!n) return
      if (!signals.has(signal)) signals.set(signal,{rows:[],queue,count:0})
      const g=signals.get(signal)
      g.count+=n
      g.rows.push(row)
    }
    for (const row of all) {
      const d=row.data
      if (row.kind==='finding') {
        add(row,'reviewed/'+d.category+'/'+d.topic,queueFor(d.category),1)
        continue
      }
      for (const [name,n] of Object.entries(d.categories)) add(row,'reported/'+name,queueFor(name),n)
      for (const [code,m] of Object.entries(d.diagnostics)) add(row,'diagnostic/'+code,'friction',m.affected)
      add(row,'reported/unmet','correctness',d.unmet)
      add(row,'verification/uncovered','correctness',d.uncovered)
    }
    for (const [signal,g] of signals) {
      const evidence=scope(g.rows)
      const draft=fingerprint(key,signal,evidence.evidence)
      const last=s.reviews[draft]?.history.at(-1)
      const item={draft,key,signal,queue:g.queue,frequency:g.count,...evidence,
        state:last?.state??'draft',previous:last?.id??null,
        hypothesis:'Investigate '+signal+' on a controlled fixture before attributing cause.',
        acceptance:'Reproduce on a pin, compare the same inputs and preserve independent behavioural checks.'}
      drafts.push({...item,github:issuePreview(item)})
    }
  }
  drafts.sort((a,b)=>priority.indexOf(a.queue)-priority.indexOf(b.queue) ||
    (b.linkedProjects??0)-(a.linkedProjects??0) || b.frequency-a.frequency || a.draft.localeCompare(b.draft))
  return {schema:'cork.dashboard/1',cohorts,drafts,quarantine:s.quarantine.map(({incident,reason})=>({incident,reason}))}
}
function queueFor(category) {
  if (category==='compiler') return 'correctness'
  if (category==='host') return 'compatibility'
  if (category==='library' || category==='language') return 'opportunity'
  if (category==='positive' || category==='prevented') return 'positive'
  return 'friction'
}
export function decide(s,input,now) {
  const draft=dashboard(s).drafts.find(d=>d.draft===input.draft)
  if (!draft) throw Error('Unknown or superseded draft')
  const item=s.reviews[draft.draft]??={evidence:draft.evidence,history:[]}
  const action=assessDecision(s.owner,draft.draft,item.history,input)
  if (input.state==='proposed') {
    const p=input.proposal
    if (!p || assess(p.assessment).class!==input.change ||
        JSON.stringify([...p.evidence].sort())!==JSON.stringify(draft.evidence))
      throw Error('Expected assessed proposal with matching evidence')
  }
  const entry={...action,id:randomUUID(),at:now,simulation:true}
  item.history.push(entry)
  return entry
}

// Compare rates on equal complexity/cohort strata. Missing exposure is unknown.
// This is descriptive only. Different compiler builds may share package versions.
export function compareReleases(s,from,to) {
  const versions=dashboard(s).cohorts
  if (from===to || ![from,to].every(v=>versions.some(c=>c.key.split('/')[1]===v)))
    throw Error('Expected two distinct observed package versions')
  const comparisons=[]
  for (const a of versions) {
    const [cohort,version,complexity]=a.key.split('/')
    if (version!==from) continue
    const b=versions.find(c=>c.key===[cohort,to,complexity].join('/'))
    if (!b) continue
    const change=(x,y)=>x===null || y===null?null:y-x
    const codes=[...new Set([...Object.keys(a.diagnostics),...Object.keys(b.diagnostics)])].sort()
    const incidence=(c,key)=>rate(c.diagnostics[key]?.affected??0,c.attempts)
    comparisons.push({cohort,complexity,from:a.key,to:b.key,attempts:[a.attempts,b.attempts],
      successRateDelta:change(a.successRate,b.successRate),
      diagnosticRateDelta:Object.fromEntries(codes.map(k=>[k,change(incidence(a,k),incidence(b,k))])),
      evidence:[a.evidence,b.evidence]})
  }
  return {basis:'descriptive package-version rates, unmatched tasks',comparisons}
}
