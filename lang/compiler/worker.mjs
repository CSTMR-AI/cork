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
  let serial=0, stopped, closing, draining
  const pending=new Map()
  const readers=new Set()
  function stop(reason) {
    stopped??=reason
    for (const {reject} of pending.values()) reject(stopped)
    pending.clear()
    for (const cancel of readers) cancel(stopped)
    readers.clear()
  }
  thread.on('error',stop)
  thread.on('exit',()=>stop(new Error('batch worker exited')))
  thread.on('message',({id,value,error})=>{
    const action=pending.get(id)
    if (!action) return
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
  // The worker still handles a request whose caller has gone. Until it answers,
  // operations send nothing new, so retries cannot pile up in its queue.
  function abandon(reply) {
    const mine=draining=Promise.allSettled([draining,reply]).then(()=>{
      if (draining===mine) draining=undefined
    })
  }
  // accept() runs as the reply arrives, before any promise reaction. If it
  // throws, the request fails.
  function send(op,key,name,json,argumentsJson,accept) {
    return new Promise((resolve,reject)=>{
      if (stopped) throw stopped
      if (typeof json!=='string' || typeof name!=='string') throw new TypeError('expected string inputs')
      const id=++serial
      if (op==='rows') {
        thread.postMessage({id,op,key,name,json,argumentsJson})
      } else if (op==='chunk') {
        if (typeof argumentsJson!=='string') throw new TypeError('expected JSON argument string')
        thread.postMessage({id,op,key,name,json,argumentsJson})
      } else { thread.postMessage({id,op,key,name,json}) }
      pending.set(id,{reject,resolve(value) {
        try { accept?.() } catch (e) { reject(e); return }
        resolve(op==='prepare'||op==='begin'?id:value)
      }})
    })
  }
  // One owner per prepareRows, preparePages or chunks call. It alone holds the
  // first cancellation reason, the producer and the right to close it.
  // Live reads and calls go through hold() or enter(). callReturn() is the only
  // way to close. wait() is the only place it suspends. Code behind a custom
  // then() runs when JavaScript calls it, outside all three.
  function operation(signal) {
    let cancelled=false, committed=false, reason, interrupt, listener
    let it, sync, pull, frames=0, ended=false, closing=false
    function detach() {
      readers.delete(cancel)
      try { listener?.[Symbol.dispose]() } catch { /* preserve the operation outcome */ }
      listener=undefined
    }
    // Never throws: it runs inside abort events and worker shutdown.
    function cancel(error) {
      if (cancelled || committed) return
      cancelled=true
      reason=error
      interrupt?.(error)
      detach()
      // A running generator rejects return(). enter() closes once our own call
      // unwinds. An async producer may be running in a frame we cannot see.
      if (frames) return
      if (sync) release()
      else queueMicrotask(release)
    }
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
    // Observes work on every path, once when it is an ordinary promise.
    function wait(work) {
      let settled
      try { settled=hold(()=>Promise.resolve(work)) }
      finally { if (settled!==work) absorbStep(work) }
      return new Promise((resolve,reject)=>{
        interrupt=reject
        observe(settled,value=>{
          absorbStep(value)
          try { check() } catch (e) { reject(e); return }
          resolve(value)
        },error=>reject(outcome(error)))
      })
    }
    // One request at a time, and none behind an abandoned one.
    async function ask(request) {
      while (draining) await wait(draining)
      check()
      const reply=request()
      try { return await wait(reply) }
      catch (e) {
        if (cancelled) abandon(reply)
        throw e
      }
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
      return end==null?undefined:{step:absorbStep(Reflect.apply(end,it,[]))}
    }
    // Failure and cancellation request cleanup but never wait for it.
    function release() {
      if (!it || ended || closing) return
      try {
        const result=callReturn()
        // An unusual promise may do its work only once it is observed.
        if (result && !sync) absorbStep(Promise.resolve(result.step))
      } catch { /* preserve the operation outcome */ }
    }
    check()
    readers.add(cancel)
    try {
      if (isAbortSignal(signal)) listener=addAbortListener(signal,()=>cancel(Reflect.apply(abortReason,signal,[])))
      check()
    } catch (e) {
      detach()
      throw e
    }
    return {
      ask,check,commit,detach,release,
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
        else step=await wait(step)
        if (!isObject(step)) throw new TypeError('expected iterator result')
        // Record the end inside the frame, in case the getter also cancels.
        enter(()=>{
          const done=step.done
          ended=Boolean(done)
          return done
        })
        if (ended && !sync) return {done:true}
        let value=enter(()=>step.value)
        if (sync && isObject(value)) value=await wait(value)
        return ended?{done:true}:{done:false,value}
      },
      // Only an uncancelled consumer break waits for producer cleanup.
      async finish() {
        try {
          if (!it || ended || closing) return
          check()
          const result=callReturn()
          if (!result) return
          const step=sync?result.step:await wait(result.step)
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
    let begun
    try {
      const key=await op.ask(()=>begun=send('begin',0,name,''))
      op.open(source)
      await load(op,key)
      await op.ask(()=>send('finish',key,name,'',undefined,()=>{
        op.commit()
        publish(snapshot(key,name))
      }))
    } catch (e) {
      op.release()
      // The worker handles messages in order, so this also covers a request
      // abandoned in flight. Its reply may be late: do not wait for it.
      begun?.then(key=>stopped?undefined:send('release',key,name,'')).catch(ignore)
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
          await op.ask(()=>send('rows',key,name,'',lines))
          lines=[]
          size=0
        }
        for (let step; !(step=await op.next()).done;) {
          const line=step.value
          if (typeof line!=='string') throw new TypeError('expected JSON record text')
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
          await op.ask(()=>send('append',key,name,step.value))
      })
    },
    // A one-shot page never enters the persistent snapshot registry.
    async *chunks(name,partitions,args='[]',signal) {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists: use prepare for one list')
      const op=operation(signal)
      try {
        op.open(partitions)
        for (let step; !(step=await op.next()).done;) {
          const result=await op.ask(()=>send('chunk',0,name,step.value,args))
          // The last look. An async generator's yield takes two more steps.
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
