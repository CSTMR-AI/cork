import { Worker } from 'node:worker_threads'

export function workerRunner(program) {
  // Node does not import Blob URLs. Adapt only that transport and worker messages
  // to run the actual browser bundle in a fresh thread per action.
  const harness = [
    "const {parentPort} = require('node:worker_threads')",
    "globalThis.self = {postMessage:result=>parentPort.postMessage(result)}",
    "globalThis.Blob = class { constructor(parts) { this.text = parts.join('') } }",
    "URL.createObjectURL = blob=>'data:text/javascript;base64,'+Buffer.from(blob.text).toString('base64')",
    program,
    "parentPort.once('message',data=>self.onmessage({data}))"
  ].join(';\n')

  return async function run(source,action='run') {
    const thread = new Worker(harness,{eval:true})
    let timer
    try {
      return await new Promise((resolve,reject)=>{
        timer = setTimeout(()=>reject(new Error('worker did not respond')),8000)
        thread.once('error',reject)
        thread.once('message',resolve)
        thread.postMessage({source,action})
      })
    } finally { clearTimeout(timer); await thread.terminate() }
  }
}
