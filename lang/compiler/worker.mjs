// Node-only companion for generated batch modules. Start a dedicated worker
// only on explicit request. JSON text avoids invoking host getters during IPC.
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
  const snapshots=new Map()
  parentPort.on('message',({id,op,key,name,json})=>{
    try {
      let value
      if (op==='prepare') {
        const fn=$batch?.[name]
        if (typeof fn?.prepare!=='function') throw new TypeError('expected a List-first batch export: check the generated $batch declaration or use the ordinary export')
        snapshots.set(id,fn.prepareJSON(json))
      } else if (op==='release') snapshots.delete(key)
      else {
        const query=snapshots.get(key)
        if (!query) throw new Error('released snapshot')
        const args=JSON.parse(json)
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

export function createBatchWorker(file) {
  if (typeof file!=='string' || file==='crk_worker.js' || file==='crk_runtime.js' || !/^[A-Za-z]\w*\.js$/.test(file))
    throw new TypeError('expected a sibling module filename')
  const thread=new Worker(new URL(import.meta.url),{workerData:{corkEntry:import.meta.url,file},execArgv:[]})
  let serial=0, stopped, closing
  const pending=new Map()
  function stop(reason) {
    stopped??=reason
    for (const {reject} of pending.values()) reject(stopped)
    pending.clear()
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
  function send(op,key,name,json) {
    return new Promise((resolve,reject)=>{
      if (stopped) throw stopped
      if (typeof json!=='string' || typeof name!=='string') throw new TypeError('expected string inputs')
      const id=++serial
      thread.postMessage({id,op,key,name,json})
      pending.set(id,{resolve:op==='prepare'?()=>resolve(id):resolve,reject})
    })
  }
  const client=Object.freeze({
    async prepare(name,json) {
      const key=await send('prepare',0,name,json)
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
    },
    // Backpressure: validate and run one independent partition at a time.
    // Release before yielding, including on query failure or early return.
    async *chunks(name,partitions,args='[]') {
      if (typeof partitions==='string') throw new TypeError('expected a sequence of JSON lists: use prepare for one list')
      for await (const json of partitions) {
        const query=await client.prepare(name,json)
        let result
        try { result=await query.run(args) }
        finally { if (!stopped) await query.release() }
        yield result
      }
    },
    close() {
      stop(new Error('batch worker closed'))
      return closing??=thread.terminate().then(()=>{})
    }
  })
  return client
}
