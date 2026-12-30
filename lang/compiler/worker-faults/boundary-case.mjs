// One case in one process: node boundary-case.mjs WORKER_URL JSON
// It varies HOW cancellation arrives, re-enters Cork from every
// callback, uses real generators, checks what ran after cancellation, checks
// worker-side release messages and reuses the worker afterwards.
import {setTimeout as sleep} from 'node:timers/promises'
import {getEventListeners} from 'node:events'
import {Worker} from 'node:worker_threads'
const [arm,encoded]=process.argv.slice(2)
const c=JSON.parse(encoded)
const {api,kind,how,at,cleanup='ok',shape='object',second='none',after='none'}=c
const failures=[], fail=x=>{if(!failures.includes(x))failures.push(x)}
const crashes=[]
process.on('unhandledRejection',e=>{crashes.push('unhandled:'+e?.message);fail('crash')})
process.on('uncaughtException',e=>{crashes.push('uncaught:'+e?.message);fail('crash')})
const ops=[], post=Worker.prototype.postMessage
Worker.prototype.postMessage=function(m,...rest){ops.push({op:m.op,id:m.id,key:m.key});return Reflect.apply(post,this,[m,...rest])}

const {createBatchWorker}=await import(arm)
const client=createBatchWorker('fixture.js')
const primary=new Error('original cancellation'), other=new Error('second cancellation')
const boom=new Error('producer failure'), dirty=new Error('cleanup failure')
const never=new Promise(()=>{})
const line=api==='prepareRows'?'1':'[1]', busy=api==='prepareRows'?'"block"':'["block"]'
const controller=new AbortController()
let ended=false, polled=false, cancelAt, reached=0, frames=0, closed=0, opened=0, finished=false, cleaned=0, touched=[]
// 'reenter': polling closes the worker, then throws something else. First wins.
const closes=how==='close'||how==='reenter'
const signal=how==='reenter'?{throwIfAborted(){if(polled){void client.close();throw other}}}:how==='poll'?{throwIfAborted(){if(polled)throw primary}}
  :how==='poll+abort'?controller.signal:controller.signal
