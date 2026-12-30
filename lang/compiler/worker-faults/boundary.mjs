// Boundary x cancellation route x cleanup x producer shape. Each case is a process.
// node lang/compiler/worker-faults/boundary.mjs SEED [SHARE] : SHARE 4 runs a quarter of the 706 cases.
import {spawn} from 'node:child_process'
import {availableParallelism} from 'node:os'
import {fileURLToPath} from 'node:url'
import {stage} from './stage.mjs'
const seed=Number(process.argv[2]??1), share=Number(process.argv[3]??1)
const lib=stage(process.env.CORK_WORKER), arm=lib.url
let s=seed>>>0
const rng=n=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)%n}
const pick=xs=>xs[rng(xs.length)]
const cleanups=['ok','throw','reject','hang','rejectValue','wrong','accessor']
const jobs=[]
for(const api of ['prepareRows','preparePages','chunks'])for(const kind of ['sync','async']) {
  const add=x=>jobs.push({api,kind,cleanup:'ok',...x})
  const asyncOnly=['stepThenGet','stepThenCall','pullHang','lateStep','lateReject']
  const syncOnly=['fallback','valueThenGet','valueThenCall','valueHang']
  // Every callback boundary, for every way cancellation can arrive.
  for(const at of ['openGet','openCall','nextGet','nextCall','done','value','lastDone',...(kind==='async'?asyncOnly:syncOnly)])
    for(const how of ['abort','poll','close']) {
      // Nothing can wake a pending read for a polling-only signal.
      if(how==='poll'&&['pullHang','valueHang','lateStep','lateReject'].includes(at))continue
      const timed=['pullHang','valueHang','lateStep','lateReject'].includes(at)
      add({at,how,cleanup:pick(cleanups),after:timed?'none':pick(['none','throw','reject'])})
      add({at,how,cleanup:pick(cleanups)})
    }
  // Two cancellations in one turn: the first must win.
  for(const at of ['openCall','nextCall','done',kind==='async'?'pullHang':'valueHang']) {
    add({at,how:'abort',second:'close',cleanup:pick(cleanups)})
    add({at,how:'close',second:'abort',cleanup:pick(cleanups)})
  }
  // Worker-side waits and listener plumbing.
  for(const how of ['abort','close']) {
    add({at:'inflight',how,cleanup:pick(cleanups)})
    if(api!=='chunks')add({at:'begin',how})
  }
  if(kind==='async')add({at:'selfValue',how:'abort'})
  for(const at of ['openCall','nextGet','nextCall','done','value',...(api==='chunks'?['break','returnCall']:[])])add({at,how:'reenter'})
  add({at:'listen',how:'abort'})
  if(kind==='async')add({at:'pullHang',how:'abort',shape:'object',cleanup:'throw'})
  add({at:kind==='async'?'pullHang':'valueHang',how:'abort',cleanup:pick(cleanups),dispose:true})
  // Real generators, a driven generator and a proxied iterator.
  for(const how of ['abort','poll','close']) {
    add({at:'body',how,shape:'generator'})
    if(kind==='async')add({at:'bodyLater',how,shape:'generator',cleanup:pick(['ok','hang'])},)
    if(kind==='async')add({at:'body',how,shape:'driven'})
  }
  for(const shape of ['object','generator','proxy'])add({at:'none',how:'none',shape})
  add({at:'done',how:'abort',shape:'proxy'})
  if(api==='chunks') {
    for(const cleanup of cleanups) {
      add({at:'break',how:'none',cleanup})
      for(const how of ['abort','poll','close'])add({at:'break',how,cleanup})
    }
    for(const how of ['abort','poll','close'])for(const at of ['returnGet','returnCall'])for(const cleanup of ['ok','throw','hang','rejectValue'])add({at,how,cleanup})
    for(const how of ['abort','close'])add({at:'breakHang',how,cleanup:'hang'})
    if(kind==='sync')for(const how of ['abort','poll','close']){add({at:'cleanupValue',how});add({at:'cleanupDone',how,cleanup:'accessor'})}
    for(const at of ['idle','idleTurn'])for(const how of ['abort','poll','close'])add({at,how,cleanup:pick(cleanups)})
    for(const at of ['idle'])add({at,how:'abort',second:'close'},add({at,how:'close',second:'abort'}))
    for(const cleanup of ['ok','hang','throw'])add({at:'consumerThrow',how:'none',cleanup})
  }
}
for(const j of jobs)if(j.dispose){delete j.dispose;j.at='disposeThrows';j.how='abort';j.kind='async'}
for(let i=jobs.length-1;i;i--){const k=rng(i+1);[jobs[i],jobs[k]]=[jobs[k],jobs[i]]}
jobs.splice(Math.ceil(jobs.length/share))
const run=j=>new Promise(resolve=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL('boundary-case.mjs',import.meta.url)),arm,JSON.stringify(j)])
  let out='',err='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x)
  const timer=setTimeout(()=>child.kill('SIGKILL'),15000)
  child.on('close',()=>{clearTimeout(timer);let r;try{r=JSON.parse(out.trim())}catch{}
    resolve(r??{...j,failures:['harness'],err:err.slice(0,300)})})
})
const results=[];let cursor=0
await Promise.all(Array.from({length:Math.min(12,availableParallelism())},async()=>{while(cursor<jobs.length)results.push(await run(jobs[cursor++]))}))
const counts={},findings={};let failed=0
for(const r of results){if(!r.failures.length)continue;failed++
  for(const f of r.failures){counts[f]=(counts[f]??0)+1;const k=`${f}: ${r.at}/${r.how}`;findings[k]=(findings[k]??0)+1}}
lib.remove()
console.log(JSON.stringify({seed,total:jobs.length,passed:jobs.length-failed,failed,counts},null,1))
for(const r of results)if(r.failures.length)console.log(JSON.stringify(r))
if(failed)process.exitCode=1
