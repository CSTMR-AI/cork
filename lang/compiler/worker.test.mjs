import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from './build.mjs'
import {source} from '../../scripts/benchmarks/gallery.mjs'

async function fixture(t,opts={}) {
  const out=mkdtempSync(join(tmpdir(),'cork-worker-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  writeFileSync(join(out,'package.json'),'{"type":"module"}')
  const {path}=build(source,{out,batch:true,sourceMap:true,...opts})
  return {out,m:await import(pathToFileURL(path)),js:readFileSync(path,'utf8')}
}
const tile={title:'Blue',key:1,rank:5,visible:true}

test('worker snapshots validate rows, isolate concurrent calls and release deterministically',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  assert.throws(()=>createBatchWorker('../Gallery.js'),TypeError)
  const worker=createBatchWorker('Gallery.js')
  try {
    await assert.rejects(worker.prepare('search','[bad input'),/^Error: invalid JSON$/)
    await assert.rejects(worker.prepare('search',JSON.stringify([{...tile,rank:0.5}])),/rank/)
    await assert.rejects(worker.prepare('search',JSON.stringify([{...tile,more:1}])),/exact data shape/)
    await assert.rejects(worker.prepare('highlight','[]'),/List-first/)
    await assert.rejects(worker.prepare('constructor','[]'),/List-first/)
    let reads=0
    await assert.rejects(worker.prepare('search',{get x(){reads++}}),/string/)
    assert.equal(reads,0)
    const a=await worker.prepare('search',JSON.stringify([tile]))
    const b=await worker.prepare('search',JSON.stringify([{...tile,key:2}]))
    await assert.rejects(a.run('[]'),/wrong number/)
    await assert.rejects(a.run('[1]'),/Text/)
    const results=await Promise.all([a.run('["blue"]'),b.run('["blue"]'),a.run('["red"]')])
    assert.deepEqual(results,[[1n],[2n],[]])
    results[0].push(3n)
    assert.deepEqual(await a.run('["blue"]'),[1n])
    await Promise.all([a.release(),a.release()])
    await assert.rejects(a.run('["blue"]'),/released/)
    const pending=b.run('["blue"]')
    const closing=worker.close()
    await assert.rejects(pending,/closed/)
    await closing
    await assert.rejects(b.run('["blue"]'),/closed/)
  } finally { await worker.close() }
})

test('direct text helpers preserve optional matches and low frame fallback',async t=>{
  const {m,js}=await fixture(t)
  assert.match(js,/R\.batchIndex\(/)
  const texts=['İ🌱Cafe\u0301','☕','𐐀','a','', '🧑‍🎨abc']
  for (const q of ['','☕','café','𐐨','a','🎨'])
    assert.deepEqual(m.$batch.highlight(texts,q),texts.map(s=>m.highlight(s,q)))
  const limited=await fixture(t,{maxFrames:1})
  assert.doesNotMatch(limited.js,/R\.batchIndex\(/)
  assert.throws(()=>limited.m.$batch.highlight(texts,'x'),/frame limit/)
  const ordinary=await fixture(t,{batch:false})
  assert.equal(existsSync(join(ordinary.out,'crk_worker.js')),false)
})

test('mapped scalar arrays are fresh and optimized snapshots check all own descriptors',async t=>{
  const {m}=await fixture(t)
  const query=m.$batch.rank_keys.prepare([tile])
  query()[0]=5n
  assert.deepEqual(query(),[1n])
  let reads=0
  assert.throws(()=>m.$batch.rank_keys.prepare([{...tile,get title(){reads++}}]),TypeError)
  assert.equal(reads,0)
  assert.throws(()=>m.$batch.rank_keys.prepare([Object.create(tile)]),/plain data/)
  assert.throws(()=>m.$batch.rank_keys.prepare([Object.defineProperty({...tile},'hidden',{value:true})]),/shape/)
  assert.deepEqual(m.$batch.echo([[Object.assign(Object.create(null),tile)]]),[[{...tile,rank:5n,key:1n}]])
})

test('worker startup failures reject pending and future requests',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  assert.throws(()=>createBatchWorker('crk_worker.js'),TypeError)
  const worker=createBatchWorker('Missing.js')
  try {
    await assert.rejects(worker.prepare('search','[]'),/Missing/)
    await assert.rejects(worker.prepare('search','[]'),/Missing/)
  } finally { await worker.close() }
})

test('record maps copy nested values and complex pattern helpers retain scheduling',async t=>{
  const out=mkdtempSync(join(tmpdir(),'cork-fallback-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  const file=join(out,'Fallback.crk')
  writeFileSync(file,`module Fallback export (Row(..), copy, flags)
type Row = { units: Int, title: Text }
copy : List(Row) -> List(Row)
copy(xs) = map(xs, x -> x)
pick : (Maybe(Int), Bool) -> Int
pick(None, _) = 0
pick(Some(i), true) = i
pick(Some(_), false) = 0
flags : (List(Text), Bool) -> List(Int)
flags(xs, flag) = map(xs, s -> pick(text_index(s, "x"), flag))
`)
  const {path}=build(file,{out,batch:true})
  const m=await import(pathToFileURL(path))
  const copy=m.$batch.copy.prepare([{units:9,title:'A'}])
  copy()[0].title='B'
  assert.deepEqual(copy(),[{units:9n,title:'A'}])
  const json=m.$batch.copy.prepareJSON('[{"title":"A","units":9}]')
  json()[0].units=0n
  assert.deepEqual(json(),[{units:9n,title:'A'}])
  const pick=m.$batch.flags.prepare(['🌱x','z'])
  assert.deepEqual(pick(false),[0n,0n])
  assert.deepEqual(pick(true),[1n,0n])
})

test('worker declarations require JSON text and narrowable results',async t=>{
  const {out}=await fixture(t)
  writeFileSync(join(out,'use.mts'),`import {createBatchWorker} from './crk_worker.js'
import {$batch} from './Gallery.js'
const tip: string | null=$batch.search.guide({node:true,json:true,responsive:true}).example
// @ts-expect-error explicit boolean confirmation required
$batch.search.guide({independent:'true'})
const prepared=$batch.search.prepareJSON('[]')
const ranked: ReadonlyArray<bigint>=$batch.rank_keys.reuse(prepared)()
const client=createBatchWorker('Gallery.js')
for await(const part of client.chunks('rank_keys',['[]'])) { const checked: unknown=part }
const query=await client.prepare('search','[]')
await (await client.prepare('search','[]','paged')).release()
// @ts-expect-error reject unsupported transfer policies
await client.prepare('search','[]','other')
await (await client.prepareRows('rank_keys', ['{}'])).release()
// @ts-expect-error input records must be JSON text
await client.prepareRows('rank_keys',[{}])
const stopReading={throwIfAborted(){}}
await (await client.preparePages('rank_keys',['[]'],stopReading)).release()
for await(const part of client.chunks('rank_keys',['[]'],'[]',stopReading)) { const checked: unknown=part }
const paged=await client.preparePages('search',['[]'])
await paged.release()
// @ts-expect-error pages require JSON strings
await client.preparePages('search',[{}])
const result: unknown=await query.run('["blue"]')
const other: unknown=await query.runWith('rank_keys')
// @ts-expect-error arguments must be JSON text
await query.runWith('filter_keys',[])
// @ts-expect-error data must be encoded
await client.prepare('search',[])
// @ts-expect-error dynamic module results require narrowing
const unchecked: bigint[]=await query.run()
await query.release()
await client.close()
`)
  if (process.env.CRK_TSC) execFileSync(process.env.CRK_TSC,
    ['--strict','--noEmit','--module','NodeNext','--target','ES2022','use.mts'],{cwd:out,stdio:'inherit'})
  else t.diagnostic('Set CRK_TSC for strict checks')
})

test('batch record validation inspects symbols, hidden fields and proxy traps',async t=>{
  const {m}=await fixture(t)
  const read=row=>m.$batch.filter_keys([[row]],'blue')
  assert.throws(()=>read({...tile,[Symbol('extra')]:1}),/shape/)
  assert.throws(()=>read(Object.defineProperty({...tile},'hidden',{value:0})),/shape/)
  const hidden=Object.defineProperty({...tile},'key',{enumerable:false})
  assert.deepEqual(read(hidden),[[1n]])
  let keys=0
  const proxy=new Proxy(tile,{
    ownKeys(target){keys++;return Reflect.ownKeys(target)},
    get(){throw new Error('ordinary property access')}
  })
  assert.deepEqual(read(proxy),[[1n]])
  assert.equal(keys,1)
  assert.throws(()=>read(new Proxy({...tile,[Symbol()]:false},{})),/shape/)
})

test('batch stable ranking keeps equal keys in order across the bucket limit',async t=>{
  const {m}=await fixture(t)
  for(const distinct of [1,43,255,256,257,1000]) {
    const rows=Array.from({length:2000},(_,key)=>({...tile,key,
      rank:BigInt((key*37)%distinct-128)*10n**30n}))
    const expected=rows.toSorted((a,b)=>a.rank<b.rank?-1:a.rank>b.rank?1:0).map(x=>BigInt(x.key))
    const rank=m.$batch.rank_keys.prepare(rows)
    assert.deepEqual(rank(),expected)
    assert.deepEqual(rank(),expected)
  }
})

test('worker partitions respect backpressure, release on failure and allow reuse',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  let reads=0,ended=false
  async function* source() {
    try {
      for(let i=0;i<4;i++){reads++;yield JSON.stringify([{...tile,key:i}])}
    } finally {ended=true}
  }
  try {
    for await(const ids of worker.chunks('filter_keys',source(),'["blue"]')) {
      assert.deepEqual(ids,[0n])
      break
    }
    assert.equal(reads,1)
    assert.equal(ended,true)
    const consume=async parts=>Array.fromAsync(worker.chunks('rank_keys',parts))
    await assert.rejects(consume(['[]','[{}]']),/shape/)
    await assert.rejects(consume('[]'),/sequence/)
    await assert.rejects(Array.fromAsync(worker.chunks('filter_keys',['[]'],'[0]')),/Text/)
    assert.deepEqual(await consume(source()),[[0n],[1n],[2n],[3n]])
    assert.deepEqual(await consume([]),[])
  } finally {await worker.close()}
})

test('batch guidance is advisory, type-aware and rejects unsafe partition assumptions',async t=>{
  const {m,out}=await fixture(t)
  const guide=m.$batch.filter_keys.guide
  const host={node:true,json:true}
  assert.equal(guide().mode,'ordinary')
  assert.equal(guide({repeated:true}).mode,'prepared')
  assert.equal(guide({responsive:true}).mode,'blocked')
  assert.equal(guide({...host,bounded:true}).mode,'blocked')
  assert.equal(m.$batch.rank_keys.guide({...host,bounded:true}).example,null)
  assert.equal(m.$batch.highlight.guide({...host,responsive:true}).mode,'blocked')
  assert.throws(()=>guide({independent:1}),/boolean/)
  assert.throws(()=>guide({get node(){throw Error('getter')}}),/own data property/)
  assert.throws(()=>guide({rows:[]}),/workload flags/)
  const examples=[
    guide(),guide({repeated:true}),guide({json:true}),
    guide({...host,responsive:true}),guide({...host,bounded:true,independent:true})
  ]
  assert.deepEqual(examples.map(x=>x.mode),['ordinary','prepared','prepared','worker','partitioned'])
  // Run the compiler's own example fragments as isolated ESM blocks.
  const path=join(out,'examples.mjs')
  writeFileSync(path,`import * as app from './Gallery.js'
import {createBatchWorker} from './crk_worker.js'
const input=[${JSON.stringify(tile)}], rows=input, rowsJson=JSON.stringify(rows), pages=[rowsJson]
const args=['blue'], argsJson=JSON.stringify(args)
export const results=[]
const consume=x=>results.push(x)
const worker=createBatchWorker('Gallery.js')
try {
${examples.map(({example},i)=>{
    const lines=example.split('\n')
    if(i<3) lines.push('consume('+lines.pop()+')')
    return '{'+lines.join('\n')+'}'
  }).join('\n')}
} finally { await worker.close() }`)
  const {results}=await import(pathToFileURL(path))
  assert.deepEqual(results,Array.from({length:5},()=>[1n]))
})

test('ordinary, batch and clean rollback agree on mixed exact ranks and errors',async t=>{
  const root=mkdtempSync(join(tmpdir(),'cork-roll-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const wide=2n**100n
  const ranks=[...Array.from({length:300},(_,i)=>BigInt(300-i)),
    wide+1n,wide,100n,-wide,2n**53n,2n**53n-1n,-wide-1n,wide,2n**53n+1n]
  const rows=ranks.map((rank,key)=>({...tile,key,rank}))
  const want=rows.toSorted((a,b)=>a.rank<b.rank?-1:a.rank>b.rank?1:0).map(x=>BigInt(x.key))
  const snapshots=[]
  for(const phase of ['ordinary','batch','rollback']) {
    const out=join(root,phase),batch=phase==='batch'
    const {path}=build(source,{out,batch})
    writeFileSync(join(out,'package.json'),'{"type":"module"}')
    const api=await import(pathToFileURL(path))
    assert.deepEqual(api.rank_keys(rows),want)
    assert.throws(()=>api.rank_keys([{...tile,rank:0.25}]),TypeError)
    assert.equal(existsSync(join(out,'crk_worker.js')),batch)
    if(batch) {
      assert.deepEqual(api.$batch.rank_keys.prepare(rows)(),want)
      assert.throws(()=>api.$batch.rank_keys.prepare([{...tile,rank:0.25}]),TypeError)
    } else {
      assert.equal(api.$batch,undefined)
      snapshots.push(['Gallery.js','Gallery.d.ts','crk_runtime.js','crk_runtime.d.ts'].map(f=>readFileSync(join(out,f))))
    }
  }
  assert.deepEqual(snapshots[0],snapshots[1])
})

test('paged ingestion publishes only a completed global snapshot, including across sort boundaries',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const rows=[3,1,2,1].map((rank,key)=>({...tile,key,rank}))
  const pages=[JSON.stringify(rows.slice(0,2)),'[]',JSON.stringify(rows.slice(2))]
  try {
    const [a,b]=await Promise.all([worker.preparePages('rank_keys',pages),worker.preparePages('rank_keys',[])])
    assert.deepEqual(await a.run(),[1n,3n,2n,0n])
    assert.deepEqual(await b.run(),[])
    const copy=await a.runWith('echo')
    copy[0].rank=0n
    assert.deepEqual(await a.run(),[1n,3n,2n,0n])
    await Promise.all([a.release(),a.release(),b.release()])
    await assert.rejects(a.run(),/released/)
    let ended=false
    async function* invalid() {
      try {yield pages[0];yield '[broken';throw Error('read past invalid page')}
      finally {ended=true}
    }
    await assert.rejects(worker.preparePages('rank_keys',invalid()),/^Error: invalid JSON$/)
    assert.equal(ended,true)
    await assert.rejects(worker.preparePages('rank_keys',pages[0]),/sequence/)
    await assert.rejects(worker.preparePages('rank_keys',[pages[0],'[{}]']),/shape/)
    await assert.rejects(worker.preparePages('highlight',[]),/List-first/)
    await assert.rejects(worker.preparePages('rank_keys',[JSON.stringify([{...tile,rank:0.25}])]),/rank/)
    await assert.rejects(worker.preparePages('rank_keys',[JSON.stringify([{...tile,title:'\ud800'}])]),/Text/)
    async function* failed(){yield pages[0];throw Error('source stopped')}
    await assert.rejects(worker.preparePages('rank_keys',failed()),/source stopped/)
    let reads=0
    const unsafe={get title(){reads++;return 'hidden'}}
    await assert.rejects(worker.preparePages('rank_keys',[unsafe]),/string/)
    await assert.rejects(Array.fromAsync(worker.chunks('rank_keys',[unsafe])),/string/)
    assert.equal(reads,0)
    assert.deepEqual(await Array.fromAsync(worker.chunks('rank_keys',pages)),[[1n,0n],[],[3n,2n]])
  } finally {await worker.close()}
})

test('flat snapshots never invoke accessors, including missing and inherited fields',async t=>{
  const {m}=await fixture(t)
  const read=row=>m.$batch.filter_keys.prepare([row])
  const fail=()=>assert.fail('user code ran')
  for(const descriptor of [{get:fail},{set:fail},{get:undefined,set:undefined}]) {
    const row=Object.defineProperty({...tile},'key',descriptor)
    assert.throws(()=>read(row),/own data property key/)
  }
  const missing={...tile,other:1}
  delete missing.key
  assert.throws(()=>read(missing),/own data property key/)
  assert.throws(()=>read({...tile,key:undefined}),/key/)
  const row=Object.assign(Object.create(null),tile)
  const query=read(row)
  Object.defineProperty(row,'title',{get:fail})
  assert.deepEqual(query('blue'),[1n])
})

test('large worker inputs retain exact parsing, global errors, order and cleanup',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const rows=Array.from({length:10},(_,key)=>({...tile,key,title:'x'.repeat(1024*1024)+'🪴',rank:key%2}))
  try {
    for(const suffix of ['', '},{"nested":true},{', '},{']) {
      rows[0].title+='x'+suffix
      const snapshot=await worker.prepare('rank_keys',JSON.stringify(rows),'paged')
      try { assert.deepEqual(await snapshot.run(),[0n,2n,4n,6n,8n,1n,3n,5n,7n,9n]) }
      finally {await snapshot.release()}
    }
    const text=JSON.stringify(rows)
    const whole=await worker.prepare('rank_keys',text)
    try { assert.deepEqual(await whole.run(),[0n,2n,4n,6n,8n,1n,3n,5n,7n,9n]) }
    finally { await whole.release() }
    await assert.rejects(worker.prepare('rank_keys',text.slice(0,-1)+',]','paged'),/^Error: invalid JSON$/)
    rows[9].rank=0.25
    await assert.rejects(worker.prepare('rank_keys',JSON.stringify(rows),'paged'),/\[9\].rank/)
    await assert.rejects(worker.prepare('rank_keys','[]','other'),/transfer/)
    const empty=await worker.prepare('rank_keys','[]','paged')
    assert.deepEqual(await empty.run(),[])
    await empty.release()
  } finally {await worker.close()}
})

test('flat batch arrays retain dense own data and proxy semantics',async t=>{
  const {m}=await fixture(t)
  const read=rows=>m.$batch.filter_keys.prepare(rows)('blue')
  const fail=()=>assert.fail('array accessor or proxy get invoked')
  for(const desc of [{get:fail},{set:fail},{get:undefined,set:undefined}])
    assert.throws(()=>read(Object.defineProperty([tile],0,desc)),/own data property 0/)
  const sparse=Object.assign(new Array(1),{extra:tile})
  assert.throws(()=>read(sparse),/own data property 0/)
  assert.throws(()=>read(Object.assign([tile],{[Symbol()]:1})),/shape/)
  assert.deepEqual(read(Object.defineProperty([tile],0,{enumerable:false})),[1n])
  assert.deepEqual(read(new Proxy([tile],{get:fail})),[1n])
})

test('row streams are bounded, atomic, ordered, cancellable and reusable after errors',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const rows=Array.from({length:390},(_,key)=>({...tile,key,rank:key%3}))
  const lines=rows.map(r=>JSON.stringify(r))
  try {
    const snapshot=await worker.prepareRows('rank_keys',lines)
    const expected=rows.toSorted((a,b)=>a.rank-b.rank).map(r=>BigInt(r.key))
    const result=await snapshot.run()
    assert.deepEqual(result,expected)
    result.pop()
    assert.deepEqual(await snapshot.run(),expected)
    await snapshot.release()
    let pulled=0,closed=false
    async function* bad() {
      try { for(const [i,line] of lines.entries()) { pulled++; yield i===129?'private-invalid':line } }
      finally {closed=true}
    }
    await assert.rejects(worker.prepareRows('rank_keys',bad()),/^Error: invalid JSON at row 129$/)
    assert.equal(pulled,256)
    assert.ok(closed)
    await assert.rejects(worker.prepareRows('rank_keys',[lines[0]+','+lines[1]]),/invalid JSON/)
    await assert.rejects(worker.prepareRows('rank_keys',[...lines,'{}']),/row 390: .*shape/)
    await assert.rejects(worker.prepareRows('rank_keys',[{get title(){assert.fail()}}]),/record text/)
    const controller=new AbortController()
    async function* cancelled() {
      yield* lines.slice(0,128)
      controller.abort()
      yield lines[128]
    }
    await assert.rejects(worker.prepareRows('rank_keys',cancelled(),controller.signal),{name:'AbortError'})
    const empty=await worker.prepareRows('rank_keys',[])
    assert.deepEqual(await empty.run(),[])
    await empty.release()
  } finally {await worker.close()}
})

test('adaptive ranking keeps wide keys, ties and independent results across each cutoff',async t=>{
  const {m}=await fixture(t)
  for(const [count,distinct] of [[8192,257],[16384,511],[16384,512],[16384,513],[16384,16384]]) {
    const rows=Array.from({length:count},(_,key)=>{
      const r=BigInt((key*7919)%distinct)-128n
      return {...tile,key,rank:r%3n===0n?r*10n**31n:r}
    })
    const expected=rows.toSorted((a,b)=>a.rank<b.rank?-1:a.rank>b.rank?1:a.key-b.key).map(r=>BigInt(r.key))
    const snapshot=m.$batch.rank_keys.prepare(rows)
    const result=snapshot()
    assert.deepEqual(result,expected)
    result.reverse()
    assert.deepEqual(snapshot(),expected)
    assert.deepEqual(m.$batch.filter_keys.reuse(snapshot)('blue'),rows.map(r=>BigInt(r.key)))
  }
})

test('stalled async record pulls reject promptly on abort or worker close', {timeout:10000},async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  try {
    for(const action of ['abort','close']) {
      const controller=new AbortController()
      const {signal}=controller
      const started=Promise.withResolvers(),pending=Promise.withResolvers()
      let pulls=0,returns=0
      const stalled={
        [Symbol.asyncIterator]() {return this},
        next() {
          if (pulls++<128) return Promise.resolve({value:JSON.stringify(tile),done:false})
          started.resolve()
          return pending.promise
        },
        return() {returns++;return new Promise(()=>{})}
      }
      const result=worker.prepareRows('rank_keys',stalled,signal)
      const rejected=assert.rejects(result,action==='abort'?{name:'AbortError'}:/closed/)
      await started.promise
      if(action==='abort') controller.abort()
      else await worker.close()
      await rejected
      assert.equal(returns,1)
      assert.equal(pulls,129)
      assert.equal(getEventListeners(signal,'abort').length,0)
      pending.reject(new Error('late upstream failure'))
      if(action==='abort') {
        const snap=await worker.prepareRows('rank_keys',[JSON.stringify(tile)])
        assert.deepEqual(await snap.run(),[1n])
        await snap.release()
      }
    }
  } finally {await worker.close()}
})

test('async record snapshots keep first-error order and clean up signal listeners',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  const {signal}=new AbortController()
  const encode=i=>JSON.stringify({...tile,key:i,rank:-i})
  async function* lines() { for(let i=0;i<513;i++) yield encode(i) }
  async function* invalid() { yield encode(0); yield '{}'; yield 'bad syntax' }
  try {
    await assert.rejects(worker.prepareRows('rank_keys',invalid(),signal),/row 1: .*shape/)
    assert.equal(getEventListeners(signal,'abort').length,0)
    const snapshot=await worker.prepareRows('rank_keys',lines(),signal)
    assert.equal(getEventListeners(signal,'abort').length,0)
    assert.deepEqual(await snapshot.run(),Array.from({length:513},(_,i)=>BigInt(512-i)))
    await snapshot.release()
  } finally {await worker.close()}
})

