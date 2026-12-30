// Node-only companion for generated batch modules. Start a dedicated worker
// only on explicit request. JSON text avoids invoking host getters during IPC.
import {addAbortListener} from 'node:events'
import {Worker,parentPort,workerData} from 'node:worker_threads'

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
  function send(op,key,name,json,argumentsJson) {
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
      pending.set(id,{resolve:op==='prepare'||op==='begin'?()=>resolve(id):resolve,reject})
    })
  }
  function guard(signal) {
    return function check() {
      if (stopped) throw stopped
      signal?.throwIfAborted()
    }
  }
  function isIteratorResult(value) {
    return value!==null && (typeof value==='object' || typeof value==='function')
  }
  // Keep one interruptible pull per async producer.
  function recordSource(source,signal,check,loop={}) {
    const open=source[Symbol.asyncIterator]
    if (open==null) return { [Symbol.iterator]() {
      const it=source[Symbol.iterator]()
      return loop.wrapSync?loop.wrapSync(it):it
    } }
    return {
      [Symbol.asyncIterator]() {
        const it=Reflect.apply(open,source,[])
        let pull
        let rejectPull,finished=false
        const cancel=reason=>{
          if (rejectPull) rejectPull(reason)
          // The consumer may be paused at a yielded chunk indefinitely.
          // Detach now rather than waiting for its next pull.
          else close().catch(()=>{})
        }
        const listener=typeof signal?.addEventListener==='function'
          ? addAbortListener(signal,()=>cancel(signal.reason)) : null
        readers.add(cancel)
        function finish() {
          finished=true
          rejectPull=undefined
          readers.delete(cancel)
          listener?.[Symbol.dispose]()
        }
        function wait(fn) {
          // Exactly one outstanding pull or return per iterator. Keep the
          // interruptible promise, without a second async frame per record.
          return new Promise((resolve,reject)=>{
            rejectPull=reject
            Promise.resolve(Reflect.apply(fn,it,[])).then(resolve,reject)
          })
        }
        async function close(failed=false) {
          if (finished) return
          finished=true
          try {
            const end=it.return
            if (end==null) return
            let detached=failed || stopped || signal?.aborted
            if (!detached) {
              // Polling-only signals report cancellation by throwing, not via .aborted.
              try { check() } catch { detached=true }
            }
            if (detached) {
              // Request cleanup even when cancellation or failure prevents waiting for it.
              try { Promise.resolve(Reflect.apply(end,it,[])).catch(()=>{}) }
              catch { /* do not replace cancellation or failure with a cleanup error */ }
            } else if (!isIteratorResult(await wait(end))) {
              throw new TypeError('expected iterator result')
            }
          } finally { finish() }
        }
        return {
          async next() {
            try {
              pull??=it.next
              check()
              const step=await wait(pull)
              rejectPull=undefined
              if (!isIteratorResult(step)) throw new TypeError('expected iterator result')
              if (step.done) { finish(); return {done:true} }
              return {done:false,value:step.value}
            } catch (e) {
              try { await close(true) } catch { /* preserve the original error */ }
              throw e
            }
          },
          async return() { await close(loop.failed); return {done:true} }
        }
      }
    }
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
    async prepareRows(name,source,signal) {
      if (typeof source==='string') throw new TypeError('expected a sequence of JSON records')
      const check=guard(signal)
      check()
      const key=await send('begin',0,name,'')
      let lines=[],size=0
      async function flush() {
        await send('rows',key,name,'',lines)
        lines=[]
        size=0
        check()
      }
      try {
        check()
        // This loop only closes early on failure.
        for await (const line of recordSource(source,signal,check,{failed:true})) {
          check()
          if (typeof line!=='string') throw new TypeError('expected JSON record text')
          lines.push(line)
          size+=line.length
          if (size>=pageSize || lines.length===128) await flush()
        }
        check()
        if (lines.length) await flush()
        await send('finish',key,name,'')
        check()
        return snapshot(key,name)
      } catch (e) {
        if (!stopped) await send('release',key,name,'')
        throw e
      }
    },
    async preparePages(name,partitions,signal=undefined) {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists')
      const check=guard(signal)
      check()
      const key=await send('begin',0,name,'')
      try {
        check()
        // This loop only closes early on failure.
        for await (const json of recordSource(partitions,signal,check,{failed:true})) {
          check()
          await send('append',key,name,json)
          check()
        }
        check()
        await send('finish',key,name,'')
        check()
        return snapshot(key,name)
      } catch (e) {
        if (!stopped) await send('release',key,name,'')
        throw e
      }
    },
    // A one-shot page never enters the persistent snapshot registry.
    async *chunks(name,partitions,args='[]',signal) {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists: use prepare for one list')
      const check=guard(signal)
      check()
      let cancel
      function wrapSync(it) {
        const next=it.next
        let closed=false
        function end() {
          if (closed) return {done:true}
          closed=true
          const fn=it.return
          return fn==null?{done:true}:Reflect.apply(fn,it,[])
        }
        cancel=()=>{
          detach()
          try { Promise.resolve(end().value).catch(()=>{}) } catch { /* preserve cancellation */ }
        }
        return {next:()=>Reflect.apply(next,it,[]),return:end}
      }
      let listener
      function detach() {
        readers.delete(cancel)
        listener?.[Symbol.dispose]()
      }
      const loop={wrapSync,failed:false}
      for await (const json of recordSource(partitions,signal,check,loop)) {
        try {
          check()
          const result=await send('chunk',0,name,json,args)
          check()
          if (cancel) {
            // A paused synchronous producer has no pending pull to interrupt.
            if (typeof signal?.addEventListener==='function')
              listener=addAbortListener(signal,cancel)
            readers.add(cancel)
            try { yield result } finally { detach() }
          } else yield result
          check()
        } catch (e) {
          // Explicit consumer return at yield bypasses this catch and awaits cleanup.
          loop.failed=true
          throw e
        }
      }
      check()
    },
    close() {
      stop(new Error('batch worker closed'))
      return closing??=thread.terminate().then(()=>{})
    }
  })
  return client
}
