import {test} from 'node:test'
import assert from 'node:assert/strict'
import {report,limits,median} from './adoption-report.mjs'

const samples=value=>Array(6).fill(value)
function data() {
  return [1,2,3].map(trial=>({trial,kind:'gate',node:process.version,
    results:Object.fromEntries(Object.keys(limits).map(k=>[k,{times:{
      js:samples(1),default:samples(10),batch:samples(5)
    }}]))}))
}

test('median and performance guard tolerate isolated spikes',()=>{
  assert.equal(median([100,2,3,1]),2.5)
  const trials=data()
  trials[0].results.search.times.batch.fill(100)
  trials[1].results.search.times.batch[3]=200
  assert.deepEqual(report(trials).failures,[])
})
test('persistent regression and simultaneous slowdowns trip the guard',()=>{
  const trials=data()
  for (const t of trials.slice(1)) {
    t.results.sort.times.batch.fill(15)
    t.results.search.times.default.fill(120)
    t.results.search.times.batch.fill(70)
  }
  const failures=report(trials).failures
  assert.equal(failures.length,3)
  for (const key of ['sort batch/default','search batch/js','search default/js'])
    assert.ok(failures.some(f=>f.startsWith(key)))
})
test('missing processes, invalid durations and incomplete rounds fail closed',()=>{
  assert.throws(()=>report(data().slice(1)))
  assert.throws(()=>median([NaN]))
  const trials=data()
  trials[2].results.filter.times.js.pop()
  assert.throws(()=>report(trials))
})

import {classify} from './reliability.mjs'

test('search confirmation requires repeated, balanced effects beyond same-build noise',()=>{
  function audit(a,b,noise=1) {
    const rows=[]
    for(const block of [0,1]) for(const arm of ['candidate','control']) for(let id=0;id<4;id++) {
      const ratio=arm==='control'?noise:block?b:a
      const times={js:Array(12).fill(1),previous:Array(12).fill(10),batch:Array(12).fill(10*ratio)}
      rows.push({id,block,arm,order:id%2?'reverse':'forward',results:{search:{times}}})
    }
    return rows
  }
  const decision=rows=>classify(rows,'search').status
  assert.equal(decision(audit(1,1)),'no sustained slowdown')
  assert.equal(decision(audit(1.2,1.15)),'confirmed')
  assert.equal(decision(audit(1.2,1.01)),'inconclusive')
  assert.equal(decision(audit(1.2,1.15,1.22)),'inconclusive')
  assert.equal(decision(audit(1.2,1.15,.8)),'inconclusive')
  assert.throws(()=>decision(audit(1,1).slice(1)))
  const bad=audit(1,1)
  bad[0].order='reverse'
  assert.throws(()=>decision(bad))
  bad[0].order='forward'
  bad[1].results.search.times.js[2]=NaN
  assert.throws(()=>decision(bad))
})

import {assess,exceedsBudget} from './confirm.mjs'
test('worker and Archive confirmation need two complete blocks beyond same-build spread',()=>{
  const rows=Array.from({length:12},(_,i)=>({
    block:Number(i>=6),round:i%6,kind:'worker',
    previous:{gap:Array(24).fill(1),peak:[100]},
    current:{gap:Array(24).fill(1.3),peak:[120]},
    copy:{gap:Array(24).fill(i>=6?1.3:1),peak:[i>=6?120:100]}
  }))
  for(const metric of ['gap','peak']) assert.equal(assess(rows,metric).status,'confirmed')
  for(const row of rows.slice(6)) row.copy.gap.fill(2)
  assert.equal(assess(rows,'gap').status,'inconclusive')
  assert.throws(()=>assess(rows.slice(1),'peak'))
  rows[0].previous.gap.pop()
  assert.throws(()=>assess(rows,'gap'))
})

test('Archive confirmation retains separate elapsed and peak decisions',()=>{
  const rows=Array.from({length:12},(_,i)=>({
    block:Number(i>=6),round:i%6,kind:'global',
    previous:{ms:[10],peak:[100]},current:{ms:[12],peak:[101]},
    copy:{ms:[i>=6?12:10],peak:[i>=6?101:100]}
  }))
  assert.equal(assess(rows,'ms').status,'confirmed')
  assert.equal(assess(rows,'peak').status,'no sustained slowdown')
  rows[7].current.peak=[NaN]
  assert.throws(()=>assess(rows,'peak'))
})

test('absolute stress and Archive budgets include the candidate copy even on noisy runs',()=>{
  for(const kind of ['global','chunks','rows','asyncRows','unicode','negative','large','ties']) {
    const row={kind,block:0,current:{peak:[256]},copy:{peak:[257]}}
    assert.equal(exceedsBudget([row]),false)
    assert.equal(exceedsBudget([{...row,block:1}]),true)
    assert.equal(exceedsBudget([{...row,current:{peak:[256.01]}}]),true)
  }
})

import {overlap} from './intervals.mjs'
test('heartbeat attribution clips partial requests and rejects overlapping messages',()=>{
  const requests=[[1,2,4,6,7],[8,9,10,13,14]]
  assert.deepEqual(overlap(3,8,requests),{transfer:1,worker:2,delivery:3,reconstruction:1})
  assert.deepEqual(overlap(15,1,requests),{transfer:0,worker:0,delivery:0,reconstruction:0})
  assert.throws(()=>overlap(1,2,requests.toReversed()),/chronology/)
  assert.throws(()=>overlap(1,2,[[1,2,3,4,NaN]]),/chronology/)
  assert.throws(()=>overlap(1,2,[[1]]),/five/)
})
