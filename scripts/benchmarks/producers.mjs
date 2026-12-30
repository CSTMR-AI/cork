// Fresh process per arm. Keep instrumentation outside the timing sample.
import assert from 'node:assert/strict'
import {createHook} from 'node:async_hooks'
import {getEventListeners} from 'node:events'
import {Worker} from 'node:worker_threads'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

async function measure(dir,profile) {
  const {createBatchWorker}=await import(pathToFileURL(join(dir,'crk_worker.js')))
  const worker=createBatchWorker('Volumes.js')
  const post=Worker.prototype.postMessage
  let promises=0,groups=0,postMs=0
  const hook=createHook({init(_,kind){if(kind==='PROMISE') promises++}})
  if(profile) Worker.prototype.postMessage=function(msg,...args) {
    if(msg.op!=='rows') return post.call(this,msg,...args)
    groups++
    const start=performance.now()
    const result=post.call(this,msg,...args)
    postMs+=performance.now()-start
    return result
  }
  const results=[]
  try {
    const empty=await worker.prepareRows('identifiers',[])
    await empty.release()
    for(const width of [64,1024,16384]) {
      const count=width===16384?1024:8192
      const pad='x'.repeat(width)
      const lines=Array.from({length:count},(_,id)=>JSON.stringify({id,rank:id%257,body:pad+id}))
      const expected=lines.map((_,i)=>BigInt(i))
      for(const mode of ['sync','async','delayed']) {
        const {signal}=new AbortController()
        let listeners=0
        async function* source() {
          for(let i=0;i<count;i++) {
            if(profile && i===1) listeners=getEventListeners(signal,'abort').length
            if(mode==='delayed' && i%128===0) await delay(1)
            yield lines[i]
          }
        }
        promises=groups=postMs=0
        if(profile) hook.enable()
        const start=performance.now()
        const snapshot=await worker.prepareRows('identifiers',mode==='sync'?lines:source(),signal)
        const ms=performance.now()-start
        hook.disable()
        assert.equal(getEventListeners(signal,'abort').length,0)
        try {assert.deepEqual(await snapshot.run(),expected)}
        finally {await snapshot.release()}
        results.push({width,count,mode,...(profile?{promises,groups,postMs,listeners}:{ms})})
      }
    }
    return results
  } finally {
    hook.disable()
    Worker.prototype.postMessage=post
    await worker.close()
  }
}

const [base,child]=process.argv.slice(2)
if(child) console.log(JSON.stringify(await measure(base,child==='profile')))
else {
  assert.ok(base,'pass trusted previous checkout')
  const root=mkdtempSync(join(tmpdir(),'cork-producers-'))
  try {
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    const slots=['previous','current','copy']
    for(const slot of slots) {
      const {build}=await import(pathToFileURL(resolve(slot==='previous'?base:'.','lang/compiler/build.mjs')))
      build(fileURLToPath(new URL('./Volumes.crk',import.meta.url)),{out:join(root,slot),batch:true})
    }
    for(let i=0;i<=6;i++) {
      const run=i===6?'profile':'time'
      for(const slot of i%2?slots.toReversed():slots) {
        const results=JSON.parse(execFileSync(process.execPath,[process.argv[1],join(root,slot),run],{encoding:'utf8'}))
        console.log(JSON.stringify({synthetic:true,node:process.version,i,slot,run,results}))
      }
      if(i%2) slots.push(slots.shift())
    }
  } finally {rmSync(root,{recursive:true,force:true})}
}
