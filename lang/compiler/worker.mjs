// Node-only companion for generated batch modules. Start a dedicated worker
// only on explicit request. JSON text avoids invoking host getters during IPC.
import {addAbortListener} from 'node:events'
import {types} from 'node:util'
import {Worker,parentPort,workerData} from 'node:worker_threads'

const abortState=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted').get
const abortReason=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'reason').get
const observe=Function.prototype.call.bind(Promise.prototype.then)
const ignore=()=>{}
function isObject(value) {
  return value!==null && (typeof value==='object' || typeof value==='function')
}
// An abandoned promise may still reject. Observe a step, or the step a promise
// delivers, and any promise already stored as its value. Never run accessors or
// proxy traps. One level only: a step can contain its own promise.
function absorbValue(step) {
  try {
    for (let at=step; isObject(at) && !types.isProxy(at); at=Object.getPrototypeOf(at)) {
      const stored=Object.getOwnPropertyDescriptor(at,'value')
      if (!stored) continue
      if (types.isPromise(stored.value)) observe(stored.value,ignore,ignore)
      return
    }
  } catch { /* preserve the operation outcome */ }
}
function absorbStep(step) {
  try {
    if (types.isPromise(step)) observe(step,absorbValue,ignore)
    else absorbValue(step)
  } catch { /* preserve the operation outcome */ }
  return step
}
// Promise reactions cannot be removed, and a promise may never settle. They hold
// only this link, so cutting it frees the operation behind it at once.
function createLink(take) {
  const link={
    take,
    fulfilled(value) { absorbStep(value); link.take?.(false,value) },
    rejected(error) { link.take?.(true,error) }
  }
  return link
}
function isAbortSignal(signal) {
  if (signal==null) return false
  try { Reflect.apply(abortState,signal,[]); return true } catch { return false }
}

// Avoid cloning thousands of individual BigInts. A single value outside
// signed 64-bit range sends the original array through structured clone.
function pack(value) {
  if (!Array.isArray(value) || value.length<4096 || typeof value[0]!=='bigint') return
  const buffer=new BigInt64Array(value.length)
  for (let i=0;i<value.length;i++) {
    if (typeof value[i]!=='bigint') return
    buffer[i]=value[i]
    if (buffer[i]!==value[i]) return
  }
  return buffer
}

if (parentPort && workerData?.corkEntry===import.meta.url) {
  const {$batch}=await import(new URL(workerData.file,import.meta.url))
  const {batchPageCollector}=await import('./crk_runtime.js')
  const snapshots=new Map()
  const incoming=new Map()
  function prepare(name,text) {
    const fn=$batch?.[name]
    if (typeof fn?.prepare!=='function') throw new TypeError('expected a List-first batch export: check the generated $batch declaration or use the ordinary export')
    return fn.prepareJSON(text)
  }
  parentPort.on('message',({id,op,key,name,json,argumentsJson})=>{
    try {
      let value
      if (op==='prepare') snapshots.set(id,prepare(name,json))
      else if (op==='begin') incoming.set(id,batchPageCollector($batch?.[name]))
      else if (op==='rows') incoming.get(key).appendRows(argumentsJson)
      else if (op==='append') incoming.get(key).append(json)
      else if (op==='finish') {
        snapshots.set(key,incoming.get(key).finish())
        incoming.delete(key)
      } else if (op==='release') {
        incoming.delete(key)
        snapshots.delete(key)
      } else {
        const query=op==='chunk'?prepare(name,json):snapshots.get(key)
        if (!query) throw new Error('released snapshot')
        const args=op==='chunk'?JSON.parse(argumentsJson):JSON.parse(json)
        if (!Array.isArray(args)) throw new TypeError('expected an argument array: encode only the remaining arguments, for example []')
        if (op==='runWith') {
          const fn=$batch[name]
          if (!fn?.reuse) throw new TypeError('expected a List-first batch export: check the generated $batch declaration or use the ordinary export')
          value=fn.reuse(query)(...args)
        } else value=query(...args)
      }
      const packed=pack(value)
      if (packed) value=packed
      parentPort.postMessage({id,value},packed?[packed.buffer]:[])
    } catch (error) {
      // JSON parse errors may contain private input excerpts.
      parentPort.postMessage({id,error:error instanceof SyntaxError?'invalid JSON':error.message})
    }
  })
}

// Opportunistic cuts for large JSON arrays of records. A delimiter in
// quoted text or a nested structure may produce an invalid page. Accept
// only if every fragment parses and validates as a nonempty array. Joining
// their interiors with commas then reproduces the original text exactly.
const pageSize=1024*1024
function* recordPages(json,cut) {
  let start=0
  while (cut>=0) {
    yield (start?'[':'')+json.slice(start,cut+1)+']'
    start=cut+2
    cut=json.indexOf('},{',start+pageSize)
  }
  yield '['+json.slice(start)
}

