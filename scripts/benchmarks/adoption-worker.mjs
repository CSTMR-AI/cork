import assert from 'node:assert/strict'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cases} from './gallery.mjs'

// Handwritten JS receives trusted, already shaped inputs. Return the same
// BigInt keys and scalar positions as Cork. Keep the oracle in gallery.mjs.
function select(rows,query) {
  const hits=[]
  for (const row of rows)
    if (row.visible && row.title.toLowerCase().indexOf(query)>=0) hits.push(row)
  return hits
}
const keys=rows=>rows.map(row=>BigInt(row.key))
const rank=(a,b)=>a.rank-b.rank
const normalise=value=>value.toLowerCase().normalize('NFC')
function search(rows,query) {
  return keys(select(rows,query).sort(rank))
}
function highlight(value,query) {
  const s=normalise(value), needle=normalise(query), i=s.indexOf(needle)
  if (i<0) return {position:-1n,marked:s}
  let position=0
  for (let j=0;j<i;j+=s.codePointAt(j)>65535?2:1) position++
  return {position:BigInt(position),marked:s.slice(0,i)+'['+needle+']'+s.slice(i+needle.length)}
}
const js={normalise,highlight,search,filter_keys:(rows,q)=>keys(select(rows,q)),
  rank_keys:rows=>keys(rows.toSorted(rank))}
function prepare(rows) {
  // Flat records containing only immutable scalar fields.
  const snapshot=rows.map(row=>({...row}))
  return q=>search(snapshot,q)
}

const [, ,root,kind,mode,size,trial]=process.argv
const scale=kind==='scale', gate=kind==='gate'
const audit=kind==='audit'
const suite=audit?cases(false,12000,0,true):scale?cases(false,+size,0,true):gate?cases(false,3000,600):cases(false)
async function load(name) {
  if (name==='js') return js
  const m=await import(pathToFileURL(join(root,name==='fresh'?'batch':name,'Gallery.js')))
  if (name==='fresh') return {$batch:{...m.$batch,search:(...args)=>m.$batch.search(...args)}}
  return m
}
const modes=scale?[mode]:audit||kind==='compare'?['js','previous','batch']:['js','default','batch']
const modules={}
// Reverse module loading independently of the balanced timed order.
const loading=(audit||kind==='compare') && process.argv[7]==='reverse' ? modes.toReversed() : modes
for (const name of loading) modules[name]=await load(name)
const results={}
for (const [label,{run,expected,count}] of Object.entries(suite)) {
  if (audit && !['filter','search','repeated','prepared'].includes(label)) continue
  if (scale!==(label==='mixed')) continue
  const times=Object.fromEntries(modes.map(name=>[name,[]]))
  const delay=[]
  for (let i=scale?-1:-4;i<(scale?3:gate?6:12);i++) {
    const order=modes.slice()
    if (audit ? (i+Number(trial))%2 : i%2) order.reverse()
    for (const name of order) {
      // Only prepared workloads pay for an owned JS snapshot.
      const api=name==='js' && ['prepared','mixed'].includes(label)
        ? {$batch:{search:Object.assign((rows,q)=>rows.map(r=>search(r,q)),{prepare}),
          rank_keys:rows=>rows.map(js.rank_keys),filter_keys:(rows,q)=>rows.map(r=>js.filter_keys(r,q))}}
        : modules[name]
      if (scale) await new Promise(resolve=>setImmediate(resolve))
      const pending=scale && new Promise(resolve=>setImmediate(()=>resolve(performance.now())))
      const start=performance.now()
      const value=run(api)
      const elapsed=performance.now()-start
      if (pending) {
        const blocked=(await pending)-start
        if (i>=0) delay.push(blocked)
      }
      assert.deepEqual(value,expected,label+' / '+name)
      if (i>=0) times[name].push(elapsed)
    }
    modes.push(modes.shift())
  }
  results[label]={count,times,delay}
}
if (audit) {
  // Measure conversion alone, check every resulting closure outside the
  // clock. A separate query-only trial removes all repeated conversion.
  const snapshot=name=>name==='js'?prepare(suite.mixed.tiles):modules[name].$batch.search.prepare(suite.mixed.tiles)
  const queries=Object.fromEntries(modes.map(name=>[name,snapshot(name)]))
  for(const phase of ['snapshot','queryOnly']) {
    const times=Object.fromEntries(modes.map(name=>[name,[]]))
    for(let i=-4;i<12;i++) {
      const order=modes.slice()
      if ((i+Number(trial))%2) order.reverse()
      for(const name of order) {
        const start=performance.now()
        const value=phase==='snapshot'?snapshot(name):queries[name]('blue')
        const elapsed=performance.now()-start
        assert.deepEqual(phase==='snapshot'?value('blue'):value,suite.search.expected)
        if(i>=0) times[name].push(elapsed)
      }
      modes.push(modes.shift())
    }
    results[phase]={times}
  }
}
console.log(JSON.stringify({kind,trial:+trial,mode,node:process.version,peakKiB:process.resourceUsage().maxRSS,results}))