test('record abort during pull and thrown result accessors leave the worker reusable',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  try {
    for(const at of [0,127,128,255,null]) {
      const controller=new AbortController()
      let pulls=0,returns=0
      const source={
        [Symbol.asyncIterator]() {return this},
        next() {
          if(at===null) return {get done(){throw Error('producer failure')}}
          if(pulls++===at) controller.abort()
          return Promise.resolve({done:false,value:JSON.stringify(tile)})
        },
        return() { returns++; throw Error('secondary failure') }
      }
      await assert.rejects(worker.prepareRows('rank_keys',source,controller.signal),
        at===null?/producer failure/:{name:'AbortError'})
      assert.equal(returns,1)
      assert.equal(getEventListeners(controller.signal,'abort').length,0)
    }
    const snap=await worker.prepareRows('rank_keys',[JSON.stringify(tile)])
    assert.deepEqual(await snap.run(),[1n])
    await snap.release()
  } finally {await worker.close()}
})

test('stalled page and chunk pulls obey abort and shutdown without over-reading',{timeout:15000},async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  for(const chunks of [false,true]) for(const closing of [false,true]) {
    const worker=createBatchWorker('Gallery.js')
    const controller=new AbortController(),{signal}=controller
    const pending=Promise.withResolvers(),started=Promise.withResolvers()
    let reads=0,returns=0
    const source={
      [Symbol.asyncIterator](){return this},
      next(){
        if(!reads++) return Promise.resolve({done:false,value:JSON.stringify([tile])})
        started.resolve()
        return pending.promise
      },
      return(){returns++;return new Promise(()=>{})}
    }
    try {
      const iterator=chunks && worker.chunks('rank_keys',source,'[]',signal)
      if(chunks) {
        assert.deepEqual(await iterator.next(),{done:false,value:[1n]})
        assert.equal(reads,1)
      }
      const result=chunks?iterator.next():worker.preparePages('rank_keys',source,signal)
      const rejected=assert.rejects(result,closing?/closed/:{name:'AbortError'})
      await started.promise
      if(closing) await worker.close()
      else controller.abort()
      await rejected
      pending.reject(Error('late page rejection'))
      assert.equal(reads,2)
      assert.equal(returns,1)
      assert.equal(getEventListeners(signal,'abort').length,0)
      if(!closing) {
        const snap=await worker.preparePages('rank_keys',[JSON.stringify([tile])])
        try {assert.deepEqual(await snap.run(),[1n])} finally {await snap.release()}
        await assert.rejects(worker.preparePages('rank_keys',source,signal),{name:'AbortError'})
        assert.equal(reads,2)
      }
    } finally {await worker.close()}
  }
})

