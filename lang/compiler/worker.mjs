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
  // Keep at most one pending pull per reader. Cancellation releases our
  // worker state even if an external iterator never settles next() or return().
  function recordSource(source,signal,check) {
    const open=source[Symbol.asyncIterator]
    if (open==null) return source
    return {
      [Symbol.asyncIterator]() {
        const it=open.call(source)
        let rejectPull,finished=false
        const cancel=reason=>rejectPull?.(reason)
        const listener=typeof signal?.addEventListener==='function'
          ? addAbortListener(signal,()=>cancel(signal.reason)) : null
        readers.add(cancel)
        function finish() {
          finished=true
          readers.delete(cancel)
          listener?.[Symbol.dispose]()
        }
        async function wait(fn) {
          try {
            check()
            return await new Promise((resolve,reject)=>{
              rejectPull=reject
              resolvePull(fn,resolve,reject)
            })
          } finally { rejectPull=undefined }
        }
        function resolvePull(fn,resolve,reject) {
          // Resolve through then so an outstanding promise can still be
          // interrupted. Its eventual rejection must also be observed.
          Promise.resolve(fn.call(it)).then(resolve,reject)
        }
        async function close() {
          if (finished) return
          try {
            const end=it.return
            if (end) {
              if (stopped || signal?.aborted) Promise.resolve(end.call(it)).catch(()=>{})
              else await wait(end)
            }
          } finally { finish() }
        }
        return {
          async next() {
            try {
              const step=await wait(it.next)
              if (!step || typeof step!=='object') throw new TypeError('expected iterator result')
              if (step.done) { finish(); return {done:true} }
              return {done:false,value:step.value}
            } catch (e) {
              try { await close() } catch { /* preserve the original error */ }
              throw e
            }
          },
          async return() { await close(); return {done:true} }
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
      function check() {
        if (stopped) throw stopped
        signal?.throwIfAborted()
      }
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
        for await (const line of recordSource(source,signal,check)) {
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
    async preparePages(name,partitions) {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists')
      const key=await send('begin',0,name,'')
      try {
        for await (const json of partitions) await send('append',key,name,json)
        await send('finish',key,name,'')
        return snapshot(key,name)
      } catch (e) {
        if (!stopped) await send('release',key,name,'')
        throw e
      }
    },
    // A one-shot page never enters the persistent snapshot registry.
    async *chunks(name,partitions,args='[]') {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists: use prepare for one list')
      for await (const json of partitions) yield await send('chunk',0,name,json,args)
    },
    close() {
      stop(new Error('batch worker closed'))
      return closing??=thread.terminate().then(()=>{})
    }
  })
  return client
}
