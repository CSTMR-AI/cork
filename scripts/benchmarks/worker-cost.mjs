// Use only a trusted local C08 checkout. Probe temporary copies separately
// from the uninstrumented timings. No private inputs or network access.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {PerformanceObserver} from 'node:perf_hooks'
import {cpSync,copyFileSync,mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {setImmediate as tick} from 'node:timers/promises'
import {cases,source} from './gallery.mjs'
import {overlap} from './intervals.mjs'
import {median} from './adoption-report.mjs'

const now=()=>performance.now()
async function encode(rows) {
  const parts=[]
  for(let i=0;i<rows.length;i+=1000) {
    parts.push(JSON.stringify(rows.slice(i,i+1000)).slice(1,-1))
    await tick()
  }
  return '['+parts.join(',')+']'
}
const keys=rows=>rows.map(r=>BigInt(r.key))
const rank=(a,b)=>a.rank-b.rank
const select=(rows,q)=>rows.filter(r=>r.visible && r.title.toLowerCase().includes(q))
function native({tiles,updated}) {
  const a=tiles.map(t=>({...t})), b=updated.map(t=>({...t}))
  const search=(xs,q)=>keys(select(xs,q).sort(rank))
  return {run:()=>[search(a,'blue'),search(a,'sky'),search(b,'blue'),search(a,'absent'),
    search(b,'amber'),keys(select(a,'sky')),keys(a.toSorted(rank))],close(){}}
}
async function setup(create,fixture) {
  if (!create) return native(fixture)
  const worker=create('Gallery.js')
  try {
    const start=now(), first=await encode(fixture.tiles), second=await encode(fixture.updated)
    const encodeMs=now()-start
    const a=await worker.prepare('search',first), b=await worker.prepare('search',second)
    const filter=a.runWith?null:await worker.prepare('filter_keys',first)
    const sort=a.runWith?null:await worker.prepare('rank_keys',first)
    return {encodeMs,close:worker.close,run:async()=>[
      await a.run('["blue"]'),await a.run('["sky"]'),await b.run('["blue"]'),
      await a.run('["absent"]'),await b.run('["amber"]'),
      filter?await filter.run('["sky"]'):await a.runWith('filter_keys','["sky"]'),
      sort?await sort.run():await a.runWith('rank_keys')
    ]}
  } catch(e) { await worker.close(); throw e }
}

// Only the diagnostic arm reads Linux per-thread scheduling counters.
function schedule() {
  if (process.platform!=='linux') return
  try {
    const [cpu,wait,slices]=readFileSync('/proc/thread-self/schedstat','utf8').trim().split(/\s+/).map(Number)
    if ([cpu,wait,slices].every(Number.isFinite)) return {cpu,wait,slices}
  } catch { /* procfs may be unavailable */ }
}

async function measure(dir,n,phase,mode) {
  const fixture=cases(false,n,0,true).mixed
  const samples=[]
  const profile=mode==='probe'
  const gc=[]
  const observer=profile && new PerformanceObserver(list=>{
    for(const entry of list.getEntries()) gc.push([entry.startTime,entry.duration])
  })
  if (profile) observer.observe({entryTypes:['gc']})
  let instance
  async function start() {
    const create=mode==='js'?null:(await import(pathToFileURL(join(dir,'crk_worker.js')))).createBatchWorker
    return setup(create,fixture)
  }
  try {
    const reuse=phase==='warm'||phase==='steady'
    if (reuse) {
      instance=await start()
      assert.deepEqual(await instance.run(),fixture.expected)
    }
    for (let i=0;i<(phase==='steady'?24:reuse?3:1);i++) {
      await tick()
      const beforeGc=profile && globalThis.probe.workerGc
      if (profile) for(const key of Object.keys(globalThis.probe)) globalThis.probe[key]=0
      if (profile) globalThis.messages=[]
      const initial=profile && schedule()
      const begin=now()
      let last=begin,gap=0,result,at,lastStats=initial,gapStats
      function heartbeat() {
        const t=now()
        const stats=profile && schedule()
        if (t-last>gap) {
          gap=t-last
          at=last
          if (stats && lastStats) gapStats={
            waitMs:(stats.wait-lastStats.wait)/1e6,cpuMs:(stats.cpu-lastStats.cpu)/1e6,
            slices:stats.slices-lastStats.slices
          }
        }
        lastStats=stats
        last=t
      }
      const timer=setInterval(heartbeat,1)
      try {
        instance??=await start()
        result=await instance.run()
        const shutdown=now()
        if (!reuse) await instance.close()
        const end=now()
        await tick()
        heartbeat()
        const sample={ms:end-begin,gap}
        if (profile) {
          const {startup,workerGc,...stages}=globalThis.probe
          const final=schedule()
          if (initial && final) sample.host={
            cpuMs:(final.cpu-initial.cpu)/1e6,waitMs:(final.wait-initial.wait)/1e6,
            slices:final.slices-initial.slices
          }
          assert.equal(globalThis.messages.length,7)
          sample.messages=globalThis.messages
          sample.overlap=overlap(at,gap,sample.messages)
          sample.interval=gapStats
          sample.at=at
          sample.stages={...stages,workerGc:workerGc-beforeGc}
        }
        if (phase==='profile') sample.stages={...globalThis.probe,encode:instance.encodeMs,shutdown:end-shutdown}
        samples.push(sample)
      } finally {clearInterval(timer)}
      assert.deepEqual(result,fixture.expected)
    }
    if (profile) await tick()
    return {samples,gc:profile?gc:undefined,peak:process.resourceUsage().maxRSS/1024}
  } finally { if (profile) observer.disconnect(); await instance?.close() }
}

// Node performance.now shares a time origin across worker threads. Replies
// carry only stage timestamps. Startup can overlap encoding on the host.
function instrument(dir) {
  const file=join(dir,'crk_worker.js'), runtime=join(dir,'crk_runtime.js')
  const inject=(s,from,to)=>{assert.ok(s.includes(from),from);return s.replace(from,to)}
  let code=readFileSync(file,'utf8')
  code=`import {PerformanceObserver} from 'node:perf_hooks'
  let gc=0
  if(parentPort) new PerformanceObserver(list=>{
    for(const e of list.getEntries()) gc+=e.duration
  }).observe({entryTypes:['gc']})
  `+code
  code=inject(code,'const snapshots=', 'const ready=performance.now(); const snapshots=')
  code=inject(code,'    try {','    const received=performance.now(); globalThis.parseMs=0; try {')
  code=inject(code,'parentPort.postMessage({id,value}',
    'parentPort.postMessage({id,value,ready,received,gc,parsed:globalThis.parseMs,done:performance.now()}')
  code=inject(code,'const thread=new Worker',`const launch=performance.now(), probe=globalThis.probe={transfer:0,parse:0,validation:0,execution:0,delivery:0,reconstruct:0}
  let sent,method
  const thread=new Worker`)
  code=inject(code,'thread.postMessage({id,op,key,name,json})','sent=performance.now();method=op;thread.postMessage({id,op,key,name,json})')
  code=inject(code,'({id,value,error})=>{',`({id,value,error,ready,received,gc,parsed,done})=>{
    probe.workerGc=gc
    probe.startup=ready-launch
    probe.transfer+=received-Math.max(ready,sent)
    probe.parse+=parsed
    probe[method==='prepare'?'validation':'execution']+=done-received-parsed
    const arrival=performance.now()
    probe.delivery+=arrival-done`)
  code=inject(code,'\n  })\n  function send(', '\n    const rebuilt=performance.now();probe.reconstruct+=rebuilt-arrival;globalThis.messages?.push([sent,received,done,arrival,rebuilt])\n  })\n  function send(')
  const decoder=`function timedJSON(text){const t=performance.now();const value=JSON.parse(text);globalThis.parseMs+=performance.now()-t;return value}\n`
  writeFileSync(file,decoder+code.replaceAll('JSON.parse(json)','timedJSON(json)'))
  writeFileSync(runtime,decoder+readFileSync(runtime,'utf8').replace('rows=JSON.parse(text)','rows=timedJSON(text)'))
}

const [, ,base,size,phase,mode]=process.argv
if (size && !size.startsWith('--')) console.log(JSON.stringify(await measure(base,+size,phase,mode)))
else {
  assert.ok(base,'pass trusted baseline checkout')
  const root=mkdtempSync(join(tmpdir(),'cork-cost-'))
  try {
    for(const [name,path] of [['previous',base],['current',process.argv[4]||'.']]) {
      const {build}=await import(pathToFileURL(resolve(path,'lang/compiler/build.mjs')))
      build(source,{out:join(root,name),batch:true})
    }
    writeFileSync(join(root,'package.json'),'{"type":"module"}')
    const attribution=size==='--attribute'
    if (attribution) {
      // Only exercise the shared steady API. Copies give each control its
      // own fresh host and isolate. Swap one generated component at a time.
      for (const name of ['control','oldWorker','oldRuntime','layout','clone','probe'])
        cpSync(join(root,'current'),join(root,name),{recursive:true})
      for(const [name,file] of [['oldWorker','crk_worker.js'],['oldRuntime','crk_runtime.js']])
        copyFileSync(join(root,'previous',file),join(root,name,file))
      // C16 Gallery can call a new runtime helper. Retain the C15
      // implementation of every shared operation in this diagnostic arm.
      const old=join(root,'oldRuntime','crk_runtime.js')
      const previous=readFileSync(old,'utf8')
      const current=readFileSync(join(root,'current','crk_runtime.js'),'utf8')
      const helper='export function batchFilterField('
      if (current.includes(helper) && !previous.includes(helper)) {
        const start=current.indexOf(helper),end=current.indexOf('\n}',start)
        assert.ok(end>start)
        writeFileSync(old,previous+'\n'+current.slice(start,end+2)+'\n')
      }
      // Shift source positions without changing any executable operation.
      const runtime=join(root,'layout','crk_runtime.js')
      writeFileSync(runtime,'/*'+' '.repeat(4096)+'*/\n'+readFileSync(runtime,'utf8'))
      const file=join(root,'clone','crk_worker.js')
      const code=readFileSync(file,'utf8')
      assert.ok(code.includes('const packed=pack(value)'))
      writeFileSync(file,code.replace('const packed=pack(value)','const packed=undefined'))
      instrument(join(root,'probe'))
    }
    const steady=attribution||size==='--steady', tails=size==='--tails'
    for(const phase of steady?['steady']:tails?['cold','warm']:size==='--cold' ? ['cold'] : ['cold','warm','profile']) {
      const modes=attribution?['previous','current','control','oldWorker','oldRuntime','layout','clone','probe','js']:phase==='profile'?['previous','current']:['js','previous','current']
      if (phase==='profile') for(const mode of modes) instrument(join(root,mode))
      for(const size of steady?[10000]:tails?[1000,10000]:phase==='profile'?[100000]:[1000,10000,100000]) {
        const data=Object.fromEntries(modes.map(name=>[name,[]]))
        for(let i=0;i<(steady?6:tails?21:3);i++) {
          for(const name of attribution && i%2?modes.toReversed():modes) data[name].push(JSON.parse(execFileSync(process.execPath,
            [fileURLToPath(import.meta.url),join(root,name),String(size),phase,name],{encoding:'utf8'})))
          if (!attribution || i%2) modes.push(modes.shift())
        }
        for(const [name,runs] of Object.entries(data)) {
          const samples=runs.flatMap(r=>r.samples),gaps=samples.map(s=>s.gap)
          const sorted=gaps.toSorted((a,b)=>a-b)
          const percentile=p=>sorted[Math.ceil(gaps.length*p)-1]
          const overlaps=name==='probe'?runs.reduce((total,run)=>total+run.samples.filter(s=>
            s.gap>=percentile(.95) && run.gc.some(([start,duration])=>start<s.at+s.gap && start+duration>s.at)).length,0):undefined
          console.log(JSON.stringify({synthetic:true,node:process.version,phase,size,name,
            ms:median(samples.map(s=>s.ms)),gap:median(gaps),p95:percentile(.95),p99:percentile(.99),worst:Math.max(...gaps),hostGcOverlapsP95:overlaps,
            peak:median(runs.map(r=>r.peak)),maxPeak:Math.max(...runs.map(r=>r.peak)),runs}))
        }
      }
    }
  } finally {rmSync(root,{recursive:true,force:true})}
}
