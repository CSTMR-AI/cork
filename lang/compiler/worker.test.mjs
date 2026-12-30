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
const prepared=$batch.search.prepareJSON('[]')
const ranked: ReadonlyArray<bigint>=$batch.rank_keys.reuse(prepared)()
const client=createBatchWorker('Gallery.js')
const query=await client.prepare('search','[]')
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