test('paused chunks detach on cancellation and read iterator hooks once',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  try {
    let opens=0,nextLookups=0,returns=0,pulls=0
    const page=JSON.stringify([tile])
    const parts={
      get [Symbol.asyncIterator](){opens++;return function(){return this}},
      get next(){nextLookups++;return function(){pulls++;return Promise.resolve({done:false,value:page})}},
      return(){returns++;return new Promise(()=>{})}
    }
    const controller=new AbortController(),{signal}=controller
    const iter=worker.chunks('rank_keys',parts,'[]',signal)
    for(let i=0;i<2;i++) assert.deepEqual((await iter.next()).value,[1n])
    controller.abort()
    assert.equal(getEventListeners(signal,'abort').length,0)
    await assert.rejects(iter.next(),{name:'AbortError'})
    assert.deepEqual([opens,nextLookups,returns,pulls],[1,1,1,2])
    let lookups=0
    const sync={
      get [Symbol.asyncIterator](){lookups++;return undefined},
      *[Symbol.iterator](){yield page}
    }
    assert.deepEqual(await Array.fromAsync(worker.chunks('rank_keys',sync)),[[1n]])
    assert.equal(lookups,1)
  } finally {await worker.close()}
})

test('chunk cancellation preserves producer errors and rejects malformed close results',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  try {
    let calls=0
    const source={
      [Symbol.asyncIterator](){return this},
      get next(){throw Error('cannot read next')},
      return(){calls++;return Promise.resolve(0)}
    }
    await assert.rejects(worker.preparePages('rank_keys',source),/cannot read next/)
    assert.equal(calls,1)
    Object.defineProperty(source,'next',{value:async()=>({value:'[]',done:false})})
    const parts=worker.chunks('rank_keys',source)
    await parts.next()
    await assert.rejects(parts.return(),TypeError)
    assert.equal(calls,2)
  } finally {await worker.close()}
})

