// Run from a trusted checkout. Optionally pass a second trusted checkout
// root to compare identical inputs against its compiler in the same process.
import {Session} from 'node:inspector/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync} from 'node:fs'
import assert from 'node:assert/strict'
import {build} from '../../lang/compiler/build.mjs'

const file=fileURLToPath(new URL('./Rows.crk',import.meta.url))
const root=mkdtempSync(join(tmpdir(),'cork-profile-'))
const rows=Array.from({length:25000},(_,i)=>({price:i+3,quantity:i%5}))
const expected=rows.map(({price,quantity})=>BigInt(price)*BigInt(quantity))
async function load(compiler,name) {
  const {path}=compiler(file,{out:join(root,name),batch:true})
  const api=await import(pathToFileURL(path))
  return ()=>api.$batch.total(rows)
}

async function sample(run) {
  const inspector=new Session()
  inspector.connect()
  try {
    await inspector.post('Profiler.enable')
    await inspector.post('Profiler.start')
    let values
    for (let i=0;i<45;i++) values=run()
    const {profile}=await inspector.post('Profiler.stop')
    assert.deepEqual(values,expected)
    const hits={conversion:0,registration:0,execution:0,gc:0,other:0}
    for (const {callFrame:{functionName:name,url},hitCount} of profile.nodes) {
      const bucket=name==='(garbage collector)'?'gc':name==='record'?'registration':
        ['own','shape','transfer','copyData','copy','scalar','snapshotRows','flatRecord','specializeType'].includes(name)?'conversion':
        url.endsWith('/Rows.js') || ['operation','enter','drive','binary','match','isDecimal','run.maxFrames.maxFrames'].includes(name)?'execution':'other'
      hits[bucket]+=hitCount
    }
    return hits
  } finally { inspector.disconnect() }
}

try {
  const runs={current:await load(build,'current')}
  if (process.argv[2]) {
    const baseline=await import(pathToFileURL(resolve(process.argv[2],'lang/compiler/build.mjs')))
    runs.baseline=await load(baseline.build,'baseline')
  }
  const names=Object.keys(runs)
  const ms=Object.fromEntries(names.map(k=>[k,[]]))
  for (let i=-4;i<12;i++) {
    for (const name of names) {
      const start=performance.now()
      const result=runs[name]()
      const elapsed=performance.now()-start
      assert.deepEqual(result,expected)
      if (i>=0) ms[name].push(elapsed)
    }
    names.reverse()
  }
  const cpuSelfSamples={}
  for (const name of names) cpuSelfSamples[name]=await sample(runs[name])
  console.log(JSON.stringify({synthetic:true,parity:true,node:process.version,rows:rows.length,ms,cpuSelfSamples}))
} finally { rmSync(root,{recursive:true,force:true}) }
