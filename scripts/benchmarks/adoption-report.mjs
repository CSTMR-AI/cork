import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// Conservative tripwires for the small local fixture, not latency targets.
// The JS ceilings also catch slowdowns shared by both compiler modes.
export const limits={
  filter:0.95,sort:0.75,search:0.90,repeated:0.90,prepared:0.75,normalise:1.25,highlight:1.15
}
export function median(values) {
  assert.ok(values.length && values.every(x=>Number.isFinite(x) && x>0),'invalid samples')
  const s=values.toSorted((a,b)=>a-b)
  return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2
}
function validate(trials) {
  assert.deepEqual(trials.map(t=>t.trial).sort(),[1,2,3])
}
export function report(trials) {
  const {kind,node}=trials[0]
  assert.ok(trials.every(t=>t.kind===kind && t.node===node))
  const results={}, failures=[]
  if (kind==='scale') {
    assert.equal(trials.length,36)
    for (const n of [1000,10000,100000]) {
      results[n]={}
      for (const mode of ['js','default','fresh','batch']) {
        const records=trials.filter(t=>t.mode===mode && t.results.mixed.count===n)
        validate(records)
        const mixed=records.map(t=>t.results.mixed)
        assert.ok(mixed.every(r=>r.times[mode].length===3 && r.delay.length===3))
        const peaks=records.map(t=>t.peakKiB/1024)
        const delays=mixed.flatMap(r=>r.delay)
        results[n][mode]={ms:median(mixed.flatMap(r=>r.times[mode])),delay:median(delays),
          worstDelay:Math.max(...delays),medianPeakMiB:median(peaks),maxPeakMiB:Math.max(...peaks)}
      }
    }
  } else {
    validate(trials)
    assert.ok(['timing','gate'].includes(kind))
    for (const [label,limit] of Object.entries(limits)) {
      const sets=trials.map(t=>t.results[label].times)
      const ms={}
      for (const name of ['js','default','batch']) {
        assert.ok(sets.every(t=>t[name].length===(kind==='gate'?6:12)))
        ms[name]=median(sets.flatMap(t=>t[name]))
      }
      results[label]={ms,defaultToJS:ms.default/ms.js,batchToJS:ms.batch/ms.js,batchToDefault:ms.batch/ms.default}
      if (kind==='gate') {
        const [ordinary,bulk]=label==='normalise' ? [10,7] : label==='highlight' ? [40,25] : [110,60]
        for (const [a,b,max] of [['batch','default',limit],['default','js',ordinary],['batch','js',bulk]]) {
          const breaches=sets.filter(t=>median(t[a])/median(t[b])>max).length
          if (ms[a]/ms[b]>max && breaches>=2)
            failures.push(label+' '+a+'/'+b+' exceeded '+max+' in '+breaches+' processes and pooled samples')
        }
      }
    }
  }
  return {node,kind,results,failures}
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const output=report(readFileSync(process.argv[2],'utf8').trim().split('\n').map(s=>JSON.parse(s)))
  console.log(JSON.stringify(output,null,2))
  if (output.failures.length) process.exitCode=1
}
