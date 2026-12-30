// Cancellation rules that a clock would test badly: queue bounds, microtask
// windows, promise observers and who may close a producer.
// CORK_WORKER=FILE runs the same tests against another copy of worker.mjs.
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {stage} from './worker-faults/stage.mjs'

async function start(t) {
  const lib=stage(process.env.CORK_WORKER), {createBatchWorker}=await import(lib.url)
  const worker=createBatchWorker('fixture.js')
  t.after(async()=>{ await worker.close(); lib.remove() })
  await (await worker.prepareRows('sample',['1'])).release()
  return {worker,...lib}
}
const apis=['prepareRows','preparePages','chunks']
const data=['rows','append','chunk']
function ingest(worker,api,source,signal) {
  if (api!=='chunks') return worker[api]('sample',source,signal)
  return (async()=>{ for await (const part of worker.chunks('sample',source,'[]',signal)) void part })()
}
const unit=(api,value)=>api==='prepareRows'?JSON.stringify(value):JSON.stringify([value])
const turn=()=>new Promise(resolve=>setImmediate(resolve))

// Every message the worker has been sent and has not answered.
function watch(t) {
  const post=Worker.prototype.postMessage, emit=Worker.prototype.emit
  const queue=new Map(), most={data:0,all:0}, hooks={posted(){},replied(){}}
  Worker.prototype.postMessage=function(message,...rest) {
    queue.set(message.id,message.op)
    const waiting=[...queue.values()]
    most.all=Math.max(most.all,waiting.length)
    most.data=Math.max(most.data,waiting.filter(op=>data.includes(op)).length)
    Reflect.apply(post,this,[message,...rest])
    hooks.posted(message)
  }
  Worker.prototype.emit=function(name,message,...rest) {
    if (name==='message') queue.delete(message.id)
    const result=Reflect.apply(emit,this,[name,message,...rest])
    if (name==='message') hooks.replied(message)
    return result
  }
  t.after(()=>{ Worker.prototype.postMessage=post; Worker.prototype.emit=emit })
  return {queue,most,hooks}
}

for (const api of apis) for (const callers of [1,4])
  test(`${api}: ${callers} callers retrying against a busy worker queue at most one page each`,async t=>{
    const {worker,dir}=await start(t), {queue,most,hooks}=watch(t), gate=join(dir,'open')
    const first=new AbortController(), late=Error('deadline')
    hooks.posted=({op})=>{ if (data.includes(op)) queueMicrotask(()=>first.abort(late)) }
    await assert.rejects(ingest(worker,api,[unit(api,{gate})],first.signal),e=>e===late)
    // The worker cannot answer until the gate opens, so every rejection below
    // is also proof that an abort does not wait for it.
    hooks.posted=()=>{}
    await Promise.all(Array.from({length:callers},async()=>{
      for (let i=0;i<25;i++) {
        const retry=new AbortController(), reason=Error('deadline '+i)
        const call=assert.rejects(ingest(worker,api,[unit(api,i)],retry.signal),e=>e===reason)
        await turn()
        retry.abort(reason)
        await call
      }
    }))
    assert.ok([...queue.values()].some(op=>data.includes(op)),'the worker was not busy')
    t.diagnostic(`most data messages queued ${most.data}, most messages of any kind ${most.all}`)
    assert.ok(most.data<=callers,`${most.data} pages queued`)
    assert.ok(most.all<=2*callers+1,`${most.all} messages queued`)
    // A patient call made while abandoned work is still queued must get through.
    const patient=ingest(worker,api,[unit(api,7)])
    writeFileSync(gate,'')
    await patient
    const snapshot=await worker.prepareRows('sample',['5'])
    assert.deepEqual(await snapshot.run(),[5])
  })

test('chunks: an abandoned page does not outlive a closed worker or trap a waiting call',async t=>{
  const {worker,dir}=await start(t), {hooks}=watch(t), first=new AbortController()
  hooks.posted=()=>queueMicrotask(()=>first.abort())
  await assert.rejects(ingest(worker,'chunks',[unit('chunks',{gate:join(dir,'never')})],first.signal),{name:'AbortError'})
  hooks.posted=()=>{}
  const waiting=assert.rejects(ingest(worker,'chunks',['[1]']),/closed/)
  await turn()
  await worker.close()
  await waiting
})

for (const api of apis) {
  test(`${api}: a producer that reported its end is never closed`,async t=>{
    const {worker}=await start(t)
    for (const mode of ['pending last value','abort in the last done getter','async abort in the last done getter']) {
      const controller=new AbortController(), reason=Error('cancelled')
      let pulls=0, closes=0
      const last=mode==='pending last value'
        ?{done:true,get value(){ setImmediate(()=>controller.abort(reason)); return new Promise(()=>{}) }}
        :{get done(){ controller.abort(reason); return true }}
      const source={
        [mode.startsWith('async')?Symbol.asyncIterator:Symbol.iterator](){ return this },
        next(){ return pulls++?last:{done:false,value:unit(api,1)} },
        return(){ closes++; return {done:true} }
      }
      await assert.rejects(ingest(worker,api,source,controller.signal),e=>e===reason)
      await turn()
      assert.equal(closes,0,mode)
    }
  })
}