test('flat batch readers check each field before later reads and keep indexed errors',async t=>{
  const {m}=await fixture(t)
  const read=items=>m.$batch.filter_keys.prepare(items)('blue')
  const seen=[]
  const item=new Proxy({...tile,title:'\ud800'},{
    get(){assert.fail('unexpected get')},
    getOwnPropertyDescriptor(target,key){seen.push(key);return Reflect.getOwnPropertyDescriptor(target,key)}
  })
  assert.throws(()=>read([tile,item]),/\[1\]\.title/)
  assert.deepEqual(seen,['key','title'])
  const huge=2n**100n
  assert.deepEqual(read([{...tile,key:huge}]),[huge])
  for(const [key,value] of [['key',2**53],['rank',0.5],['visible',1],['title',false]])
    assert.throws(()=>read([{...tile,[key]:value}]),e=>e instanceof TypeError && e.message.includes('[0].'+key))
  const hidden=Object.defineProperty([tile],'other',{value:true})
  assert.throws(()=>read(hidden),/shape/)
  let traps=0
  const rows=new Proxy([tile],{
    get(){assert.fail('unexpected get')},
    ownKeys(target){traps++;return Reflect.ownKeys(target)}
  })
  assert.deepEqual(read(rows),[1n])
  assert.equal(traps,1)
})

