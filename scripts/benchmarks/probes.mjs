// Timing probes for temporary builds of trusted compilers. They edit generated
// source text, so worker-probes.test.mjs applies each one to a fresh build.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const handler='({id,value,error})=>{'
function first(text,needle,patch) {
  assert.ok(text.includes(needle),'expected a probe site for '+needle)
  return text.replace(needle,()=>patch)
}
function only(text,needle,patch) {
  assert.equal(text.split(needle).length,2,'expected a single probe site for '+needle)
  return text.replace(needle,()=>patch)
}
// Add a statement as the host's message handler ends. Its own closing line marks
// the place, whatever follows it, so older and newer workers both match.
export function atHandlerEnd(text,statement) {
  const start=text.indexOf("thread.on('message',({id,value,error")
  assert.ok(start>=0,'expected a host message handler')
  const end=text.indexOf('\n  })\n',start)
  assert.ok(end>=0,'expected the end of the host message handler')
  return text.slice(0,end)+'\n    '+statement+text.slice(end)
}

// Node performance.now shares a time origin across worker threads. Replies
// carry only stage timestamps. Startup can overlap encoding on the host.
export function probeCost(dir) {
  const file=join(dir,'crk_worker.js'), runtime=join(dir,'crk_runtime.js')
  let code=readFileSync(file,'utf8')
  code=`import {PerformanceObserver} from 'node:perf_hooks'
  let gc=0
  if(parentPort) new PerformanceObserver(list=>{
    for(const e of list.getEntries()) gc+=e.duration
  }).observe({entryTypes:['gc']})
  `+code
  code=first(code,'const snapshots=', 'const ready=performance.now(); const snapshots=')
  code=first(code,'    try {','    const received=performance.now(); globalThis.parseMs=0; try {')
  code=first(code,'parentPort.postMessage({id,value}',
    'parentPort.postMessage({id,value,ready,received,gc,parsed:globalThis.parseMs,done:performance.now()}')
  code=first(code,'const thread=new Worker',`const launch=performance.now(), probe=globalThis.probe={transfer:0,parse:0,validation:0,execution:0,delivery:0,reconstruct:0}
  let sent,method
  const thread=new Worker`)
  code=first(code,'thread.postMessage({id,op,key,name,json})','sent=performance.now();method=op;thread.postMessage({id,op,key,name,json})')
  code=first(code,handler,`({id,value,error,ready,received,gc,parsed,done})=>{
    probe.workerGc=gc
    probe.startup=ready-launch
    probe.transfer+=received-Math.max(ready,sent)
    probe.parse+=parsed
    probe[method==='prepare'?'validation':'execution']+=done-received-parsed
    const arrival=performance.now()
    probe.delivery+=arrival-done`)
  code=atHandlerEnd(code,'const rebuilt=performance.now();probe.reconstruct+=rebuilt-arrival;globalThis.messages?.push([sent,received,done,arrival,rebuilt])')
  const decoder=`function timedJSON(text){const t=performance.now();const value=JSON.parse(text);globalThis.parseMs+=performance.now()-t;return value}\n`
  writeFileSync(file,decoder+code.replaceAll('JSON.parse(json)','timedJSON(json)'))
  writeFileSync(runtime,decoder+readFileSync(runtime,'utf8').replace('rows=JSON.parse(text)','rows=timedJSON(text)'))
}

export function probeDelivery(dir) {
  function edit(file,changes) {
    let text=readFileSync(join(dir,file),'utf8')
    for(const [needle,patch] of changes) text=only(text,needle,patch)
    writeFileSync(join(dir,file),text)
  }
  edit('crk_runtime.js',[
    ['rows=JSON.parse(text)','const t=performance.now(); rows=JSON.parse(text); globalThis.parseMs=performance.now()-t']
  ])
  edit('crk_worker.js',[
    ['      let value\n      if (op=', '      const received=performance.now();globalThis.parseMs=0;let value\n      if (op='],
    ['const packed=pack(value)','const computed=performance.now();const packed=pack(value)'],
    ['parentPort.postMessage({id,value}', 'parentPort.postMessage({id,value,op,received,computed,parse:globalThis.parseMs,sent:performance.now()}'],
    ['thread.postMessage({id,op,key,name,json})',`if(op==='append') globalThis.pageSent=performance.now()
        thread.postMessage({id,op,key,name,json})
        if(op==='append') globalThis.volumeProbe.post+=performance.now()-globalThis.pageSent`],
    [handler,`({id,value,error,op,received,computed,parse,sent})=>{
      const arrival=performance.now(), stats=globalThis.volumeProbe
      if(op==='append') {
        stats.messages++
        stats.toWorker+=received-globalThis.pageSent
        stats.ack+=arrival-sent
        stats.parse+=parse
        stats.validate+=computed-received-parse
      }
      if(op==='run') {
        stats.query+=computed-received
        stats.pack+=sent-computed
        stats.delivery+=arrival-sent
      }`]
  ])
  const file=join(dir,'crk_worker.js')
  writeFileSync(file,atHandlerEnd(readFileSync(file,'utf8'),"if(op==='run') stats.reconstruct+=performance.now()-arrival"))
}
