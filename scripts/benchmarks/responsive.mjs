// Run each mode and size in its own Node process. Never include a compiler in
// the measured process. Measure the longest callback gap during each operation.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setImmediate as tick} from 'node:timers/promises'
import {cases,source} from './gallery.mjs'
import {median} from './adoption-report.mjs'

// The fixture is trusted, stable JSON data. Break host serialization into
// chunks too, so it cannot hide one large synchronous pass before submission.
async function encode(rows) {
  const parts=[]
  for (let i=0;i<rows.length;i+=1000) {
    parts.push(JSON.stringify(rows.slice(i,i+1000)).slice(1,-1))
    await tick()
  }
  return '['+parts.join(',')+']'
}

async function isolated(create,{tiles,updated}) {
  const worker=create('Gallery.js')
  try {
    const original=await encode(tiles)
    const first=await worker.prepare('search',original)
    const blue=await first.run('["blue"]'), sky=await first.run('["sky"]')
    const next=await worker.prepare('search',await encode(updated))
    const changed=await next.run('["blue"]'), absent=await first.run('["absent"]')
    const amber=await next.run('["amber"]')
    await first.release()
    await next.release()
    const filter=await worker.prepare('filter_keys',original)
    const filtered=await filter.run('["sky"]')
    await filter.release()
    const rank=await worker.prepare('rank_keys',original)
    return [blue,sky,changed,absent,amber,filtered,await rank.run()]
  } finally { await worker.close() }
}

async function measure(out,n,mode) {
  const fixture=cases(false,n,0,true).mixed
  const load=file=>import(pathToFileURL(join(out,file)))
  const api=await load(mode==='worker'?'crk_worker.js':'Gallery.js')
  const times=[],gaps=[]
  for (let i=-1;i<3;i++) {
    await tick()
    const start=performance.now()
    let last=start,gap=0
    function sample() {
      const now=performance.now()
      gap=Math.max(gap,now-last)
      last=now
    }
    const timer=setInterval(sample,1)
    let result
    try {
      result=mode==='worker'?await isolated(api.createBatchWorker,fixture):fixture.run(api)
      const elapsed=performance.now()-start
      await tick()
      sample()
      if (i>=0) { times.push(elapsed); gaps.push(gap) }
    } finally { clearInterval(timer) }
    assert.deepEqual(result,fixture.expected)
  }
  return {times,gaps,peakMiB:process.resourceUsage().maxRSS/1024}
}

const [, ,out,size,mode]=process.argv
if (out) console.log(JSON.stringify(await measure(out,+size,mode)))
else {
  const {build}=await import('../../lang/compiler/build.mjs')
  const dir=mkdtempSync(join(tmpdir(),'cork-responsive-'))
  try {
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    build(source,{out:dir,batch:true})
    const file=fileURLToPath(import.meta.url)
    for (const n of [1000,10000,100000]) {
      const modes=['sync','worker'], trials={sync:[],worker:[]}
      for (let i=0;i<3;i++) {
        for (const key of modes) trials[key].push(JSON.parse(execFileSync(process.execPath,
          [file,dir,String(n),key],{encoding:'utf8'})))
        modes.reverse()
      }
      for (const [key,runs] of Object.entries(trials)) {
        const gaps=runs.flatMap(r=>r.gaps)
        console.log(JSON.stringify({synthetic:true,node:process.version,n,mode:key,
          ms:median(runs.flatMap(r=>r.times)),medianMaxGap:median(gaps),
          worstGap:Math.max(...gaps),peakMiB:median(runs.map(r=>r.peakMiB)),runs}))
      }
    }
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
