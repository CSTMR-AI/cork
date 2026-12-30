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