// Abort DEPTH microtasks after the worker's last reply. Returns the depths at
// which the abort came first and the caller was still told it had succeeded.
async function lateSuccesses(t,worker,op,call) {
  const {hooks}=watch(t), late=[]
  for (let depth=0;depth<12;depth++) {
    const controller=new AbortController(), reason=Error('cancelled')
    let settled=false, aborted=false, last
    hooks.posted=message=>{ if (message.op===op) last??=message.id }
    hooks.replied=message=>{
      if (message.id!==last) return
      let wait=Promise.resolve()
      for (let i=0;i<depth;i++) wait=wait.then(()=>{})
      void wait.then(()=>{ if (!settled) { aborted=true; controller.abort(reason) } })
    }
    const ok=await call(controller.signal).then(()=>settled=true,e=>{ settled=true; assert.equal(e,reason); return false })
    if (ok && aborted) late.push(depth)
  }
  return late
}
for (const api of ['prepareRows','preparePages'])
  test(`${api}: an abort before the caller hears of success always wins`,async t=>{
    const {worker}=await start(t)
    assert.deepEqual(await lateSuccesses(t,worker,'finish',signal=>ingest(worker,api,[unit(api,1)],signal)),[])
  })
test('chunks: an abort can miss a finished page by two microtasks at most',async t=>{
  const {worker}=await start(t)
  const late=await lateSuccesses(t,worker,'chunk',signal=>worker.chunks('sample',['[1]'],'[]',signal).next())
  assert.ok(late.length<=2,'depths '+late)
})

for (const api of ['prepareRows','preparePages'])
  test(`${api}: aborting or closing after success leaves a published snapshot alone`,async t=>{
    const {worker}=await start(t), {hooks}=watch(t), sent=[]
    hooks.posted=({op})=>sent.push(op)
    const controller=new AbortController()
    // The abort runs in the first reaction to the published promise.
    const snapshot=await ingest(worker,api,[unit(api,3)],controller.signal).then(s=>{ controller.abort(); return s })
    await turn()
    assert.ok(!sent.includes('release'))
    assert.deepEqual(await snapshot.run(),[3])
    let ended=false
    const polled=await ingest(worker,api,[unit(api,4)],{throwIfAborted(){ if (ended) throw Error('late poll') }}).then(s=>{ ended=true; return s })
    await turn()
    assert.deepEqual(await polled.run(),[4])
    // A listener that cannot be removed still hears the abort.
    const stuck=new AbortController()
    stuck.signal.removeEventListener=()=>{ throw Error('cannot remove') }
    const kept=await ingest(worker,api,[unit(api,6)],stuck.signal).then(s=>{ stuck.abort(); return s })
    await turn()
    assert.deepEqual(await kept.run(),[6])
  })

test('an asynchronous read costs one promise observer',t=>{
  const lib=stage(process.env.CORK_WORKER)
  t.after(lib.remove)
  // The worker module captures Promise.prototype.then when it loads.
  const [few,many]=JSON.parse(execFileSync(process.execPath,['--input-type=module','--eval',`
    const then=Promise.prototype.then
    let calls=0
    Promise.prototype.then=function(...args) { calls++; return Reflect.apply(then,this,args) }
    const {createBatchWorker}=await import(${JSON.stringify(lib.url)})
    const worker=createBatchWorker('fixture.js'), counts=[]
    for (const size of [128,1280]) {
      calls=0
      await worker.prepareRows('sample',(async function*() { for (let i=0;i<size;i++) yield '1' })(),new AbortController().signal)
      counts.push(calls)
    }
    console.log(JSON.stringify(counts))
    await worker.close()
  `],{encoding:'utf8',timeout:20000}))
  // Nine more groups of 128, each with a few observers of its own.
  assert.ok(many-few<=1152+9*8,`${((many-few)/1152).toFixed(2)} observers per read`)
})

test('late rejections stay observed where a read has only one observer',t=>{
  const lib=stage(process.env.CORK_WORKER)
  t.after(lib.remove)
  execFileSync(process.execPath,['--unhandled-rejections=strict','--input-type=module','--eval',`
    import assert from 'node:assert/strict'
    import {createBatchWorker} from ${JSON.stringify(lib.url)}
    const worker=createBatchWorker('fixture.js')
    const turn=()=>new Promise(resolve=>setImmediate(resolve))
    class Odd extends Promise { then() {} }
    const odd=(abort)=>{ const p=new Odd((_,reject)=>setImmediate(()=>reject(Error('odd read')))); abort?.(); return p }
    const getter=abort=>{
      const p=Promise.reject(Error('late read'))
      let reads=0
      Object.defineProperty(p,'constructor',{get(){ if (!reads++) abort(); return Promise }})
      return p
    }
    const reads={
      'abort inside next':abort=>{ abort(); return Promise.reject(Error('late read')) },
      'step abandoned with a rejected value':abort=>{ abort(); return Promise.resolve({done:false,value:Promise.reject(Error('late value'))}) },
      'step delivered after the abort':abort=>new Promise(resolve=>setImmediate(()=>{ abort(); setImmediate(()=>resolve({done:false,value:Promise.reject(Error('late value'))})) })),
      'rejection after the abort':abort=>new Promise((_,reject)=>setImmediate(()=>{ abort(); setImmediate(()=>reject(Error('late read')))})),
      'subclass that never subscribes':abort=>{ setImmediate(abort); return odd() },
      'subclass abandoned at once':abort=>odd(abort),
      'constructor getter that aborts':getter,
    }
    for (const [name,read] of Object.entries(reads)) for (const api of ['prepareRows','preparePages','chunks']) {
      const controller=new AbortController(), reason=Error('cancelled')
      const source={[Symbol.asyncIterator](){ return this },next(){ return read(()=>controller.abort(reason)) },return(){ return {done:true} }}
      const call=api==='chunks'?worker.chunks('sample',source,'[]',controller.signal).next():worker[api]('sample',source,controller.signal)
      await assert.rejects(call,e=>e===reason,name)
      await turn(); await turn(); await turn()
    }
    await worker.close()
  `],{encoding:'utf8',timeout:20000,stdio:'pipe'})
})
