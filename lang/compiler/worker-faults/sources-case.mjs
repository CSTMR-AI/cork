// Real producers against the compiled Gallery sample: generators, files, sockets,
// streams, concurrent jobs and a dying worker thread. Each case is a process.
// node lang/compiler/worker-faults/sources-case.mjs          run every case
// node lang/compiler/worker-faults/sources-case.mjs NAME DIR run one, on a build in DIR
import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {availableParallelism,tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import readline from 'node:readline'
import {Readable,addAbortSignal} from 'node:stream'
import {getEventListeners} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {Worker} from 'node:worker_threads'
import {build} from '../build.mjs'
import {source} from '../../../scripts/benchmarks/gallery.mjs'

let replies=0
const emitReply=Worker.prototype.emit
Worker.prototype.emit=function(name,...a){if(name==='message')replies++;return Reflect.apply(emitReply,this,[name,...a])}
const row=i=>JSON.stringify({title:'Blue '+i,key:i,rank:i%7,visible:true})
const page=(from,n)=>'['+Array.from({length:n},(_,i)=>row(from+i)).join(',')+']'
const why=()=>new Error('the original reason')
const never=()=>new Promise(()=>{})
const HUNG=Symbol('hung')
const within=(p,ms)=>{let t;return Promise.race([p,new Promise(r=>{t=setTimeout(()=>r(HUNG),ms)})]).finally(()=>clearTimeout(t))}
const outcome=p=>p.then(value=>({value}),error=>({error}))
async function rejects(p,reason,ms=1500) {
  const t=performance.now(), r=await within(outcome(p),ms)
  assert.notEqual(r,HUNG,'call hung')
  assert.ok('error' in r,'call resolved instead of rejecting')
  if(reason instanceof RegExp)assert.match(String(r.error?.message),reason);else assert.equal(r.error,reason,'wrong reason: '+r.error)
  return performance.now()-t
}
const usable=async w=>{const s=await w.prepareRows('rank_keys',[row(5)]);assert.deepEqual(await s.run(),[5n]);await s.release()}
const ingest={
  rows:(w,src,signal)=>w.prepareRows('rank_keys',src,signal),
  pages:(w,src,signal)=>w.preparePages('rank_keys',src,signal),
  chunks:(w,src,signal)=>(async()=>{for await(const x of w.chunks('rank_keys',src,'[]',signal))void x})(),
}
const unit={rows:row,pages:i=>page(i,1),chunks:i=>page(i,1)}
const cases={}

for(const api of ['rows','pages','chunks']) {
  cases[`${api}: async generator, abort mid-await, slow finally runs whole and once`]=async w=>{
    const c=new AbortController(),r=why();let entered=0,left=0
    async function* g(){try{for(let i=0;;i++){yield unit[api](i);await sleep(2)}}finally{entered++;await sleep(80);left++}}
    await usable(w);setTimeout(()=>c.abort(r),40)
    await rejects(ingest[api](w,g(),c.signal),r);assert.equal(left,0,'waited for cleanup')
    await sleep(200);assert.deepEqual([entered,left],[1,1]);await usable(w)
    assert.equal(getEventListeners(c.signal,'abort').length,0)
  }
  cases[`${api}: async generator aborts its own job and keeps working after`]=async w=>{
    const c=new AbortController(),r=why();let left=0,extra=0
    async function* g(){try{yield unit[api](0);c.abort(r);await sleep(20);extra++;yield unit[api](1);extra+=100}finally{await sleep(5);left++}}
    await rejects(ingest[api](w,g(),c.signal),r);await sleep(100)
    assert.deepEqual([extra,left],[1,1]);await usable(w)
  }
  cases[`${api}: sync generator aborts itself, finally still runs`]=async w=>{
    const c=new AbortController(),r=why();let left=0
    function* g(){try{yield unit[api](0);c.abort(r);yield unit[api](1);left+=100}finally{left++}}
    await rejects(ingest[api](w,g(),c.signal),r);assert.equal(left,1);await usable(w)
  }
  cases[`${api}: producer aborts then throws a different error`]=async w=>{
    const c=new AbortController(),r=why();let left=0
    async function* g(){try{yield unit[api](0);await null;c.abort(r);throw Error('second')}finally{left++}}
    await rejects(ingest[api](w,g(),c.signal),r);assert.equal(left,1)
  }
  cases[`${api}: finally block aborts and throws after a producer failure`]=async w=>{
    const c=new AbortController(),first=Error('producer failed');let left=0
    async function* g(){try{yield unit[api](0);throw first}finally{left++;c.abort(why())}}
    // Here the abort really does arrive before Cork sees the failure.
    const x=await outcome(ingest[api](w,g(),c.signal));assert.ok(x.error);assert.equal(left,1)
  }
  cases[`${api}: ordinary failure keeps its error when cleanup also fails`]=async w=>{
    const first=Error('disk read failed');let left=0
    const it={[Symbol.asyncIterator](){return this},n:0,async next(){if(this.n++)throw first;return {done:false,value:unit[api](0)}},async return(){left++;throw Error('cleanup')}}
    await rejects(ingest[api](w,it),first);await sleep(20);assert.equal(left,1);await usable(w)
  }
  cases[`${api}: worker closed mid-read, generator finally runs`]=async w=>{
    let left=0
    async function* g(){try{for(let i=0;;i++){yield unit[api](i);await sleep(2)}}finally{left++}}
    setTimeout(()=>w.close(),60);await rejects(ingest[api](w,g()),/closed/);await sleep(30);assert.equal(left,1)
  }
  cases[`${api}: abort during worker start-up is prompt and opens nothing`]=async w=>{
    const c=new AbortController(),r=why();let opens=0
    const src={[Symbol.asyncIterator](){opens++;return {next:never}}}
    const p=ingest[api](w,src,c.signal);c.abort(r)
    await rejects(p,r);assert.equal(replies,0,'waited for the worker');if(api!=='chunks')assert.equal(opens,0);await usable(w)
  }
  cases[`${api}: abort with undefined, null, 0 and a string reason`]=async w=>{
    for(const r of [null,0,'','text']){const c=new AbortController();const p=ingest[api](w,(async function*(){yield unit[api](0);await never()})(),c.signal);setTimeout(()=>c.abort(r),5);const x=await within(outcome(p),1000);assert.notEqual(x,HUNG);assert.ok('error' in x&&x.error===r)}
    await usable(w)
  }
  cases[`${api}: AbortSignal.timeout and AbortSignal.any survive garbage collection`]=async w=>{
    const run=()=>ingest[api](w,(async function*(){yield unit[api](0);await never()})(),AbortSignal.any([AbortSignal.timeout(120),new AbortController().signal]))
    const p=outcome(run());for(let i=0;i<5;i++){globalThis.gc();await sleep(10)}
    const x=await within(p,1500);assert.notEqual(x,HUNG);assert.equal(x.error?.name,'TimeoutError')
  }
  cases[`${api}: file lines by readline, abort releases the descriptor`]=async w=>{
    const f=join(tmpdir(),`cork-review-${process.pid}.ndjson`);fs.writeFileSync(f,Array.from({length:8000},(_,i)=>unit[api](i)).join('\n'))
    try{
      const c=new AbortController(),r=why();let left=0
      const stream=fs.createReadStream(f)
      async function* lines(){try{let i=0;for await(const l of readline.createInterface({input:stream,crlfDelay:Infinity})){if(++i===700)setImmediate(()=>c.abort(r));yield l}}finally{left++;stream.destroy()}}
      await rejects(ingest[api](w,lines(),c.signal),r);await sleep(100)
      assert.equal(left,1);assert.ok(stream.closed);await usable(w)
    }finally{fs.rmSync(f)}
  }
  cases[`${api}: stalled TCP stream sharing the signal: prompt, socket closed`]=async w=>{
    const server=net.createServer(s=>{s.on('error',()=>{});s.write(unit[api](0)+'\n')});await new Promise(r=>server.listen(0,'127.0.0.1',r))
    const c=new AbortController(),r=why(),socket=net.connect(server.address().port,'127.0.0.1');addAbortSignal(c.signal,socket);let left=0
    async function* lines(){let rest='';try{for await(const b of socket){rest+=b;const all=rest.split('\n');rest=all.pop();yield* all}}finally{left++}}
    setTimeout(()=>c.abort(r),80);await rejects(ingest[api](w,lines(),c.signal),r);await sleep(50)
    assert.equal(left,1);assert.ok(socket.destroyed);server.close();await usable(w)
  }
  cases[`${api}: a finished producer is not closed when its last value is cancelled`]=async w=>{
    const c=new AbortController(),r=why();let closes=0,n=0
    const src={[Symbol.iterator](){return this},next(){return n++?{done:true,value:never()}:{done:false,value:unit[api](0)}},return(){closes++;return {}}}
    setTimeout(()=>c.abort(r),80);await rejects(ingest[api](w,src,c.signal),r);assert.equal(closes,0,'return() was called after done:true')
  }
  cases[`${api}: two jobs on one signal and one worker`]=async w=>{
    const c=new AbortController(),r=why();let left=0
    async function* g(){try{for(let i=0;;i++){yield unit[api](i);await sleep(1)}}finally{left++}}
    const a=ingest[api](w,g(),c.signal),b=ingest[api](w,g(),c.signal);setTimeout(()=>c.abort(r),60)
    await Promise.all([rejects(a,r),rejects(b,r)]);await sleep(20);assert.equal(left,2);await usable(w)
  }
  cases[`${api}: Readable.from with async source and same signal, abort mid-read`]=async w=>{
    const c=new AbortController(),r=why();let left=0
    async function* g(){try{for(let i=0;;i++){yield unit[api](i);await sleep(3)}}finally{left++}}
    const s=Readable.from(g(),{signal:c.signal});setTimeout(()=>c.abort(r),80)
    await rejects(ingest[api](w,s,c.signal),r);await sleep(50);assert.ok(s.destroyed);assert.equal(left,1)
  }
}
cases['one worker: aborting job A leaves job B and a live snapshot correct']=async w=>{
  const c=new AbortController(),r=why(),kept=await w.prepareRows('rank_keys',[row(9)])
  const slow=async function*(n){for(let i=0;i<n;i++){yield row(i);if(i%50===0)await sleep(1)}}
  const a=w.prepareRows('rank_keys',slow(1e9),c.signal),b=w.prepareRows('rank_keys',slow(1000));setTimeout(()=>c.abort(r),50)
  await rejects(a,r);const s=await b;assert.equal((await s.run()).length,1000);assert.deepEqual(await kept.run(),[9n])
}
cases['one worker: 60 random aborts among concurrent jobs, survivors exact, all cleaned']=async w=>{
  let seed=7;const rnd=n=>(seed=(seed*1103515245+12345)&0x7fffffff)%n
  let opened=0,cleaned=0
  await Promise.all(Array.from({length:60},async(_,j)=>{
    const c=new AbortController(),r=why(),n=100+rnd(300),api=['rows','pages','chunks'][j%3],doomed=j%2
    async function* g(){opened++;try{for(let i=0;i<n;i++){yield unit[api](i);if(i%16===0)await sleep(rnd(3))}}finally{await sleep(rnd(4));cleaned++}}
    if(doomed)setTimeout(()=>c.abort(r),rnd(80))
    let got=0;const p=api==='chunks'?(async()=>{for await(const x of w.chunks('rank_keys',g(),'[]',c.signal))got+=x.length})()
      :ingest[api](w,g(),c.signal).then(async s=>{got=(await s.run()).length;await s.release()})
    const x=await within(outcome(p),8000);assert.notEqual(x,HUNG)
    if(x.error)assert.ok(doomed&&x.error===r);else assert.equal(got,n)
  }))
  await sleep(60);assert.equal(cleaned,opened)
}
cases['chunks: early break waits for slow async cleanup']=async w=>{
  let left=0;async function* g(){try{for(let i=0;;i++)yield page(i,1)}finally{await sleep(80);left++}}
  for await(const x of w.chunks('rank_keys',g())){void x;break}
  assert.equal(left,1);await usable(w)
}
cases['chunks: early break reports a cleanup failure']=async w=>{
  const e=Error('flush failed');async function* g(){try{yield page(0,1);yield page(1,1)}finally{await null;throw e}}
  await rejects((async()=>{for await(const x of w.chunks('rank_keys',g())){void x;break}})(),e)
}
cases['chunks: consumer error wins over a cleanup failure']=async w=>{
  const e=Error('consumer');async function* g(){try{yield page(0,1);yield page(1,1)}finally{throw Error('flush')}}
  await rejects((async()=>{for await(const x of w.chunks('rank_keys',g())){void x;throw e}})(),e)
}
cases['chunks: cleanup that aborts its own controller ends the wait and still finishes']=async w=>{
  const c=new AbortController();let left=0
  async function* g(){try{for(let i=0;;i++)yield page(i,1)}finally{c.abort();await sleep(60);left++}}
  for await(const x of w.chunks('rank_keys',g(),'[]',c.signal)){void x;break}
  assert.equal(left,0);await sleep(150);assert.equal(left,1)
}
cases['chunks: abort while consumer is busy, then loop reports the reason']=async w=>{
  const c=new AbortController(),r=why();let left=0;async function* g(){try{for(let i=0;;i++)yield page(i,1)}finally{left++}}
  await rejects((async()=>{for await(const x of w.chunks('rank_keys',g(),'[]',c.signal)){void x;c.abort(r);await w.prepareRows('rank_keys',[row(1)]);await sleep(20);assert.equal(left,1)}})(),r)
}
cases['chunks: abort on a paused iterator nobody resumes still closes the producer']=async w=>{
  const c=new AbortController();let left=0;async function* g(){try{for(let i=0;;i++)yield page(i,1)}finally{left++}}
  await w.chunks('rank_keys',g(),'[]',c.signal).next();c.abort(why());await sleep(20);assert.equal(left,1)
}
cases['chunks: feeding one worker from chunks of another, one abort']=async (w,make)=>{
  const w2=make(),c=new AbortController(),r=why();let left=0
  async function* g(){try{for(let i=0;;i++){yield page(i,3);await sleep(1)}}finally{left++}}
  async function* mid(){try{for await(const keys of w2.chunks('rank_keys',g(),'[]',c.signal))yield page(Number(keys[0]),2)}finally{left+=10}}
  setTimeout(()=>c.abort(r),80);await rejects(ingest.chunks(w,mid(),c.signal),r);await sleep(40);assert.equal(left,11);await w2.close()
}
cases['start-up abort with a documented shared-signal file stream does not crash']=async w=>{
  const c=new AbortController(),r=why(),s=fs.createReadStream(fileURLToPath(import.meta.url),{signal:c.signal,encoding:'utf8'})
  const p=w.prepareRows('rank_keys',s,c.signal);c.abort(r);await rejects(p,r);await sleep(50)
}
cases['process exits by itself after close, with a stuck producer']=async w=>{
  const c=new AbortController(),r=why();setTimeout(()=>c.abort(r),50)
  await rejects(w.prepareRows('rank_keys',(async function*(){yield row(0);await never()})(),c.signal),r);await w.close();return 'exit'
}
cases['aborted jobs do not grow the main heap']=async w=>{
  const c=new AbortController();const go=async n=>{for(let i=0;i<n;i++){const k=new AbortController();const p=outcome(w.prepareRows('rank_keys',(async function*(){yield row(0);await never()})(),AbortSignal.any([c.signal,k.signal])));await null;k.abort();await p}}
  await go(200);await usable(w);globalThis.gc();const a=process.memoryUsage().heapUsed;await go(1000);await usable(w);await sleep(20);globalThis.gc()
  const grown=(process.memoryUsage().heapUsed-a)/1048576;assert.ok(grown<4,`heap grew ${grown.toFixed(1)} MiB`)
}
cases['worker thread exits unexpectedly mid-read: reported, producer closed']=async (w,make,arm)=>{
  const {Worker}=await import('node:worker_threads');let thread;const post=Worker.prototype.postMessage
  Worker.prototype.postMessage=function(...a){thread=this;return Reflect.apply(post,this,a)}
  let left=0;async function* g(){try{for(let i=0;;i++){yield row(i);await sleep(1)}}finally{left++}}
  setTimeout(()=>thread.terminate(),80);await rejects(w.prepareRows('rank_keys',g()),/exited/);await sleep(20);assert.equal(left,1)
}

if(process.argv[2]) {
  const [,,name,dir]=process.argv,arm=dir
  const {createBatchWorker}=await import(pathToFileURL(join(dir,'crk_worker.js')))
  const make=()=>createBatchWorker('Gallery.js'), w=make()
  try {
    // Mid-read cases use timers, so the worker must already be running.
    if(!name.includes('start-up'))await usable(w)
    const r=await cases[name](w,make,arm)
    console.log('OK');if(r!=='exit'){await w.close();process.exit(0)}
  } catch(e) { console.log('BAD '+String(e.message).split('\n')[0]);process.exit(1) }
} else {
  const dir=fs.mkdtempSync(join(tmpdir(),'cork-sources-'))
  fs.writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  build(source,{out:dir,batch:true})
  if(process.env.CORK_WORKER)fs.copyFileSync(process.env.CORK_WORKER,join(dir,'crk_worker.js'))
  const names=Object.keys(cases);let next=0,failed=0
  const run=name=>new Promise(done=>{
    const p=spawn(process.execPath,['--expose-gc','--unhandled-rejections=strict',fileURLToPath(import.meta.url),name,dir])
    let out='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>out+=x)
    const timer=setTimeout(()=>p.kill('SIGKILL'),30000)
    p.on('close',(code,signal)=>{clearTimeout(timer);done(code===0&&out.startsWith('OK')?'':(signal??'')+' '+out.slice(0,400))})
  })
  await Promise.all(Array.from({length:Math.min(4,availableParallelism())},async()=>{while(next<names.length){
    const name=names[next++],problem=await run(name)
    if(problem){failed++;console.log('- '+name+'\n  '+problem)}
  }}))
  fs.rmSync(dir,{recursive:true,force:true})
  console.log(JSON.stringify({total:names.length,passed:names.length-failed,failed}))
  if(failed)process.exitCode=1
}