for(const method of ['prepareRows','preparePages','chunks']) {
  test(`${method} closes the producer on polling-only cancellation`,async t=>{
    const {out}=await fixture(t)
    const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
    const worker=createBatchWorker('Gallery.js')
    const reason=Error('cancelled before yield')
    let cancelled=false,cleaned=0
    const signal={throwIfAborted(){if(cancelled) throw reason}}
    async function* pages(){
      try {cancelled=true;yield method==='prepareRows'?JSON.stringify(tile):'[]'} finally {cleaned++}
    }
    const parts=pages()
    const end=t.mock.method(parts,'return')
    try {
      const result=method==='chunks'?worker.chunks('rank_keys',parts,'[]',signal).next()
        :worker[method]('rank_keys',parts,signal)
      await assert.rejects(result,error=>error===reason)
      assert.deepEqual([end.mock.callCount(),cleaned],[1,1])
    } finally {await worker.close()}
  })

  test(`${method} preserves invalid JSON despite stalled cleanup`,async t=>{
    const {out}=await fixture(t)
    const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
    const {Worker}=await import('node:worker_threads')
    const worker=createBatchWorker('Gallery.js')
    const post=t.mock.method(Worker.prototype,'postMessage')
    let returns=0,timer
    const parts={
      [Symbol.asyncIterator](){return this},
      async next(){return {done:false,value:method==='prepareRows'?'broken':'[broken'}},
      return(){returns++;return new Promise(()=>{})}
    }
    try {
      const result=method==='chunks'?worker.chunks('rank_keys',parts).next()
        :worker[method]('rank_keys',parts)
      const timeout=new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('still waiting for producer cleanup')),2000)
      })
      await assert.rejects(Promise.race([result,timeout]),
        method==='prepareRows'?/^Error: invalid JSON at row 0$/:/^Error: invalid JSON$/)
      assert.equal(returns,1)
      if(method!=='chunks') {
        const messages=post.mock.calls.map(call=>call.arguments[0])
        assert.deepEqual(messages.map(m=>m.op),['begin',method==='prepareRows'?'rows':'append','release'])
        assert.equal(messages[2].key,messages[0].id)
      }
    } finally {clearTimeout(timer);await worker.close()}
  })
}

