import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cli} from './cli.mjs'
import {build} from './build.mjs'

const source=`module Bulk export (Item(..), Invalid, keep, multiply, positive, count, generic, read, zero)
import Input (fetch)
type Item = { price: Int, note: Text }
error Invalid(Int)
keep : Item -> Item
keep(x) = x
multiply : (Int, Int) -> Int
multiply(a,b) = a * b
positive : Int -> Int fails Invalid
positive(x) = if x < 0 then fail Invalid(x) else multiply(x, 2)
count : Int -> Int
count(0) = 0
count(n) = count(n - 1) + 1
generic : a -> a
generic(x) = x
zero : () -> Int
zero() = 0
foreign "host:sample" do
  increment : Int -> Int needs Js fails JsError, BadData
end
read : Int -> Int needs Js fails JsError, BadData
read(x) = increment(fetch(x))
`

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'bulk-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file=join(root,'Bulk.crk')
  writeFileSync(file,source)
  writeFileSync(join(root,'Input.crk'),`module Input export (fetch)
foreign "host:sample" do
  lookup : Int -> Int needs Js fails JsError, BadData
end
fetch : Int -> Int needs Js fails JsError, BadData
fetch(x) = lookup(x)
`)
  return {root,file,load:()=>import(pathToFileURL(join(root,'out/Bulk.js')))}
}

async function command(...args) {
  const lines=[]
  const status=await cli(args,{log:s=>lines.push(s),error:s=>lines.push(s)})
  assert.equal(status,0,lines.join('\n'))
  return lines[0]
}

test('batch snapshots exact rows and preserves scalar values, failure positions and frame limits',async t=>{
  const {file,load}=fixture(t)
  await command('build',file,'--batch','--max-frames','4')
  const api=await load(), batch=api.$batch
  assert.deepEqual(Object.keys(batch).sort(),['count','keep','multiply','positive'])
  assert.deepEqual(batch.multiply([],4),[])
  const xs=[0,5,-2,9007199254740993n,-3,5]
  assert.deepEqual(batch.multiply(xs,4),xs.map(x=>api.multiply(x,4)))
  assert.deepEqual(batch.positive(xs),xs.map(x=>api.positive(x)))
  assert.throws(()=>batch.multiply(xs),/wrong number/)
  assert.throws(()=>batch.multiply([],0.5),/argument 2/)
  for (const n of [1,3,4,5,10]) {
    const attempt=f=>{try {return f()} catch(e){return e.name+': '+e.message}}
    assert.deepEqual(attempt(()=>batch.count([n])),attempt(()=>[api.count(n)]))
  }
  const row={price:4,note:'tea'}
  const result=batch.keep([row,row])
  row.note='changed'
  assert.equal(result[0].note,'tea')
  assert.notEqual(result[0],result[1])
  assert.throws(()=>batch.keep([row,{...row,price:0.5}]),/argument 1\[1\].price/)
  assert.throws(()=>batch.keep([{...row,note:'\ud800'}]),/Text/)
  assert.throws(()=>batch.keep([,row]),TypeError)
  let calls=0
  const trap=()=>{calls++;return row}
  assert.throws(()=>batch.keep(Object.defineProperty([row],0,{get:trap})),TypeError)
  assert.throws(()=>batch.keep([Object.defineProperty({...row},'price',{get:trap})]),TypeError)
  assert.equal(calls,0)
})

test('project batch builds round-trip and reverting restores ordinary files',async t=>{
  const {root}=fixture(t)
  await command('build',root)
  const names=['Bulk.js','Bulk.d.ts','Input.js','Input.d.ts','crk_runtime.js']
  const snapshot=()=>names.map(n=>readFileSync(join(root,'out',n),'utf8'))
  const old=snapshot()
  assert.ok(old.every(text=>!text.includes('$batch') && !text.includes('batchWrapper')))
  const {watch}=await import('../project/watch.mjs')
  const stop=new AbortController()
  const status=await watch(['build',root,'--batch'],{log(){},error:assert.fail},async (args,output)=>{
    stop.abort()
    return cli(args,output)
  },{signal:stop.signal})
  assert.equal(status,0)
  await command('build',root,'--batch','--check')
  assert.match(snapshot()[0],/\$batch/)
  assert.doesNotMatch(snapshot()[2],/\$batch/)
  await command('build',root)
  assert.deepEqual(snapshot(),old)
})

test('host table joins imported callbacks, checks types and runs with batch exports',async t=>{
  const {root,file,load}=fixture(t)
  build(file,{batch:true})
  const code=await command('interop',file,'--host')
  const report=JSON.parse(await command('interop',file,'--host','--json'))
  assert.equal(report.stub.code,code)
  assert.equal(report.stub.relativeTo,root)
  assert.equal(code.match(/\["sample"\]/g).length,1)
  assert.match(code,/lookup/)
  const ready=code.replaceAll(/throw new Error\("[^"]+"\)/g,'return arg0 + 1n')
  writeFileSync(join(root,'host.mjs'),ready)
  const {host}=await import(pathToFileURL(join(root,'host.mjs')))
  const {real_js,withApp,unwrap}=await import(pathToFileURL(join(root,'out/crk_runtime.js')))
  const {start}=await load()
  assert.equal(await withApp(start({Js:real_js},{host}),async app=>unwrap(await app.read(4))),6n)
  if (process.env.CRK_TSC) {
    writeFileSync(join(root,'use.mts'),`import {$batch} from './out/Bulk.js'
const values: readonly bigint[] = $batch.multiply([1,2n],3)
// @ts-expect-error a shared argument is required
$batch.multiply([1])
// @ts-expect-error effectful operations do not batch
$batch.read([1])
// @ts-expect-error note must be text
$batch.keep([{price:2,note:false}])
`)
    const check=()=>execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--allowJs','--checkJs','--module','NodeNext','--target','ES2022','use.mts','host.mjs'],{cwd:root,stdio:'pipe'})
    check()
    writeFileSync(join(root,'host.mjs'),ready.replace('return arg0 + 1n','return false'))
    assert.throws(check,e=>e.stdout.toString().includes('boolean'))
  }
})
