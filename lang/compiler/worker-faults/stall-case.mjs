// One case in one process: node --expose-gc stall-case.mjs NAME
// Nothing here waits for a worker reply unless the case releases it, so every
// result was reached while the worker had still not answered.
import {Worker} from 'node:worker_threads'
import {setTimeout as sleep} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {stage} from './stage.mjs'

const apis=['prepareRows','preparePages','chunks']
const turn=()=>new Promise(resolve=>setImmediate(resolve))
const HUNG=Symbol('hung')
async function within(promise,ms=2000) {
  let timer
  const slow=new Promise(resolve=>{ timer=setTimeout(resolve,ms,HUNG) })
  const result=await Promise.race([promise,slow])
  clearTimeout(timer)
  assert.notEqual(result,HUNG,'call hung')
  return result
}
const settle=promise=>within(promise.then(value=>({value}),error=>({error})))
async function rejects(promise,reason) {
  const result=await settle(promise)
  assert.ok('error' in result,'call resolved instead of rejecting')
  if (reason instanceof RegExp) assert.match(String(result.error?.message),reason)
  else assert.equal(result.error,reason,'wrong reason: '+result.error)
}
const line=(api,i=1)=>api==='prepareRows'?String(i):`[${i}]`
function ingest(worker,api,source,signal) {
  if (api!=='chunks') return worker[api]('sample',source,signal)
  return (async()=>{ for await (const part of worker.chunks('sample',source,'[]',signal)) void part })()
}

// Withhold replies from the host while `stuck` is true. The thread itself works.
const posted=[], held=[]
let stuck=false, onPost=()=>{}
const post=Worker.prototype.postMessage, emit=Worker.prototype.emit
Worker.prototype.postMessage=function(message,...rest) {
  posted.push(message.op)
  const result=Reflect.apply(post,this,[message,...rest])
  onPost(message)
  return result
}
Worker.prototype.emit=function(name,...rest) {
  if (name!=='message' || !stuck) return Reflect.apply(emit,this,[name,...rest])
  held.push([this,rest])
  return true
}
function answer() {
  stuck=false
  for (const [thread,rest] of held.splice(0)) Reflect.apply(emit,thread,['message',...rest])
}
const usable=async worker=>{
  const snapshot=await within(worker.prepareRows('sample',['5']))
  assert.deepEqual(await within(snapshot.run()),[5])
  await snapshot.release()
}
// Leave one request unanswered, with its caller gone.
async function block(worker,api='prepareRows') {
  const first=new AbortController(), reason=Error('first')
  stuck=true
  const call=rejects(ingest(worker,api,[line(api)],first.signal),reason)
  for (let i=0;i<20 && !posted.length;i++) await turn()
  assert.equal(posted.length,1)
  first.abort(reason)
  await call
}
async function collected(refs) {
  for (let i=0;i<6;i++) { await turn(); globalThis.gc() }
  return refs.filter(ref=>ref.deref()===undefined).length
}

