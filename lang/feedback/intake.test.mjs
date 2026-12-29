import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {portable} from './store.mjs'
import {reduceBundle} from './contribution.mjs'
import {compareReleases,initInbox,inbox,accept,dashboard,day,withdraw,decide} from './intake.mjs'
import {summarize} from '../verify/summary.mjs'

const hidden='7'.repeat(64)
function sample() {
  const identity={session:randomUUID(),project:hidden,agent:hidden,task:hidden,compiler:hidden,
    synthetic:true,version:'0.1.0-preview.3',node:'v24.19.0',platform:'linux',complexity:'medium'}
  const run={...identity,kind:'observed',via:'cli',operation:'check',target:hidden,
    status:1,ms:143,diagnostics:[{code:'MISSING_SIGNATURE',hint:true,edit:false}]}
  const groups=summarize([]).groups
  groups.other.uncovered=1
  return portable([
    {...run,id:randomUUID(),at:1,usage:{lines:9,snapshot:hidden,features:['Dict']}},
    {...run,id:randomUUID(),at:2,status:0,diagnostics:[]},
    {...run,id:randomUUID(),at:3,status:0,operation:'verify',diagnostics:[],
      checks:{passed:1,blocked:0,skipped:2,builtinPassed:5,byOrigin:groups}},
    {...identity,id:randomUUID(),at:4,kind:'reported',finding:{category:'positive',observed:'private example',topic:hidden}}
  ],true)
}
function box(t) {
  const dir=mkdtempSync(join(tmpdir(),'research-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  initInbox(dir,'owner')
  return dir
}
test('statistics discard all identifiers, prose, exact times and local tags, preserve uncovered warnings',()=>{
  const data=sample()
  const row=reduceBundle(data,randomUUID())
  const raw=JSON.stringify(row)
  for (const token of ['private',hidden,'143,',...data.events.flatMap(e=>[e.id,e.session])])
    assert(!raw.includes(token))
  assert.equal(row.data.categories.positive,1)
  assert.equal(row.data.uncovered,1)
  assert.equal(row.data.otherUncovered,1)
  assert.equal(row.data.diagnostics.MISSING_SIGNATURE.nextSuccess,1)
  const detail=reduceBundle(data,randomUUID(),null,{event:data.events[3].id,topic:'library'})
  assert.equal(detail.data.topic,'library')
  assert(!JSON.stringify(detail).includes('private'))
  data.events[0].session=randomUUID()
  assert.throws(()=>reduceBundle(data,randomUUID()))
})
test('intake rejects unknowns, corruption, oversized input and conflicts without storing raw content',t=>{
  const dir=box(t)
  const row=reduceBundle(sample(),randomUUID())
  const raw=JSON.stringify(row)
  const put=str=>inbox(dir,(s,now)=>accept(s,str,now))
  const {receipt}=put(raw)
  assert.equal(put(raw).receipt,receipt)
  for (const str of ['private','x'.repeat(16385),JSON.stringify({...row,private:true}),
    JSON.stringify({...row,version:'private'}),JSON.stringify({...row,complexity:'high'}),
    JSON.stringify({...row,schema:'future'}),JSON.stringify({...row,data:{...row.data,attempts:0}})])
    assert.equal(put(str).state,'rejected')
  assert(!readFileSync(join(dir,'receiver.json'),'utf8').includes('private'))
  assert.equal(inbox(dir,dashboard).quarantine.length,7)
  inbox(dir,(s,now)=>withdraw(s,row.id,now))
  assert.equal(put(raw).reason,'removed')
  assert.deepEqual(inbox(dir,dashboard).drafts,[])
})
test('two linked projects, one unlinked and separate cohorts preserve provenance and expiry',t=>{
  const dir=box(t), a=randomUUID(), b=randomUUID()
  const put=(project,synthetic=true)=>{
    const row=reduceBundle(sample(),randomUUID(),project)
    inbox(dir,(s,now)=>accept(s,JSON.stringify({...row,synthetic}),now))
    return row.id
  }
  const id=put(a)
  put(a); put(b); put(undefined); put(a,false)
  const result=inbox(dir,dashboard)
  assert.deepEqual(result,inbox(dir,dashboard))
  assert.equal(result.cohorts.length,2)
  const group=result.cohorts.find(g=>g.key.startsWith('synthetic'))
  assert.deepEqual([group.linkedProjects,group.unlinked,group.sessions,group.successRate],[2,1,4,0.5])
  const d=result.drafts.find(x=>x.evidence.includes(id))
  const action={draft:d.draft,reviewer:'owner',author:'bot',state:'investigating',change:'A',reason:'reproduce'}
  inbox(dir,(s,now)=>decide(s,action,now))
  put(b)
  assert.throws(()=>inbox(dir,(s,now)=>decide(s,action,now)),/superseded/)
  assert.deepEqual(inbox(dir,dashboard,Date.now()+31*day).cohorts,[])
})

test('release deltas use matching cohort and complexity with real denominators',t=>{
  const dir=box(t)
  for (const version of ['0.1.0-preview.2','0.1.0-preview.3']) {
    const row=reduceBundle(sample(),randomUUID())
    if (version.endsWith('3')) {
      row.data.diagnostics={}
      row.data.successes=2
    }
    inbox(dir,(s,now)=>accept(s,JSON.stringify({...row,version}),now))
  }
  const {comparisons:[pair]}=inbox(dir,s=>compareReleases(s,'0.1.0-preview.2','0.1.0-preview.3'))
  assert.equal(pair.successRateDelta,0.5)
  assert.equal(pair.diagnosticRateDelta.MISSING_SIGNATURE,-0.5)
})

test('removing a receipt erases associated review history and rejects old retries',t=>{
  const dir=box(t)
  const row=reduceBundle(sample(),randomUUID())
  const raw=JSON.stringify(row)
  inbox(dir,(s,now)=>accept(s,raw,now))
  const draft=inbox(dir,dashboard).drafts[0].draft
  inbox(dir,(s,now)=>decide(s,{draft,reviewer:'owner',author:'bot',state:'investigating',change:'A',reason:'evidence'},now))
  inbox(dir,(s,now)=>withdraw(s,row.id,now))
  assert.deepEqual(inbox(dir,s=>s.reviews),{})
  assert.equal(inbox(dir,(s,now)=>accept(s,raw,now)).reason,'removed')
})

test('triage suggests bounded experiments and keeps positive patterns separate',t=>{
  const dir=box(t)
  const data=sample()
  for (const topic of ['extra-event','identity','units','unicode','timing']) {
    const row=reduceBundle(data,randomUUID(),null,{event:data.events[3].id,topic})
    inbox(dir,(s,now)=>accept(s,JSON.stringify(row),now))
  }
  const {drafts}=inbox(dir,dashboard)
  assert.equal(drafts.length,5)
  assert(drafts.every(d=>d.basis==='recommendation' && d.state==='draft' && d.queue==='positive'))
  assert.match(drafts.find(d=>d.signal.endsWith('/identity')).acceptance,/identity/)
})