test('breaking chunks after polling-only cancellation closes the producer once without throwing',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const reason=Error('cancelled by consumer')
  let cancelled=false,cleaned=0,breakError
  const signal={throwIfAborted(){if(cancelled) throw reason}}
  async function* pages(){
    try {yield JSON.stringify([tile])} finally {cleaned++}
  }
  const parts=pages()
  const end=t.mock.method(parts,'return')
  try {
    for await (const result of worker.chunks('rank_keys',parts,'[]',signal)) {
      assert.deepEqual(result,[1n])
      cancelled=true
      break
    }
  } catch (error) {breakError=error}
  finally {await worker.close()}
  assert.deepEqual([breakError,end.mock.callCount(),cleaned],[undefined,1,1])
})

for(const cleanup of ['stalled','throwing']) test(`cancelled chunk return detaches ${cleanup} producer cleanup`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const reason=Error('cancelled by consumer')
  let cancelled=false,returns=0,timer
  const signal={throwIfAborted(){if(cancelled) throw reason}}
  const parts={
    [Symbol.asyncIterator](){return this},
    async next(){return {done:false,value:'[]'}},
    return(){
      returns++
      if(cleanup==='throwing') throw Error('cleanup failed')
      return new Promise(()=>{})
    }
  }
  try {
    const iter=worker.chunks('rank_keys',parts,'[]',signal)
    assert.deepEqual(await iter.next(),{done:false,value:[]})
    cancelled=true
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('still waiting for producer cleanup')),2000)
    })
    assert.deepEqual(await Promise.race([iter.return(),timeout]),{done:true,value:undefined})
  } finally {clearTimeout(timer);await worker.close()}
  assert.equal(returns,1)
})

for(const method of ['preparePages','chunks']) test(`${method} accepts callable async iterator results`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const steps=[Object.assign(()=>{},{done:false,value:JSON.stringify([tile])}),
    Object.assign(()=>{},{done:true})]
  const parts={
    [Symbol.asyncIterator](){return this},
    async next(){return steps.shift()}
  }
  try {
    if(method==='chunks') assert.deepEqual(await Array.fromAsync(worker.chunks('rank_keys',parts)),[[1n]])
    else {
      const snapshot=await worker.preparePages('rank_keys',parts)
      try {assert.deepEqual(await snapshot.run(),[1n])} finally {await snapshot.release()}
    }
  } finally {await worker.close()}
})

test('chunks rejects a non-callable async return unless it is null or undefined',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  try {
    for(const end of [null,undefined,false,0,'']) {
      const parts={
        [Symbol.asyncIterator](){return this},
        async next(){return {done:false,value:'[]'}},
        return:end
      }
      const iter=worker.chunks('rank_keys',parts)
      assert.deepEqual(await iter.next(),{done:false,value:[]})
      if(end==null) assert.deepEqual(await iter.return(),{done:true,value:undefined})
      else await assert.rejects(iter.return(),TypeError)
    }
  } finally {await worker.close()}
})

for(const method of ['preparePages','chunks']) test(`${method} propagates a failed pull despite stalled cleanup`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {Worker}=await import('node:worker_threads')
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  const post=t.mock.method(Worker.prototype,'postMessage')
  const {signal}=new AbortController()
  const failure=Error('page read failed')
  let reads=0,returns=0,timer
  const parts={
    [Symbol.asyncIterator](){return this},
    async next(){
      if(reads++) throw failure
      return {done:false,value:JSON.stringify([tile])}
    },
    return(){returns++;return new Promise(()=>{})}
  }
  try {
    const iter=method==='chunks' && worker.chunks('rank_keys',parts,'[]',signal)
    if(iter) assert.deepEqual(await iter.next(),{done:false,value:[1n]})
    const result=iter?iter.next():worker.preparePages('rank_keys',parts,signal)
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('still waiting for producer cleanup')),2000)
    })
    await assert.rejects(Promise.race([result,timeout]),error=>error===failure)
    assert.deepEqual([reads,returns],[2,1])
    assert.equal(getEventListeners(signal,'abort').length,0)
    if(!iter) {
      const messages=post.mock.calls.map(call=>call.arguments[0])
      assert.deepEqual(messages.map(m=>m.op),['begin','append','release'])
      assert.equal(messages[2].key,messages[0].id)
    }
  } finally {clearTimeout(timer);await worker.close()}
})

for(const action of ['abort','close','complete']) test(`sync chunks clean up on ${action}`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {getEventListeners}=await import('node:events')
  const worker=createBatchWorker('Gallery.js')
  const controller=new AbortController(),{signal}=controller
  let cleaned=0
  function* pages(){
    try {yield JSON.stringify([tile])} finally {cleaned++}
  }
  const parts=pages()
  const end=t.mock.method(parts,'return')
  const iter=worker.chunks('rank_keys',parts,'[]',signal)
  try {
    assert.deepEqual(await iter.next(),{done:false,value:[1n]})
    assert.equal(cleaned,0)
    if(action==='abort') controller.abort()
    else if(action==='close') await worker.close()
    else assert.equal((await iter.next()).done,true)
    assert.equal(cleaned,1)
    assert.equal(getEventListeners(signal,'abort').length,0)
    if(action!=='complete') await assert.rejects(iter.next(),action==='abort'?{name:'AbortError'}:/closed/)
    controller.abort()
    await worker.close()
    assert.equal(end.mock.callCount(),action==='complete'?0:1)
  } finally {await worker.close()}
})