function hit(kind2) {
  if(kind2==='poll'||kind2==='reenter')polled=true
  else if(kind2==='close')void client.close()
  else controller.abort(kind2==='abort2'?other:primary)
}
function cancel() {
  if(how==='none'||cancelAt!==undefined)return
  cancelAt=performance.now()
  hit(how)
  if(second==='close')void client.close()
  if(second==='abort')hit('abort2')
}
// Marks a boundary: cancels when it is the chosen one, then optionally misbehaves.
function here(where,value) {
  // The rest of an async generator's own body is not a call Cork makes.
  if(cancelAt!==undefined&&where!=='bodyLater'&&where!=='returnGet'&&where!=='returnCall'&&!where.startsWith('cleanup'))touched.push(where)
  if(at!==where)return value
  reached++;cancel()
  if(after==='throw')throw boom
  // JavaScript discards what then() returns, so a rejection there is not Cork's.
  if(after==='reject'&&!where.includes('Then'))return Promise.reject(boom)
  return value
}
const isCancel=e=>closes?/closed/.test(e?.message):e===primary
const wrap=v=>kind==='async'?Promise.resolve(v):v
let pulls=0
function stepFor() {
  if(pulls++===1)return {get done(){ended=true;return here('lastDone',true)},get value(){return undefined}}
  let value=at==='inflight'?busy:line
  if(at==='valueThenGet'||at==='valueThenCall')value={get then(){return here('valueThenGet',res=>{here('valueThenCall');res(line)})}}
  if(at==='valueHang'){setTimeout(()=>{reached++;cancel()},8);value=never}
  return {get done(){return here('done',false)},get value(){return here('value',value)}}
}
const raw={
  get next(){return here('nextGet',function(){
    frames++
    try {
      const step=stepFor()
      if(at==='disposeThrows')return never
      if(at==='selfValue'){reached++;const p=Promise.withResolvers();p.resolve({done:false,value:p.promise});cancel();return p.promise}
      if(at==='pullHang'){setTimeout(()=>{reached++;cancel()},8);return never}
      if(at==='lateStep'){const p=Promise.withResolvers();setTimeout(()=>{reached++;cancel();setTimeout(()=>p.resolve({done:false,value:Promise.reject(boom)}),4)},4);return p.promise}
      if(at==='lateReject'){const p=Promise.withResolvers();setTimeout(()=>{reached++;cancel();setTimeout(()=>p.reject(boom),4)},4);return p.promise}
      if(at==='stepThenGet'||at==='stepThenCall')return {get then(){return here('stepThenGet',res=>{here('stepThenCall');res(step)})}}
      return wrap(here('nextCall',step))
    } finally {frames--}
  })},
  get return(){return here('returnGet',function(){
    closed++
    if(frames)fail('closedWhileRunning')
    const step=here('returnCall',undefined)
    if(cleanup==='throw')throw dirty
    if(cleanup==='reject')return Promise.reject(dirty)
    if(cleanup==='hang')return kind==='async'?never:{done:true,value:never}
    if(cleanup==='rejectValue')return wrap({done:true,value:Promise.reject(dirty)})
    if(cleanup==='wrong')return wrap(7)
    if(cleanup==='accessor')return wrap({get done(){here('cleanupDone');throw dirty},value:Promise.reject(dirty)})
    return wrap({done:true,get value(){return here('cleanupValue',undefined)}})
  })}
}
function* syncBody() {
  try {
    frames++;try{here('body')}finally{frames--}
    yield at==='inflight'?busy:line
    yield line
  } finally {cleaned++}
}
async function* asyncBody() {
  try {
    here('body');await null;here('bodyLater')
    yield at==='inflight'?busy:line
    yield line
  } finally {cleaned++;if(cleanup==='hang')await never}
}
// A hand-written async iterator that drives a sync generator from a timer.
function driven() {
  const inner=syncBody()
  return {next(){return new Promise(r=>setTimeout(()=>r(inner.next()),1))},
    return(){closed++;inner.return();return Promise.resolve({done:true})}}
}
let made
function open() {
  made=shape==='generator'?(kind==='sync'?syncBody():asyncBody()):shape==='driven'?driven()
    :shape==='proxy'?new Proxy(raw,{}):raw
  if(shape==='generator'){const end=made.return;made.return=function(...a){closed++;return Reflect.apply(end,this,a)}}
  const result=here('openCall',made)
  if(result===made)opened++
  return result
}
const source=kind==='async'?{get [Symbol.asyncIterator](){return here('openGet',open)}}
  :{get [Symbol.asyncIterator](){return here('fallback',undefined)},get [Symbol.iterator](){return here('openGet',open)}}
