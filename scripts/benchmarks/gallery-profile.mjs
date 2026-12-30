// Separate from elapsed timing. Sample transient allocations, including GC'd
// objects, and CPU self hits for the same synthetic collection operations.
import {Session} from 'node:inspector/promises'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {source,cases} from './gallery.mjs'
import {build} from '../../lang/compiler/build.mjs'

async function profile(m,{run,expected}) {
  for (let i=0;i<4;i++) assert.deepEqual(run(m),expected)
  const session=new Session()
  session.connect()
  try {
    await session.post('Profiler.enable')
    await session.post('HeapProfiler.startSampling',{samplingInterval:32768,
      includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true})
    await session.post('Profiler.start')
    let value
    for (let i=0;i<12;i++) value=run(m)
    const cpu=await session.post('Profiler.stop')
    const heap=await session.post('HeapProfiler.stopSampling')
    assert.deepEqual(value,expected)
    const samples=new Map()
    function add({functionName:name},metric,n) {
      const row=samples.get(name) || {name:name||'(anonymous)',hits:0,bytes:0}
      row[metric]+=n
      samples.set(name,row)
    }
    function visit(node) {
      add(node.callFrame,'bytes',node.selfSize)
      for (const child of node.children) visit(child)
    }
    visit(heap.profile.head)
    for (const node of cpu.profile.nodes) add(node.callFrame,'hits',node.hitCount)
    const rows=[...samples.values()]
    return {estimatedAllocatedBytes:rows.reduce((n,r)=>n+r.bytes,0),rows:rows.sort((a,b)=>b.hits-a.hits)}
  } finally { session.disconnect() }
}

const root=mkdtempSync(join(tmpdir(),'cork-gallery-profile-'))
try {
  const fixtures=cases(false)
  const compiler=process.argv[2] ? (await import(pathToFileURL(resolve(process.argv[2],'lang/compiler/build.mjs')))).build : build
  const records=process.argv[3]==='--records'
  const {path}=compiler(records?fileURLToPath(new URL('./Dispatch.crk',import.meta.url)):source,{out:root,batch:true})
  const m=await import(pathToFileURL(path))
  const results={}
  if (records) {
    const input=Array.from({length:25000},(_,price)=>({price,available:price%2===0,title:'Ink 🌱 '+price}))
    const expected=input.map(r=>({...r,price:BigInt(r.price)}))
    results.bulk=await profile(m,{run:api=>api.Item.fromMany(input),expected})
  } else for (const name of ['filter','sort','search','repeated','prepared','normalise','highlight'])
    results[name]=await profile(m,fixtures[name])
  console.log(JSON.stringify({synthetic:true,node:process.version,results}))
} finally { rmSync(root,{recursive:true,force:true}) }