for (const method of ['prepareRows','preparePages','chunks']) {
  test(`${method} producer cleanup matrix`,async t=>{
    const {out}=await fixture(t)
    const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
    const {Worker}=await import('node:worker_threads')
    const {getEventListeners}=await import('node:events')
    const worker=createBatchWorker('Gallery.js')
    const post=t.mock.method(Worker.prototype,'postMessage')
    const chunks=method==='chunks', rows=method==='prepareRows'
    const outcomes=['normal end','abort','polling-only','pull failure','input failure',
      ...(chunks?['consumer break','polling-only break']:[])]
    try {
      for (const mode of ['sync','async']) for (const outcome of outcomes)
        for (const cleanup of ['returns','throws','throwing getter','never settles','pending value','non-object']) {
          await t.test(`${mode} / ${outcome} / ${cleanup}`,async ()=>{
            const start=post.mock.callCount()
            const controller=new AbortController(), cancelled=Error('cancelled'), failure=Error('read failed')
            const cleanupFailure=Error('cleanup failed')
            const closing=Promise.withResolvers(), pending=new Promise(()=>{})
            const polling=outcome.startsWith('polling-only'), breaking=outcome.endsWith('break')
            const normal=outcome==='normal end'
            let polled=false, reads=0, lookups=0, returns=0, timer
            const signal=polling?{throwIfAborted(){if(polled) throw cancelled}}:controller.signal
            const page=rows?JSON.stringify(tile):JSON.stringify([tile])
            const parts={
              [mode==='sync'?Symbol.iterator:Symbol.asyncIterator](){return this},
              next(){
                if (reads++ && normal) return {done:true}
                if (outcome==='pull failure') throw failure
                if (outcome==='abort') controller.abort(cancelled)
                if (outcome==='polling-only') polled=true
                return {done:false,value:outcome==='input failure'?'broken':page}
              },
              get return(){
                lookups++
                if (cleanup==='throwing getter') throw cleanupFailure
                return function(){
                  assert.equal(this,parts)
                  returns++
                  closing.resolve()
                  if (cleanup==='throws') throw cleanupFailure
                  if (cleanup==='non-object') return 0
                  if (cleanup==='never settles' && mode==='async') return pending
                  return {done:true,value:['pending value','never settles'].includes(cleanup)?pending:undefined}
                }
              }
            }
            function bounded(result){
              return Promise.race([result,new Promise((_,reject)=>{
                timer=setTimeout(()=>reject(Error('still waiting for producer cleanup')),1000)
              })]).finally(()=>clearTimeout(timer))
            }
            const iter=chunks?worker.chunks('rank_keys',parts,'[]',signal):null
            if (normal) {
              if (iter) assert.deepEqual(await Array.fromAsync(iter),[[1n]])
              else {
                const snap=await worker[method]('rank_keys',parts,signal)
                try {assert.deepEqual(await snap.run(),[1n])} finally {await snap.release()}
              }
            } else if (breaking) {
              assert.deepEqual(await iter.next(),{done:false,value:[1n]})
              polled=polling
              const result=iter.return()
              if (!polling && ['throwing getter','throws'].includes(cleanup))
                await assert.rejects(bounded(result),err=>err===cleanupFailure)
              else if (!polling && cleanup==='non-object') await assert.rejects(bounded(result),TypeError)
              else {
                if (!polling && (cleanup==='never settles' || mode==='sync' && cleanup==='pending value')) {
                  await bounded(closing.promise)
                  controller.abort(cancelled)
                }
                assert.deepEqual(await bounded(result),{done:true,value:undefined})
              }
            } else {
              const result=iter?iter.next():worker[method]('rank_keys',parts,signal)
              const expected=outcome==='input failure'?/invalid JSON/:err=>err===(outcome==='pull failure'?failure:cancelled)
              await assert.rejects(bounded(result),expected)
              if (!iter) {
                const messages=post.mock.calls.slice(start).map(call=>call.arguments[0])
                assert.equal(messages[0].op,'begin')
                assert.deepEqual(messages.filter(m=>m.op==='release').map(m=>m.key),[messages[0].id])
                assert.ok(!messages.some(m=>m.op==='finish'))
              }
            }
            assert.equal(getEventListeners(controller.signal,'abort').length,0)
            controller.abort()
            if (iter) await iter.return()
            assert.equal(lookups,normal?0:1)
            assert.equal(returns,normal || cleanup==='throwing getter'?0:1)
          })
        }
    } finally {await worker.close()}
  })
}

for (const mode of ['sync','async']) test(`${mode} cancellation during next lookup does not pull`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const controller=new AbortController(), reason=Error('cancelled in next getter')
  let reads=0,returns=0
  const parts={
    [mode==='sync'?Symbol.iterator:Symbol.asyncIterator](){return this},
    get next(){
      controller.abort(reason)
      return ()=>{ reads++; return {done:false,value:'[]'} }
    },
    return(){ returns++; return {done:true} }
  }
  try {
    await assert.rejects(worker.preparePages('rank_keys',parts,controller.signal),e=>e===reason)
    assert.deepEqual([reads,returns],[0,1])
  } finally {await worker.close()}
})

for (const method of ['prepareRows','preparePages']) test(`${method} preserves the original failure if release fails`,async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const {Worker}=await import('node:worker_threads')
  const worker=createBatchWorker('Gallery.js')
  const post=Worker.prototype.postMessage
  const failure=Error('original pull failure')
  let releases=0,returns=0
  t.mock.method(Worker.prototype,'postMessage',function(message,...rest){
    if (message.op==='release') { releases++; throw Error('worker disconnected during release') }
    return Reflect.apply(post,this,[message,...rest])
  })
  const parts={
    [Symbol.iterator](){return this},
    next(){throw failure},
    return(){returns++;return {done:true}}
  }
  try {
    await assert.rejects(worker[method]('rank_keys',parts),e=>e===failure)
    assert.deepEqual([releases,returns],[1,1])
  } finally {await worker.close()}
})

