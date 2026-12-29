import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from './build.mjs'

async function fixture(t) {
  const out=mkdtempSync(join(tmpdir(),'cork-orders-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  const file=fileURLToPath(new URL('../../scripts/benchmarks/Orders.crk',import.meta.url))
  const {path}=build(file,{out,batch:true,maxFrames:3,sourceMap:true})
  return {api:await import(pathToFileURL(path)),out,js:readFileSync(path,'utf8')}
}

test('nested plans validate every field and materialise independent copies',async t=>{
  const {api:{Order,keep,$batch}}=await fixture(t)
  const line={item:{title:'fern',price:9007199254740993n},quantity:2}
  const order={primary:line,extras:[line,line]}
  assert.deepEqual($batch.keep([order]),[keep(order)])
  const [copy]=Order.fromMany([order])
  assert.deepEqual(copy,Order.from(order))
  copy.primary.item.title='changed'
  assert.equal(copy.extras[0].item.title,'fern')
  assert.notEqual(copy.extras[0].item,copy.extras[1].item)
  assert.equal(line.item.title,'fern')
  const bad={...line,item:{...line.item,price:0.1}}
  assert.throws(()=>$batch.keep([{...order,extras:[line,bad]}]),/argument 1\[0\].extras\[1\].item.price/)
  let reads=0
  for (const extras of [[,line],[order],[{...line,item:{...line.item,[Symbol()]:1}}],
    [Object.defineProperty({...line},'item',{get(){reads++}})],Object.assign([line],{extra:true})])
    assert.throws(()=>Order.fromMany([{...order,extras}]),TypeError)
  const cycle={...order}
  cycle.extras=[cycle]
  assert.throws(()=>Order.fromMany([cycle]),/acyclic/)
  assert.equal(reads,0)
})

test('direct batch expressions share scalar semantics and recursion still respects frame limits',async t=>{
  const {api,js}=await fixture(t)
  const xs=[0,3,-7,9007199254740993n]
  assert.deepEqual(api.$batch.increment(xs),xs.map(x=>api.increment(x)))
  assert.match(js,/\(v_x\)=>R.binary/)
  assert.equal(api.$batch.recurse([2])[0],2n)
  assert.throws(()=>api.$batch.recurse([3]),/frame limit/)
  assert.throws(()=>api.recurse(3),/frame limit/)
})

test('async dispatch preflights all rows, snapshots callbacks and awaits in order',async t=>{
  const {api:{Action}}=await fixture(t)
  const rows=[Action.Put(1),Action.Clear(),Action.Put(3)]
  const events=[]
  const gate=Promise.withResolvers()
  const cases={Put:async (n,signal)=>{
    assert.ok(signal instanceof AbortSignal)
    events.push(n)
    await gate.promise
    events.push(-n)
    return n
  },Clear:()=>events.push('clear')}
  await assert.rejects(Action.matchManyAsync([...rows,{tag:'Put',args:[0.5]}],cases),TypeError)
  await assert.rejects(Action.matchManyAsync([rows[0]],{Put:cases.Put}),/Clear/)
  await assert.rejects(Action.matchManyAsync(rows,Object.defineProperty({...cases},'Put',{get(){events.push('getter')}})),TypeError)
  assert.deepEqual(events,[])
  const done=Action.matchManyAsync(rows,cases)
  assert.deepEqual(events,[1n])
  cases.Clear=null
  rows[2].args[0]=42n
  gate.resolve()
  assert.deepEqual(await done,[1n,3,3n])
  assert.deepEqual(events,[1n,-1n,'clear',3n,-3n])
})

test('cancellation waits for current work and rejection preserves the original cause',async t=>{
  const {api:{Action}}=await fixture(t)
  const events=[], controller=new AbortController()
  const rows=[Action.Put(2),Action.Clear()]
  const gate=Promise.withResolvers()
  const reason=new Error('stop')
  const cases={Put:async (n,signal)=>{
    assert.equal(signal,controller.signal)
    await gate.promise
    events.push('settled')
  },Clear:()=>events.push('forbidden')}
  const pending=Action.matchManyAsync(rows,cases,controller.signal)
  controller.abort(reason)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(events,[])
  gate.resolve()
  await assert.rejects(pending,e=>e===reason)
  await assert.rejects(Action.matchManyAsync(rows,cases,controller.signal),e=>e===reason)
  for (const Put of [()=>{throw reason},async()=>{throw reason}])
    await assert.rejects(Action.matchManyAsync(rows,{...cases,Put}),e=>e===reason)
  assert.deepEqual(events,['settled'])
})

test('async dispatch declarations infer mixed handler results and the final signal',async t=>{
  const {out}=await fixture(t)
  writeFileSync(join(out,'use.mts'),`import {Action} from './Orders.js'
const results: readonly (string|bigint)[] = await Action.matchManyAsync([Action.Clear()],{
  Put:async (n,signal)=>{signal.throwIfAborted();return n+1n},
  Clear:signal=>signal.aborted?'cancel':'clear'
},new AbortController().signal)
// @ts-expect-error missing Clear
Action.matchManyAsync([], {Put:async n=>n})
// @ts-expect-error signal is the last parameter
Action.matchManyAsync([], {Put:(signal:AbortSignal)=>0,Clear:()=>0})
`)
  if (process.env.CRK_TSC) execFileSync(process.env.CRK_TSC,
    ['--strict','--noEmit','--module','NodeNext','--target','ES2022','use.mts'],{cwd:out,stdio:'inherit'})
  else t.diagnostic('Set CRK_TSC for strict checks')
})
