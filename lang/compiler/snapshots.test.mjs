import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from './build.mjs'

async function fixture(t,batch=true) {
  const out=mkdtempSync(join(tmpdir(),'cork-snapshot-'))
  t.after(()=>rmSync(out,{recursive:true,force:true}))
  writeFileSync(join(out,'package.json'),'{"type":"module"}')
  for(const name of ['Gallery','Specimen'])
    build(fileURLToPath(new URL('../../scripts/benchmarks/'+name+'.crk',import.meta.url)),{out,batch})
  const load=name=>import(pathToFileURL(join(out,name+'.js')))
  return {out,load,api:await load('Specimen')}
}

test('fresh JSON snapshots enforce shape and ownership and only share matching inputs',async t=>{
  const {load,api}=await fixture(t)
  const {$batch:b}=await load('Gallery')
  const rows=[{title:'Blue',key:4,rank:0,visible:true}]
  const query=b.search.prepareJSON(JSON.stringify(rows))
  assert.deepEqual(query('blue'),[4n])
  const echo=b.echo.reuse(query)
  echo()[0].key=99n
  assert.deepEqual(b.rank_keys.reuse(echo)(),[4n])
  assert.throws(()=>b.alphabetic.reuse(query),/incompatible/)
  assert.throws(()=>api.$batch.indexed.reuse(query),/incompatible/)
  assert.throws(()=>b.echo.reuse(()=>[]),/incompatible/)
  const bad=[null,[],{...rows[0],key:1.5},{...rows[0],visible:0},
    {...rows[0],title:'\ud800'},{...rows[0],rank:2**53},{...rows[0],['__proto__']:1},
    {title:'x',rank:0,visible:true,other:2}]
  for(const value of bad) assert.throws(()=>b.search.prepareJSON(JSON.stringify([rows[0],value])),TypeError)
  let calls=0
  assert.throws(()=>b.search.prepareJSON({toString(){calls++}}),TypeError)
  assert.equal(calls,0)
  assert.throws(()=>b.search.prepareJSON('[broken'),/^SyntaxError: invalid JSON$/)
  const q=b.alphabetic.prepareJSON('["a","b"]')
  assert.deepEqual(q(),['a','b'])
})

test('worker reuse validates target type, arguments and lifetime',async t=>{
  const {load}=await fixture(t)
  const worker=(await load('crk_worker')).createBatchWorker('Gallery.js')
  try {
    const query=await worker.prepare('search','[{"key":1,"rank":2,"title":"Blue","visible":true}]')
    await assert.rejects(query.runWith('alphabetic'),/incompatible/)
    await assert.rejects(query.runWith('constructor'),/List-first/)
    await assert.rejects(query.runWith('filter_keys','[2]'),/Text/)
    const [a,b]=await Promise.all([query.runWith('rank_keys'),query.runWith('filter_keys','["blue"]')])
    assert.deepEqual([a,b],[[1n],[1n]])
    await query.release()
    await assert.rejects(query.runWith('echo'),/released/)
  } finally {await worker.close()}
})

for(const batch of [false,true]) test('rounding, scalar text and numeric keys in '+(batch?'batch':'ordinary')+' builds',async t=>{
  const {api,load}=await fixture(t,batch)
  const call=(name,value)=>batch?api.$batch[name]([value])[0]:api[name](value)
  for(const [units,even,away] of [[1005000n,100n,101n],[1015000n,102n,102n],[4999n,0n,0n],[5000n,0n,1n],[5001n,1n,1n]]) {
    for(const sign of [-1n,1n]) {
      assert.equal(call('even_cents',{units:sign*units}),sign*even)
      assert.equal(call('away_cents',{units:sign*units}),sign*away)
    }
  }
  const malformed='\ud800\u{10400}', valid=malformed.toWellFormed()
  for (const name of ['lower','nfc']) assert.throws(()=>call(name,malformed),/Text/)
  assert.equal(call('lower',valid),'\ufffd\u{10428}')
  assert.equal(call('nfc',valid),valid)
  const runtime=await load('crk_runtime')
  const p=batch?runtime.batchPrimitives():runtime.primitives()
  assert.equal(p.text_lower({},malformed).next().value,'\ud800\u{10428}')
  assert.equal(p.text_nfc({},malformed).next().value,malformed)
  const rows=['7','+1','-2','0','07','9'.repeat(40),'1.5','', '2 ', '３'].map((code,id)=>({code,id,caption:'Blue ink'}))
  for (const name of ['repeated','indexed']) assert.deepEqual(call(name,rows),[3n,0n,4n,5n])
})

test('large worker integer arrays stay independent',async t=>{
  const {load}=await fixture(t)
  const worker=(await load('crk_worker')).createBatchWorker('Gallery.js')
  try {
    const rows=Array.from({length:5000},(_,i)=>({key:i-2,title:'A',rank:i,visible:true}))
    const query=await worker.prepare('rank_keys',JSON.stringify(rows))
    const result=await query.run()
    assert.deepEqual(result,rows.map(r=>BigInt(r.key)))
    result[0]=7n
    assert.equal((await query.run())[0],-2n)
  } finally {await worker.close()}
})

test('large worker arrays preserve integers beyond 64 bits',async t=>{
  const {out,load}=await fixture(t)
  const file=join(out,'Wide.crk')
  writeFileSync(file,`module Wide export (grow)
grow : List(Int) -> List(Int)
grow(xs) = map(xs, x -> x * 100000000000000000000)
`)
  build(file,{out,batch:true})
  const worker=(await load('crk_worker')).createBatchWorker('Wide.js')
  try {
    const query=await worker.prepare('grow',JSON.stringify([...Array(4999).fill(0),1]))
    assert.equal((await query.run()).at(-1),100000000000000000000n)
  } finally {await worker.close()}
})
