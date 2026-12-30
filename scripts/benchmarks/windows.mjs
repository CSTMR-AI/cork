// Independent projections only. No global sort or state across page boundaries.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const [root,mode]=process.argv.slice(2)
const cases=[[1000,256],[1950,2048],[7000,4096]]
const modes=['js','rows','pages','chunks','small','wide']
if(mode) {
  const {createBatchWorker}=await import(pathToFileURL(join(root,'crk_worker.js')))
  const worker=mode==='js'?null:createBatchWorker('Volumes.js')
  try {
    if(worker) await (await worker.prepareRows('matching',[])).release()
    for(const [count,width] of cases) {
      const expected=Array.from({length:count},(_,i)=>i).filter(i=>i%3===0).map(BigInt)
      const pad='Ω'.repeat(width)
      function* records() {
        for(let id=0;id<count;id++) {
          const label=count===7000?'':'volume '+id
          yield {id,rank:id%257,body:(label||'untitled')+pad+(id%3?' oak':' InK')}
        }
      }
      function* lines() { for(const r of records()) yield JSON.stringify(r) }
      function* pages(size=64) {
        let page=[]
        for(const row of records()) {
          page.push(row)
          if(page.length===size) {yield JSON.stringify(page);page=[]}
        }
        if(page.length) yield JSON.stringify(page)
      }
      const start=performance.now()
      let result=[]
      if(mode==='js') {
        for(const page of pages()) for(const row of JSON.parse(page))
          if(row.body.toLowerCase().includes('ink')) result.push(BigInt(row.id))
      } else if(['small','wide','chunks'].includes(mode)) {
        const size={small:16,chunks:64,wide:256}[mode]
        for await(const ids of worker.chunks('matching',pages(size))) result.push(...ids)
      } else {
        const snap=mode==='rows'?await worker.prepareRows('matching',lines()):
          await worker.preparePages('matching',pages())
        try {result=await snap.run()} finally {await snap.release()}
      }
      const ms=performance.now()-start,peak=process.resourceUsage().maxRSS/1024
      assert.deepEqual(result,expected)
      console.log(JSON.stringify({count,width,ms,peak}))
    }
  } finally {await worker?.close()}
} else {
  assert.ok(root,'pass a trusted compiler checkout')
  const dir=mkdtempSync(join(tmpdir(),'cork-windows-'))
  try {
    writeFileSync(join(dir,'package.json'),'{"type":"module"}')
    const {build}=await import(pathToFileURL(resolve(root,'lang/compiler/build.mjs')))
    build(fileURLToPath(new URL('./Volumes.crk',import.meta.url)),{out:dir,batch:true})
    for(let i=0;i<12;i++) {
      for(const slot of i%2?modes.toReversed():modes) {
        const raw=execFileSync(process.execPath,[process.argv[1],dir,slot],{encoding:'utf8'})
        const runs=raw.trim().split('\n').map(line=>JSON.parse(line))
        assert.deepEqual(runs.map(r=>r.count),cases.map(c=>c[0]))
        console.log(JSON.stringify({synthetic:true,node:process.version,i,slot,runs}))
      }
      if(i%2) modes.push(modes.shift())
    }
  } finally {rmSync(dir,{recursive:true,force:true})}
}