if(at==='listen'){
  const add=signal.addEventListener
  signal.addEventListener=function(...a){reached++;const r=Reflect.apply(add,this,a);cancel();return r}
}
if(at==='disposeThrows'){
  const remove=signal.removeEventListener
  signal.removeEventListener=function(...a){Reflect.apply(remove,this,a);throw new Error('disposal failed')}
}
const watch=ms=>{let t;return [new Promise(r=>{t=setTimeout(()=>r({hung:true}),ms)}),()=>clearTimeout(t)]}
async function settle(promise,ms=800) {
  const [timeout,clear]=watch(ms)
  const result=await Promise.race([promise.then(value=>({value,time:performance.now()}),error=>({error,time:performance.now()})),timeout])
  clear();return result
}
if(at==='begin'||at==='preopen')setTimeout(()=>{reached++;cancel()},0)
if(at==='inflight')setTimeout(()=>{reached++;cancel()},90)
if(at==='disposeThrows')setTimeout(()=>{reached++;cancel()},60)
let expected='cancel', result
const breaking=['returnGet','returnCall','cleanupDone','cleanupValue','break','breakHang'].includes(at)
if(at==='begin')void client.prepareRows('sample',['"block"']).then(s=>s.release(),()=>{})
if(api==='chunks') {
  const iter=client.chunks('sample',source,'[]',signal)
  if(breaking) {
    const first=await settle(iter.next())
    if(first.value?.value?.[0]!==1)fail('setup')
    if(at==='breakHang')setTimeout(()=>{reached++;cancel()},8)
    if(at==='break'){reached++;cancel()}
    result=await settle(iter.return())
    expected='done'
    if(at==='break'&&how==='none')expected={ok:'done',hang:'hang',throw:'dirty',reject:kind==='sync'?'done':'dirty',rejectValue:kind==='sync'?'dirty':'done',wrong:'type',accessor:kind==='sync'?'dirty':'done'}[cleanup]
  } else if(at==='idle'||at==='idleTurn') {
    const first=await settle(iter.next())
    if(first.value?.value?.[0]!==1)fail('setup')
    reached++;cancel()
    if(at==='idleTurn')await sleep(3)
    result=await settle(iter.next())
  } else if(at==='consumerThrow') {
    await settle(iter.next());reached++
    result=await settle(iter.throw(boom));expected='boom'
  } else result=await settle((async()=>{for await(const part of iter)void part})())
} else result=await settle(client[api]('sample',source,signal))
if(at==='none')expected='ok'
const seen=result.hung?'hang':'error' in result?(how!=='none'&&isCancel(result.error)?'cancel':result.error===boom?'boom':result.error===dirty?'dirty':result.error instanceof TypeError?'type':String(result.error?.message)):result.value?.done&&breaking?'done':'ok'
if(at==='none'||(at==='break'&&how==='none')||at==='consumerThrow')reached++
await sleep(at==='inflight'||at==='begin'?650:25)
if(!reached)fail('coverage')
if(seen!==expected)fail('reason')
if(cancelAt!==undefined&&(result.hung||result.time-cancelAt>300))fail('prompt')
if(closed>1)fail('doubleClose')
// JavaScript itself calls then() one job after reading it. Nothing can stop that.
if(touched.some(x=>!(x.endsWith('ThenCall')&&at.endsWith('ThenGet'))))fail('touchedAfterCancel')
const natural=ended||at==='none'||(at==='done'&&after==='reject')
// A done getter that threw has not reported an end.
if(natural&&at!=='none'&&after!=='throw'&&closed)fail('closedAfterEnd')
if(opened&&!closed&&!natural&&at!=='returnGet')fail('missingClose')
if(natural&&at==='none'&&closed)fail('closedAfterEnd')
if(shape!=='object'&&shape!=='proxy'&&opened&&pulls===0&&cleaned>1)fail('doubleClean')
if((shape==='generator'||shape==='driven')&&at.startsWith('body')&&cleaned!==1)fail('missingClean')
// An operation still waiting for normal cleanup must stay cancellable.
if(getEventListeners(controller.signal,'abort').length!==(seen==='hang'&&expected==='hang'?1:0))fail('listenerLeak')
// Every snapshot the worker began and never published must be released.
if(api!=='chunks'&&!closes&&second!=='close'&&seen!=='ok') {
  // The release follows the worker's reply to 'begin', which is late when the
  // thread is still starting. Allow a second for it. A lost release still fails.
  const missing=()=>ops.filter(o=>o.op==='begin').slice(at==='begin'?1:0).some(b=>!ops.some(o=>o.op==='release'&&o.key===b.id))
  for(let i=0;i<100&&missing();i++)await sleep(10)
  for(const b of ops.filter(o=>o.op==='begin').slice(at==='begin'?1:0))
    if(ops.filter(o=>o.op==='release'&&o.key===b.id).length!==1)fail('snapshotLeak')
}
if(!closes&&second!=='close') {
  const again=await settle(client.prepareRows('sample',['5']).then(s=>s.run()),2000)
  if(again.value?.[0]!==5)fail('notReusable')
}
await client.close();await sleep(5)
console.log(JSON.stringify({...c,expected,seen,closed,cleaned,touched,crashes,failures}))
process.exit(0)