export const cases={}
for (const api of apis) {
  cases[`${api}: 100 calls aborted in the turn that made them post one message at most`]=async worker=>{
    stuck=true
    const calls=[]
    for (let i=0;i<100;i++) {
      const controller=new AbortController(), reason=Error('deadline '+i)
      calls.push(rejects(ingest(worker,api,[line(api,i)],controller.signal),reason))
      controller.abort(reason)
    }
    await Promise.all(calls)
    assert.ok(posted.length<=1,`${posted.length} messages posted`)
    answer()
    await usable(worker)
  }
  cases[`${api}: a retry made in the same turn as the abort of a sent page waits`]=async worker=>{
    const first=new AbortController(), reason=Error('first')
    let sent=0
    onPost=({op})=>{ if (['rows','append','chunk'].includes(op) && !sent++) { stuck=true; setImmediate(go) } }
    const retries=[]
    let before
    function go() {
      first.abort(reason)
      before=posted.length
      for (let i=0;i<100;i++) {
        const controller=new AbortController(), late=Error('retry '+i)
        retries.push(rejects(ingest(worker,api,[line(api,i)],controller.signal),late))
        controller.abort(late)
      }
      assert.equal(posted.length,before)
    }
    await rejects(ingest(worker,api,[line(api)],first.signal),reason)
    await Promise.all(retries)
    // The first call releases its unfinished snapshot. Nothing else may be sent.
    assert.ok(posted.length<=before+1,`${posted.length-before} messages behind the page`)
    answer()
    await usable(worker)
  }
  cases[`${api}: cancelled retries free their input while the worker is silent`]=async worker=>{
    await block(worker)
    const inputs=[]
    for (let i=0;i<100;i++) await (async()=>{
      const controller=new AbortController(), reason=Error('retry '+i)
      const source=[line(api,i)]
      inputs.push(new WeakRef(source))
      const call=rejects(ingest(worker,api,source,controller.signal),reason)
      await turn()
      controller.abort(reason)
      await call
    })()
    const freed=await collected(inputs)
    assert.equal(posted.length,1)
    assert.ok(freed>=99,`${100-freed} of 100 inputs still reachable`)
    answer()
    await usable(worker)
  }
  cases[`${api}: the call that is stuck frees its own input when it is aborted`]=async worker=>{
    const inputs=[]
    await (async()=>{
      const controller=new AbortController(), reason=Error('first'), source=[line(api)]
      inputs.push(new WeakRef(source))
      stuck=true
      const call=rejects(ingest(worker,api,source,controller.signal),reason)
      for (let i=0;i<20 && !posted.length;i++) await turn()
      controller.abort(reason)
      await call
    })()
    assert.equal(await collected(inputs),1,'input still reachable')
    answer()
    await usable(worker)
  }
  cases[`${api}: a producer promise that never settles does not keep cancelled calls alive`]=async worker=>{
    const shared=new Promise(()=>{}), inputs=[]
    for (let i=0;i<20;i++) await (async()=>{
      const controller=new AbortController(), reason=Error('retry '+i)
      const source={[Symbol.asyncIterator](){ return this },next(){ setImmediate(()=>controller.abort(reason)); return shared }}
      inputs.push(new WeakRef(source))
      await rejects(ingest(worker,api,source,controller.signal),reason)
    })()
    const freed=await collected(inputs)
    assert.ok(freed>=19,`${20-freed} of 20 producers still reachable`)
    await usable(worker)
  }
  cases[`${api}: a step whose then changes between reads cannot trap the call`]=async worker=>{
    for (const how of ['nothing','abort','close']) {
      const controller=new AbortController(), reason=Error('cancelled')
      let reads=0, closes=0, pulls=0
      const source={
        [Symbol.asyncIterator](){ return this },
        next() {
          if (pulls++) return {done:true}
          return {done:false,value:line(api),get then(){ return reads++?()=>{}:undefined }}
        },
        return(){ closes++; return {} }
      }
      const call=ingest(worker,api,source,controller.signal)
      if (how==='abort') setTimeout(()=>controller.abort(reason),30)
      if (how==='close') setTimeout(()=>worker.close(),30)
      const result=await settle(call)
      assert.equal(reads,1,`${how}: then was read ${reads} times`)
      // On a loaded machine the cancellation can come before the end.
      if (how==='abort' && 'error' in result) assert.equal(result.error,reason)
      else if (how==='close' && 'error' in result) assert.match(result.error.message,/closed/)
      else {
        assert.ok('value' in result,String(result.error))
        assert.equal(closes,0)
      }
    }
  }
  cases[`${api}: a changing then on a synchronous value cannot trap the call`]=async worker=>{
    let reads=0
    const value={get then(){ return reads++?()=>{}:undefined }}
    await rejects(ingest(worker,api,[value],new AbortController().signal),/expected (JSON record text|string inputs)/)
    assert.equal(reads,1)
    await usable(worker)
  }
  cases[`${api}: a retry from a cleanup callback waits behind the abandoned request`]=async worker=>{
    const first=new AbortController(), reason=Error('first')
    const retry=new AbortController(), late=Error('retry')
    let during, call, before
    const source={
      [Symbol.iterator](){ return this },
      next(){ return {done:false,value:line(api)} },
      // The abort runs this inside its own event, before any promise reaction.
      return() {
        before=posted.length
        call=rejects(ingest(worker,api,[line(api)],retry.signal),late)
        during=posted.length-before
        return {}
      }
    }
    onPost=({op})=>{ if (['rows','append','chunk'].includes(op)) { onPost=()=>{}; stuck=true; setImmediate(()=>first.abort(reason)) } }
    await rejects(ingest(worker,api,source,first.signal),reason)
    assert.equal(during,0)
    await turn()
    retry.abort(late)
    await call
    assert.ok(posted.length<=before+1,'the retry was sent')
    answer()
    await usable(worker)
  }
  cases[`${api}: close() ends a call that waits behind an abandoned request`]=async worker=>{
    await block(worker)
    const waiting=rejects(ingest(worker,api,[line(api)]),/closed/)
    await turn()
    await within(worker.close())
    await waiting
    await rejects(ingest(worker,api,[line(api)]),/closed/)
    assert.equal(posted.length,1)
  }
  cases[`${api}: calls made while close() is running fail and send nothing`]=async worker=>{
    let nested, before
    const source={
      [Symbol.iterator](){ return this },
      next(){ return {done:false,value:line(api)} },
      return() {
        before=posted.length
        nested=[rejects(ingest(worker,api,[line(api)]),/closed/),worker.close()]
        return {}
      }
    }
    onPost=({op})=>{ if (['rows','append','chunk'].includes(op) && !stuck) { stuck=true; setImmediate(()=>worker.close()) } }
    await rejects(ingest(worker,api,source),/closed/)
    await within(Promise.all(nested))
    assert.equal(posted.length,before)
  }
  cases[`${api}: an abort before the wake-up of a waiting call still wins`]=async worker=>{
    await block(worker)
    const second=new AbortController(), third=new AbortController(), a=Error('second'), b=Error('third')
    // The second call wakes first, sends, and is abandoned at once. The third is
    // aborted after its own wake-up and must not go back to sleep.
    const calls=[rejects(ingest(worker,api,[line(api)],second.signal),a),rejects(ingest(worker,api,[line(api)],third.signal),b)]
    await turn()
    let hit=false
    onPost=({op})=>{ if (op==='release') return; hit=true; onPost=()=>{}; stuck=true; third.abort(b); second.abort(a) }
    answer()
    await Promise.all(calls)
    assert.ok(hit)
    answer()
    await usable(worker)
  }
}