for (const method of ['prepareRows','preparePages','chunks']) for (const mode of ['sync','async']) {
  test(`${method} ${mode} does not read value after cancellation in done getter`,async t=>{
    const {out}=await fixture(t)
    const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
    const worker=createBatchWorker('Gallery.js')
    t.after(()=>worker.close())
    const controller=new AbortController(), reason=Error('cancelled in done getter')
    for (const polling of [false,true]) {
      let reads=0,returns=0,aborted=false
      const signal=polling?{throwIfAborted(){if(aborted) throw reason}}:controller.signal
      const parts={
        [mode==='sync'?Symbol.iterator:Symbol.asyncIterator](){return this},
        next(){return {
          get done(){if (polling) aborted=true; else controller.abort(reason); return false},
          get value(){reads++; throw Error('read after cancellation')}
        }},
        return(){returns++;return {done:true}}
      }
      const result=method==='chunks'?worker.chunks('rank_keys',parts,'[]',signal).next():worker[method]('rank_keys',parts,signal)
      await assert.rejects(result,e=>e===reason)
      assert.deepEqual([reads,returns],[0,1])
    }
  })
}

test('a polling-only signal can have unrelated EventTarget methods',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  const reason=Error('polled cancellation')
  let cancelled=false,returns=0
  const signal=Object.assign(new EventTarget(),{throwIfAborted(){if(cancelled) throw reason}})
  const parts={
    [Symbol.asyncIterator](){return this},
    async next(){cancelled=true;return {done:false,value:'[]'}},
    return(){returns++;return {done:true}}
  }
  try {
    await assert.rejects(worker.preparePages('rank_keys',parts,signal),e=>e===reason)
    assert.equal(returns,1)
  } finally {await worker.close()}
})

test('polling-only cancellation after a sync value getter interrupts its pending value',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  t.after(()=>worker.close())
  const reason=Error('cancelled in value getter')
  let cancelled=false,returns=0,timer
  const signal={throwIfAborted(){if(cancelled) throw reason}}
  const parts={
    [Symbol.iterator](){return this},
    next(){return {done:false,get value(){cancelled=true;return new Promise(()=>{})}}},
    return(){returns++;return {done:true}}
  }
  try {
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('still waiting for value')),1000)})
    await assert.rejects(Promise.race([worker.prepareRows('rank_keys',parts,signal),timeout]),e=>e===reason)
    assert.equal(returns,1)
  } finally {clearTimeout(timer)}
})

test('a listener setup failure is reported before the producer is opened',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  t.after(()=>worker.close())
  const {signal}=new AbortController(), reason=Error('cannot install listener')
  t.mock.method(signal,'addEventListener',()=>{throw reason})
  let opens=0, returns=0
  const parts={
    [Symbol.iterator](){opens++;return this},
    next(){assert.fail('unexpected pull')},
    return(){returns++;return {done:true}}
  }
  await assert.rejects(worker.preparePages('rank_keys',parts,signal),e=>e===reason)
  assert.equal(opens,0)
  assert.equal(returns,0)
})

test('abort listener disposal cannot obscure a producer failure',async t=>{
  const {out}=await fixture(t)
  const {createBatchWorker}=await import(pathToFileURL(join(out,'crk_worker.js')))
  const worker=createBatchWorker('Gallery.js')
  t.after(()=>worker.close())
  const {signal}=new AbortController(), reason=Error('producer failed')
  const remove=signal.removeEventListener
  t.mock.method(signal,'removeEventListener',function(...args){
    Reflect.apply(remove,this,args)
    throw Error('listener disposal failed')
  })
  let returns=0
  const parts={
    [Symbol.asyncIterator](){return this},
    next(){throw reason},
    return(){returns++;return {done:true}}
  }
  await assert.rejects(worker.preparePages('rank_keys',parts,signal),e=>e===reason)
  assert.equal(returns,1)
})

for (const mode of ['sync generator','sync done getter','sync returned promise','late async result','sync cleanup value','async cleanup value']) {
  test(`${mode} cancellation observes already-produced promise rejections`,async t=>{
    const {out}=await fixture(t)
    const url=pathToFileURL(join(out,'crk_worker.js')).href
    execFileSync(process.execPath,['--unhandled-rejections=strict','--input-type=module','--eval',`
      import assert from 'node:assert/strict'
      import {createBatchWorker} from ${JSON.stringify(url)}
      const worker=createBatchWorker('Gallery.js')
      const controller=new AbortController(), reason=Error('cancelled')
      const mode=${JSON.stringify(mode)}
      const failure=()=>Promise.reject(Error('late producer rejection'))
      const started=Promise.withResolvers(), pending=Promise.withResolvers()
      const parts=mode==='sync generator'?(function*(){controller.abort(reason);return failure()})()
        :mode==='sync done getter'?{
          [Symbol.iterator](){return this},
          next(){return {get done(){controller.abort(reason);return false},value:failure()}},
          return(){return {done:true}}
        }:mode==='sync returned promise'?{
          [Symbol.iterator](){return this},
          next(){controller.abort(reason);return failure()},
          return(){return {done:true}}
        }:mode==='late async result'?{
          [Symbol.asyncIterator](){return this},
          next(){started.resolve();return pending.promise},
          return(){return {done:true}}
        }:{
          [mode==='sync cleanup value'?Symbol.iterator:Symbol.asyncIterator](){return this},
          next(){controller.abort(reason);return {done:false,value:'[]'}},
          return(){
            return {get done(){throw Error('cleanup done getter failed')},value:failure()}
          }
        }
      try {
        const outcome=assert.rejects(worker.preparePages('rank_keys',parts,controller.signal),e=>e===reason)
        if (mode==='late async result') {
          await started.promise
          controller.abort(reason)
          await outcome
          pending.resolve({done:false,value:failure()})
        }
        await outcome
        await new Promise(resolve=>setImmediate(resolve))
      } finally {await worker.close()}
    `],{timeout:5000})
  })
}