export function createBatchWorker(file) {
  if (typeof file!=='string' || file==='crk_worker.js' || file==='crk_runtime.js' || !/^[A-Za-z]\w*\.js$/.test(file))
    throw new TypeError('expected a sibling module filename')
  const thread=new Worker(new URL(import.meta.url),{workerData:{corkEntry:import.meta.url,file},execArgv:[]})
  let serial=0, stopped, closing
  // Requests somebody waits for, by id.
  const pending=new Map()
  // Requests whose caller has gone, by id. A 'begin' carries its export name,
  // because a late success leaves a snapshot to release. The worker handles
  // them anyway. Until it answers, operations send nothing new, so retries
  // cannot pile up in its queue.
  const abandoned=new Map()
  // Wake-ups of operations held back by that. A cancelled one leaves at once.
  const waiting=new Set()
  const readers=new Set()
  // The operation that sent the latest request, while it is live.
  let newest
  function stop(reason) {
    // A module can throw anything, and a falsy reason would not read as stopped.
    stopped??=reason||new Error('batch worker failed')
    for (const {reject} of pending.values()) reject(stopped)
    pending.clear()
    abandoned.clear()
    // Every operation learns the reason before any producer cleanup can run.
    for (const {unwind} of [...readers].filter(reader=>reader.halt(stopped))) unwind()
    readers.clear()
  }
  function answered(id,error) {
    const begun=abandoned.get(id)
    if (!abandoned.delete(id)) return
    if (error===undefined && begun!==undefined) discard(id,begun)
    if (abandoned.size) return
    for (const wake of waiting) wake()
    waiting.clear()
  }
  thread.on('error',stop)
  thread.on('exit',()=>stop(new Error('batch worker exited')))
  thread.on('message',({id,value,error})=>{
    const action=pending.get(id)
    if (!action) { answered(id,error); return }
    pending.delete(id)
    if (error!==undefined) action.reject(new Error(error))
    else if (value instanceof BigInt64Array) {
      try {
        const rows=new Array(value.length)
        for (let i=0;i<rows.length;i++) rows[i]=value[i]
        action.resolve(rows)
      } catch (e) { action.reject(e) }
    } else action.resolve(value)
  })
  // Registers the request before posting it, so that no moment exists in which
  // it is on its way but cannot be abandoned.
  function post(action,op,key,name,json,argumentsJson) {
    if (stopped) throw stopped
    if (typeof json!=='string' || typeof name!=='string') throw new TypeError('expected string inputs')
    if (op==='chunk' && typeof argumentsJson!=='string') throw new TypeError('expected JSON argument string')
    const id=action.id=++serial
    pending.set(id,action)
    try {
      if (op==='rows' || op==='chunk') {
        thread.postMessage({id,op,key,name,json,argumentsJson})
      } else { thread.postMessage({id,op,key,name,json}) }
    } catch (e) { pending.delete(id); throw e }
  }
  function send(op,key,name,json) {
    return new Promise((resolve,reject)=>{
      const action={reject,resolve(value) { resolve(op==='prepare'?action.id:value) }}
      post(action,op,key,name,json)
    })
  }
  function discard(key,name) {
    if (!stopped) send('release',key,name,'').catch(ignore)
  }
  // One owner per prepareRows, preparePages or chunks call. It alone holds the
  // first cancellation reason, the producer and the right to close it.
  // Live reads and calls go through hold() or enter(). callReturn() is the only
  // way to close. suspend() is the only place it waits. Code behind a custom
  // then() runs when JavaScript calls it, outside all three.
  function operation(signal) {
    const native=isAbortSignal(signal), link=createLink(take)
    const aborted=()=>native && Reflect.apply(abortState,signal,[])
    let cancelled=false, committed=false, reason, listener, request, wake
    let resume, interrupt, arrived
    let it, sync, pull, frames=0, ended=false, closing=false
    const reader={
      // A listener or cleanup may close the worker during an abort. The abort
      // came first, even if this operation has not heard of it yet.
      halt(error) { return claim(aborted()?Reflect.apply(abortReason,signal,[]):error) },
      unwind,
      notice() { if (request && aborted()) cancel(Reflect.apply(abortReason,signal,[])) }
    }
    function detach() {
      readers.delete(reader)
      if (newest===reader) newest=undefined
      try { listener?.[Symbol.dispose]() } catch { /* preserve the operation outcome */ }
      listener=undefined
    }
    // Neither half of cancel() throws: they run inside abort events and worker
    // shutdown. claim() runs no outside code. It is finished before unwind()
    // starts, so a retry made by any callback sees what was abandoned.
    function claim(error) {
      if (cancelled || committed) return false
      cancelled=true
      reason=error
      // stop() empties pending first: nothing drains from a closed worker.
      if (request && pending.delete(request.id)) abandoned.set(request.id,request.begun)
      waiting.delete(wake)
      link.take=undefined
      interrupt?.(error)
      return true
    }
    function unwind() {
      detach()
      // A running generator rejects return(). enter() closes once our own call
      // unwinds. An async producer may be running in a frame we cannot see.
      if (frames) return
      if (sync) release()
      else queueMicrotask(release)
    }
    function cancel(error) { if (claim(error)) unwind() }
    function check() {
      if (!cancelled && !committed) {
        try {
          if (stopped) throw stopped
          signal?.throwIfAborted()
        } catch (e) { cancel(e) }
      }
      if (cancelled) throw reason
    }
    // A cancellation that came before this failure, polled or not, wins.
    function outcome(error) {
      try { check() } catch { /* reported below */ }
      return cancelled?reason:error
    }
    // The caller of hold() must observe the result. It is observed here only
    // if the operation stops before the caller gets it.
    function hold(call) {
      check()
      let result
      frames++
      try { result=call() }
      catch (e) { throw outcome(e) }
      finally {
        frames--
        if (cancelled) release()
      }
      try { check() } catch (e) { absorbStep(result); throw e }
      return result
    }
    function enter(call) { return absorbStep(hold(call)) }
    // Call check() first, with nothing in between: only claim() interrupts this.
    // One wait at a time, so every wait of an operation shares these functions.
    function control(resolve,reject) { resume=resolve; interrupt=reject }
    function suspend() { return new Promise(control) }
    function take(failed,value) {
      if (failed) { interrupt(outcome(value)); return }
      try { check() } catch (e) { interrupt(e); return }
      arrived=value
      resume()
    }
    // Observes work on every path, once when it is an ordinary promise. Read
    // the value from arrived afterwards. Resolving with it would look up its
    // then() again, and a second answer could make the wait uninterruptible.
    function wait(work) {
      let settled
      try { settled=hold(()=>Promise.resolve(work)) }
      finally { if (settled!==work) absorbStep(work) }
      const done=suspend()
      // Fail the wait itself: a throw here would leave it for claim() to reject
      // with nobody listening.
      try { observe(settled,link.fulfilled,link.rejected) } catch (e) { interrupt(e) }
      return done
    }
    // One request at a time, and none behind an abandoned one. accept(id) runs
    // as the reply arrives, before any promise reaction. If it throws, the
    // request fails.
    async function ask({op,key=0,name,json='',argumentsJson,accept}) {
      // A poll can abandon another request, so look again after every check.
      for (check(); abandoned.size; check()) {
        const woken=suspend()
        waiting.add(wake=resume)
        await woken
      }
      try {
        const reply=suspend(), resolve=resume, reject=interrupt
        request={reject,begun:op==='begin'?name:undefined,resolve(value) {
          try { accept?.(request.id) } catch (e) { reject(e); return }
          resolve(value)
        }}
        newest=reader
        // As in wait(), a request that cannot be sent must still settle its reply.
        try { post(request,op,key,name,json,argumentsJson) } catch (e) { reject(e) }
        const value=await reply
        check()
        return value
      } catch (e) { throw outcome(e) }
      finally { request=undefined }
    }
    // Success is final. A later abort must not touch what the caller now owns.
    function commit() {
      check()
      committed=true
      detach()
    }
    function callReturn() {
      closing=true
      const end=absorbStep(it.return)
      if (end==null) return
      const step=absorbStep(Reflect.apply(end,it,[]))
      // An unusual promise may do its work only once it is observed.
      return {step:sync?step:absorbStep(Promise.resolve(step))}
    }
    // Failure and cancellation request cleanup but never wait for it.
    function release() {
      if (!it || ended || closing) return
      try { callReturn() } catch { /* preserve the operation outcome */ }
    }
    check()
    // An abort listener that runs before ours may be making this call as a retry.
    // Such retries nest, so each finds the one before it here.
    newest?.notice()
    readers.add(reader)
    try {
      if (native) listener=addAbortListener(signal,()=>cancel(Reflect.apply(abortReason,signal,[])))
      check()
    } catch (e) {
      detach()
      throw e
    }
    return {
      ask,check,commit,detach,outcome,release,
      open(source) {
        let open=enter(()=>source[Symbol.asyncIterator])
        sync=open==null
        if (sync) open=enter(()=>source[Symbol.iterator])
        enter(()=>{
          const made=Reflect.apply(open,source,[])
          // Own it before leaving the frame, in case the factory cancelled.
          if (isObject(made)) it=made
          return made
        })
        if (!it) throw new TypeError('expected iterator')
      },
      async next() {
        pull??=enter(()=>it.next)
        let step=hold(()=>Reflect.apply(pull,it,[]))
        if (sync) absorbStep(step)
        else { await wait(step); step=arrived }
        if (!isObject(step)) throw outcome(new TypeError('expected iterator result'))
        // Record the end inside the frame, in case the getter also cancels.
        enter(()=>{
          const done=step.done
          ended=Boolean(done)
          return done
        })
        if (ended && !sync) return {done:true}
        let value=enter(()=>step.value)
        if (sync && isObject(value)) { await wait(value); value=arrived }
        return ended?{done:true}:{done:false,value}
      },
      // Only an uncancelled consumer break waits for producer cleanup.
      async finish() {
        try {
          if (!it || ended || closing) return
          check()
          const result=callReturn()
          if (!result) return
          let {step}=result
          if (!sync) { await wait(step); step=arrived }
          if (!isObject(step)) throw new TypeError('expected iterator result')
          // Sync iterator close also assimilates its value.
          if (sync) {
            enter(()=>step.done)
            await wait(enter(()=>step.value))
          }
        } catch (e) {
          outcome(e)
          if (!cancelled) throw e
        } finally { detach() }
      }
    }
  }
  // Build one snapshot. Nothing is published unless every step succeeds. The
  // last reply settles the caller's promise directly: returning the snapshot
  // through async functions would leave steps in which an abort goes unnoticed.
  function collect(...input) {
    return new Promise((publish,fail)=>{ build(publish,...input).catch(fail) })
  }
  async function build(publish,name,source,signal,expected,load) {
    if (typeof source==='string') throw new TypeError(expected)
    const op=operation(signal)
    let key
    try {
      await op.ask({op:'begin',name,accept(id) { key=id }})
      op.open(source)
      await load(op,key)
      await op.ask({op:'finish',key,name,accept() {
        op.commit()
        publish(snapshot(key,name))
      }})
    } catch (e) {
      op.release()
      // The worker handles messages in order, so this also covers a request
      // abandoned in flight. An abandoned begin discards itself when answered.
      if (key!==undefined) discard(key,name)
      throw e
    } finally { op.detach() }
  }
  function snapshot(key,name) {
    let releasing
    return Object.freeze({
      run(args='[]') {
        if (releasing) return Promise.reject(new Error('released snapshot'))
        return send('run',key,name,args)
      },
      runWith(target,args='[]') {
        if (releasing) return Promise.reject(new Error('released snapshot'))
        return send('runWith',key,target,args)
      },
      release() { return releasing??=send('release',key,name,'') }
    })
  }
  const client=Object.freeze({
    async prepare(name,json,transfer='whole') {
      if (transfer!=='whole' && transfer!=='paged') throw new TypeError('expected whole or paged transfer')
      if (transfer==='paged' && typeof json==='string' && json.length>8*pageSize && typeof name==='string') {
        const cut=json.indexOf('},{',pageSize)
        if (cut>=0) {
          try { return await client.preparePages(name,recordPages(json,cut)) }
          catch (error) {
            if (stopped) throw error
            // preparePages released all tentative data. Replay the original
            // parse for exact syntax, global index and validation diagnostics.
          }
        }
      }
      return snapshot(await send('prepare',0,name,json),name)
    },
    prepareRows(name,source,signal) {
      return collect(name,source,signal,'expected a sequence of JSON records',async (op,key)=>{
        let lines=[],size=0
        async function flush() {
          await op.ask({op:'rows',key,name,argumentsJson:lines})
          lines=[]
          size=0
        }
        for (let step; !(step=await op.next()).done;) {
          const line=step.value
          if (typeof line!=='string') throw op.outcome(new TypeError('expected JSON record text'))
          lines.push(line)
          size+=line.length
          if (size>=pageSize || lines.length===128) await flush()
        }
        if (lines.length) await flush()
      })
    },
    preparePages(name,partitions,signal=undefined) {
      return collect(name,partitions,signal,'expected a sequence of JSON lists',async (op,key)=>{
        for (let step; !(step=await op.next()).done;)
          await op.ask({op:'append',key,name,json:step.value})
      })
    },
    // A one-shot page never enters the persistent snapshot registry.
    async *chunks(name,partitions,args='[]',signal) {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists: use prepare for one list')
      const op=operation(signal)
      try {
        op.open(partitions)
        for (let step; !(step=await op.next()).done;) {
          const result=await op.ask({op:'chunk',name,json:step.value,argumentsJson:args})
          // An async generator's yield takes two more steps.
          op.check()
          yield result
          op.check()
        }
      } catch (e) {
        // Consumer return at yield bypasses this catch and awaits cleanup.
        op.release()
        throw e
      } finally { await op.finish() }
    },
    close() {
      stop(new Error('batch worker closed'))
      return closing??=thread.terminate().then(()=>{})
    }
  })
  return client
}