// Two jobs share a signal and a worker. Whatever happened first is the reason
// for both, even when one job's cleanup starts the other kind of cancellation.
for (const api of apis) for (const first of ['close','abort'])
  cases[`${api}: ${first} stays the reason when a cleanup callback does the other`]=async worker=>{
    const controller=new AbortController(), reason=Error('aborted')
    const expected=first==='close'?/closed/:reason
    const source=()=>({
      [Symbol.iterator](){ return this },
      next(){ return {done:false,value:line(api)} },
      return(){ if (first==='close') controller.abort(reason); else void worker.close(); return {} }
    })
    let data=0
    onPost=({op})=>{
      if (!['rows','append','chunk'].includes(op) || ++data!==2) return
      stuck=true
      setImmediate(()=>first==='close'?void worker.close():controller.abort(reason))
    }
    await Promise.all([1,2].map(()=>rejects(ingest(worker,api,source(),controller.signal),expected)))
  }
cases['an abort listener that closes the worker does not hide the abort']=async worker=>{
  const controller=new AbortController(), reason=Error('aborted')
  controller.signal.addEventListener('abort',()=>worker.close())
  const never={[Symbol.asyncIterator](){ return this },next(){ return new Promise(()=>{}) }}
  const call=rejects(worker.prepareRows('sample',never,controller.signal),reason)
  await sleep(20)
  controller.abort(reason)
  await call
}
for (const others of [0,3]) cases[`retries from an abort listener that runs before Cork's own stay bounded, ${others} other calls`]=async worker=>{
  stuck=true
  const calls=[], patient=[]
  let left=100
  const start=()=>{
    if (!left--) return
    const controller=new AbortController(), reason=Error('deadline')
    controller.signal.addEventListener('abort',start)
    calls.push(rejects(worker.prepareRows('sample',['1'],controller.signal),reason))
    // Other callers' requests must not hide this one for more than one retry.
    if (left===99) for (let i=0;i<others;i++) patient.push(worker.prepareRows('sample',['1']))
    controller.abort(reason)
  }
  start()
  await Promise.all(calls)
  assert.ok(posted.length<=others+2,`${posted.length} messages posted`)
  answer()
  for (const snapshot of await within(Promise.all(patient))) await snapshot.release()
  await usable(worker)
}
cases['a poll that aborts another call does not send behind it']=async worker=>{
  // The number of polls before sending is not promised, so cancel in each one.
  let reached=0
  for (let at=1;at<=6;at++) {
    const first=new AbortController(), reason=Error('first')
    stuck=true
    posted.length=0
    const call=rejects(worker.prepareRows('sample',['1'],first.signal),reason)
    assert.equal(posted.length,1)
    let polls=0
    const patient=worker.prepareRows('sample',['2'],{throwIfAborted(){ if (++polls===at) first.abort(reason) }})
    if (first.signal.aborted) {
      reached++
      assert.equal(posted.length,1,`poll ${at}: sent behind the request it had just abandoned`)
    }
    first.abort(reason)
    await call
    answer()
    const snapshot=await within(patient)
    assert.deepEqual(await within(snapshot.run()),[2])
    await snapshot.release()
  }
  assert.ok(reached>=2)
}
const heap=async()=>{ await collected([]); return process.memoryUsage().heapUsed }
cases['cancelled waiting calls leave nothing behind while the worker is silent']=async worker=>{
  await block(worker)
  const go=async count=>{
    for (let i=0;i<count;i+=500) await Promise.all(Array.from({length:500},async()=>{
      const controller=new AbortController(), call=settle(worker.prepareRows('sample',['1'],controller.signal))
      await turn()
      controller.abort()
      await call
    }))
  }
  await go(4000)
  const before=await heap()
  await go(20000)
  const each=(await heap()-before)/20000
  assert.equal(posted.length,1)
  assert.ok(each<30,`${each.toFixed(0)} bytes kept per call`)
  answer()
  await usable(worker)
}
cases['waiting calls that get through leave nothing behind']=async worker=>{
  async function round() {
    posted.length=0
    await block(worker)
    const calls=Array.from({length:250},()=>settle(worker.prepareRows('sample',[])))
    await turn()
    assert.equal(posted.length,1)
    answer()
    for (const {value} of await Promise.all(calls)) await value.release()
  }
  for (let i=0;i<5;i++) await round()
  const before=await heap()
  for (let i=0;i<20;i++) await round()
  const each=(await heap()-before)/5000
  assert.ok(each<30,`${each.toFixed(0)} bytes kept per call`)
}
cases['an abort while a request is being posted counts at once']=async worker=>{
  stuck=true
  const calls=[]
  for (let i=0;i<20;i++) {
    const controller=new AbortController(), reason=Error('deadline '+i)
    onPost=()=>controller.abort(reason)
    calls.push(rejects(worker.prepareRows('sample',['1'],controller.signal),reason))
    controller.abort(reason)
  }
  onPost=()=>{}
  await Promise.all(calls)
  assert.equal(posted.length,1)
  answer()
  await usable(worker)
}
cases['a poll that cancels as the last reply arrives leaves nothing draining']=async worker=>{
  let arrived=false
  const cancelled=Error('polled')
  const receive=Worker.prototype.emit
  onPost=({op})=>{ if (op==='finish') Worker.prototype.emit=function(...args) { arrived=true; Worker.prototype.emit=receive; return Reflect.apply(receive,this,args) } }
  await rejects(worker.prepareRows('sample',['1'],{throwIfAborted(){ if (arrived) throw cancelled }}),cancelled)
  onPost=()=>{}
  await usable(worker)
  assert.equal(posted.filter(op=>op==='release').length,2)
}
cases['every snapshot begun for a cancelled call is released once']=async worker=>{
  const receive=Worker.prototype.emit
  for (let depth=0;depth<8;depth++) {
    posted.length=0
    const controller=new AbortController(), reason=Error('cancelled')
    let begun
    onPost=({op,id})=>{ if (op==='begin') begun=id }
    // Depth 0 aborts just before the reply, the rest that many steps after it.
    Worker.prototype.emit=function(...args) {
      if (args[0]!=='message' || args[1].id!==begun) return Reflect.apply(receive,this,args)
      if (!depth) controller.abort(reason)
      const result=Reflect.apply(receive,this,args)
      let wait=Promise.resolve()
      for (let i=1;i<depth;i++) wait=wait.then(()=>{})
      void wait.then(()=>controller.abort(reason))
      return result
    }
    await rejects(worker.prepareRows('sample',['1'],controller.signal),reason)
    for (let i=0;i<5;i++) await turn()
    assert.equal(posted.filter(op=>op==='release').length,1,`depth ${depth}: ${posted}`)
  }
}
cases['a changing then on a cleanup result cannot trap an early break']=async worker=>{
  let reads=0
  const source={
    [Symbol.asyncIterator](){ return this },next(){ return {done:false,value:'[1]'} },
    return(){ return {get then(){ return reads++?()=>{}:undefined }} }
  }
  const iterator=worker.chunks('sample',source)
  await within(iterator.next())
  await within(iterator.return())
  assert.equal(reads,1)
}
cases['a changing then on a synchronous cleanup value cannot trap an early break']=async worker=>{
  let reads=0
  const value={get then(){ return reads++?()=>{}:undefined }}
  const source={[Symbol.iterator](){ return this },next(){ return {done:false,value:'[1]'} },return(){ return {value} }}
  const iterator=worker.chunks('sample',source)
  await within(iterator.next())
  await within(iterator.return())
  assert.equal(reads,1)
}
// Node runs these with --unhandled-rejections=strict, so a promise that Cork
// makes, drops and later rejects ends the process.
const after=(steps,call)=>{
  let wait=Promise.resolve()
  for (let i=0;i<steps;i++) wait=wait.then(()=>{})
  void wait.then(call)
}
for (const api of apis) {
  cases[`${api}: a cancellation just after an input of the wrong type cannot crash Node`]=async worker=>{
    for (let steps=0;steps<8;steps++) for (const kind of ['sync','async']) {
      const controller=new AbortController(), reason=Error('cancelled')
      const step={done:false,get value(){ after(steps,()=>controller.abort(reason)); return 5 }}
      const source={[kind==='sync'?Symbol.iterator:Symbol.asyncIterator](){ return this },next(){ return step },return(){ return {} }}
      const {error}=await settle(ingest(worker,api,source,controller.signal))
      assert.ok(error===reason || /expected (JSON record text|string inputs)/.test(error?.message),String(error))
      await turn()
    }
    // A polled deadline that passes at any one check, including the last.
    for (let at=1;at<=12;at++) {
      let polls=0
      const reason=Error('deadline'), signal={throwIfAborted(){ if (++polls>=at) throw reason }}
      const {error}=await settle(ingest(worker,api,[5],signal))
      assert.ok(error===reason || /expected (JSON record text|string inputs)/.test(error?.message),String(error))
      await turn()
    }
    await usable(worker)
  }
  cases[`${api}: a promise that cancels and throws as it is observed cannot crash Node`]=async worker=>{
    const controller=new AbortController(), reason=Error('cancelled')
    const source={[Symbol.asyncIterator](){ return this },return(){ return {} },next(){
      let reads=0
      return Object.defineProperty(Promise.resolve({done:true}),'constructor',{get(){
        if (!reads++) return Promise
        controller.abort(reason)
        throw Error('species')
      }})
    }}
    await rejects(ingest(worker,api,source,controller.signal),reason)
    await turn()
    await usable(worker)
  }
  cases[`${api}: an abort before a bad step is noticed is still the reason`]=async worker=>{
    const controller=new AbortController(), reason=Error('cancelled')
    const source={[Symbol.asyncIterator](){ return this },return(){ return {} },next(){
      return new Promise(resolve=>setImmediate(()=>{ resolve(5); after(0,()=>controller.abort(reason)) }))
    }}
    await rejects(ingest(worker,api,source,controller.signal),reason)
    const second=new AbortController()
    const step={done:false,get value(){ after(0,()=>second.abort(reason)); return 5 }}
    await rejects(ingest(worker,api,{[Symbol.iterator](){ return this },next(){ return step }},second.signal),reason)
    await usable(worker)
  }
}
for (const how of ['abort','close'])
  cases[`a cleanup that starts with ${how} still does the work behind its then`]=async worker=>{
    const controller=new AbortController()
    let cleaned=0
    const source={
      [Symbol.asyncIterator](){ return this },next(){ return {done:false,value:'[1]'} },
      return(){
        if (how==='abort') controller.abort()
        else void worker.close()
        return {then(resolve){ cleaned++; resolve({}) }}
      }
    }
    const iterator=worker.chunks('sample',source,'[]',controller.signal)
    await within(iterator.next())
    await within(iterator.return())
    await turn()
    assert.equal(cleaned,1)
  }
cases['a worker that dies while requests are abandoned ends every waiting call']=async worker=>{
  let thread
  const send=Worker.prototype.postMessage
  Worker.prototype.postMessage=function(...args) { thread=this; return Reflect.apply(send,this,args) }
  await block(worker)
  const waiting=apis.map(api=>rejects(ingest(worker,api,[line(api)]),/exited/))
  await turn()
  await thread.terminate()
  await Promise.all(waiting)
}
cases['a worker that dies of a falsy error still fails later calls']=async (worker,lib,createBatchWorker)=>{
  for (const thrown of ["''",'0','undefined']) {
    writeFileSync(join(lib.dir,'broken.js'),`throw ${thrown}`)
    const broken=createBatchWorker('broken.js')
    assert.ok('error' in await settle(broken.prepareRows('sample',['1'])))
    // By now the thread has gone, so nothing will ever answer.
    await sleep(100)
    assert.ok('error' in await settle(broken.prepareRows('sample',['1'])))
    assert.ok('error' in await settle(broken.prepare('sample','[1]')))
    await broken.close()
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const lib=stage(process.env.CORK_WORKER)
  const {createBatchWorker}=await import(lib.url)
  const worker=createBatchWorker('fixture.js')
  let code=0
  try {
    await usable(worker)
    posted.length=0
    await cases[process.argv[2]](worker,lib,createBatchWorker)
  } catch (e) { console.log(e.message); code=1 }
  lib.remove()
  process.exit(code)
}
