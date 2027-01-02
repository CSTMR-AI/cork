import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from './build.mjs'

const stock = `module Stock export (stock_view, put, move, refuse, setup, Refused)
import DatabaseErrors (WriteConflict, DatabaseUnavailable)
owns table stock : Int fails WriteConflict, DatabaseUnavailable
owns table log
publishes view stock_view
transaction change(stock, log)
put : (Int, Int) -> Unit needs Database fails WriteConflict, DatabaseUnavailable
put(k, n) = stock.write(k, n)
move : Int -> Unit needs Database fails WriteConflict, DatabaseUnavailable
move(k) = transaction change do
  stock.write(k, 1)
  log.write(k, 1)
end
error Refused
refuse : Int -> Unit needs Database fails Refused, WriteConflict, DatabaseUnavailable
refuse(k) = transaction change do
  stock.write(k, 9)
  if stock.read(k) == Some(9) then fail Refused else ()
end
migration stock 1 do stock.write(0, 10) end
setup : () -> Maybe(Int) needs Database fails WriteConflict, DatabaseUnavailable
setup() = do
  stock.migrate()
  stock.read(0)
end
`
const plain = `module Plain export (put, get, both)
owns table rows
transaction change(rows)
put : Int -> Unit needs Database
put(k) = transaction change do rows.write(k, 1) end
get : Int -> Maybe(Int) needs Database
get(k) = rows.read(k)
both : () -> Unit needs Database
both() = race do
  put(1)
  do
    _ = rows.read(2)
    rows.write(3, 3)
  end
end
`

function project(t,files) {
  const dir = mkdtempSync(join(tmpdir(),'cork-async-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  for (const [name,text] of Object.entries(files)) writeFileSync(join(dir,name+'.crk'),text)
  return {dir,file:name => join(dir,name+'.crk'),load:name => import(pathToFileURL(join(dir,'out',name+'.js')))}
}
// Put the synchronous store behind promises and count open transactions.
function asyncStore(R) {
  const store = R.simulatedStore()
  let active = 0
  const later = run => async (...args) => { await null; return run(...args) }
  const ending = run => later(() => { run(); active-- })
  return {
    active:() => active,
    read:later(store.read), write:later(store.write),
    version:later(key => store.begin([key]).version(key)),
    begin:later(keys => {
      const {read,write,version,setVersion,commit,rollback} = store.begin(keys)
      active++
      return {read:later(read),write:later(write),version:later(version),setVersion:later(setVersion),
        commit:ending(commit),rollback:ending(rollback)}
    })
  }
}
async function plainApp(t,wrap = store => store) {
  const p = project(t,{Plain:plain})
  build(p.file('Plain'))
  const R = await p.load('crk_runtime')
  const store = asyncStore(R)
  const app = await (await p.load('Plain')).start({Database:R.asyncDatabase(wrap(store))})
  t.after(() => app.stop())
  return {R,store,app}
}

test('an asynchronous store commits, rolls back and migrates the same program',async t => {
  const p = project(t,{Stock:stock})
  build(p.file('Stock'))
  const R = await p.load('crk_runtime')
  const store = asyncStore(R), begins = []
  const adapter = {...store,begin(...args) { begins.push(args.slice(0,2)); return store.begin(...args) }}
  const app = await (await p.load('Stock')).start({Database:R.asyncDatabase(adapter)})
  t.after(() => app.stop())
  const read = (table,id) => store.read('Stock.'+table,id)
  assert.equal((await app.move(1)).tag,'Ok')
  assert.deepEqual([await read('stock',1n),await read('log',1n)],[1n,1n])
  assert.deepEqual(await app.refuse(1),{tag:'Err',args:[{tag:'Refused',args:[]}]})
  assert.equal(await read('stock',1n),1n)
  for (let i = 0; i < 2; i++) assert.deepEqual(R.unwrap(await app.setup()),R.some(10n))
  // The second setup only reads the version.
  const tables = ['Stock.stock','Stock.log']
  assert.deepEqual(begins,[[tables,{migration:false}],[tables,{migration:false}],[['Stock.stock'],{migration:true}]])
  assert.equal(store.active(),0)
})

test('generated TypeScript checks asynchronous adapters',{skip:!process.env.CRK_TSC},t => {
  const p = project(t,{Stock:stock})
  const shipped = name => fileURLToPath(new URL('../adapters/'+name+'.mjs',import.meta.url))
  build(p.file('Stock'))
  writeFileSync(join(p.dir,'usage.mts'),`import { start } from './out/Stock.js'
import { asyncDatabase, database, simulatedStore } from './out/crk_runtime.js'
import { asyncStore } from '${shipped('fake')}'
import { pgStore } from '${shipped('pg')}'
const store = asyncStore({size:2})
asyncDatabase(pgStore({connect:async () => ({})},{schema:'app'}))
// @ts-expect-error a connection string is not a pool
pgStore('postgres://localhost/app')
const app = await start({Database:asyncDatabase(store)})
const result = await app.put(1,2)
if (result.tag === 'Err') {
  const tag: 'WriteConflict' | 'DatabaseUnavailable' = result.args[0].tag
  console.log(tag)
}
await start({Database:database(simulatedStore())})
// @ts-expect-error a synchronous store does not satisfy the asynchronous contract
asyncDatabase(simulatedStore())
// @ts-expect-error an asynchronous store does not satisfy the synchronous contract
database(store)
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext','usage.mts'],
    {cwd:p.dir,stdio:'inherit'})
})

test('synchronous and asynchronous adapters cannot be confused',async t => {
  const p = project(t,{Plain:plain})
  build(p.file('Plain'))
  const R = await p.load('crk_runtime')
  assert.throws(() => R.asyncDatabase(R.simulatedStore()),/adapter requires version/)
  assert.throws(() => R.asyncDatabase(),/adapter requires read/)
  const app = await (await p.load('Plain')).start({Database:R.database(asyncStore(R))})
  t.after(() => app.stop())
  await assert.rejects(app.get(1),/expected Int/)
  await assert.rejects(app.put(1),{name:'CrkDefect'})
})

test('failures a table does not list are defects with a classified cause',async t => {
  const cause = Object.assign(new Error('lost'),{databaseFailure:'unknown'})
  const {store,app} = await plainApp(t,store => ({...store,async begin(...args) {
    return {...await store.begin(...args),async commit() { throw cause }}
  }}))
  await assert.rejects(app.put(1),{name:'CrkDefect',cause})
  assert.equal((await app.get(1)).args[0].tag,'None')
  assert.equal(store.active(),0)
})

test('a defect cancels siblings before rollback waits',async t => {
  let reading
  const {store,app} = await plainApp(t,store => ({...store,
    async read(...args) { const value = await store.read(...args); await reading; return value },
    async begin(...args) {
      const transaction = await store.begin(...args)
      return {...transaction,
        async write() { throw new Error('broken write') },
        async rollback() { resume(); await new Promise(done => setTimeout(done,10)); return transaction.rollback() }}
    }}))
  let resume
  reading = new Promise(done => { resume = done })
  await assert.rejects(app.both(),{name:'CrkDefect',message:'broken write'})
  assert.equal(await store.read('Plain.rows',3n),undefined)
})

test('a failed rollback replaces a typed failure and never hides an earlier defect',async t => {
  const p = project(t,{Stock:stock})
  build(p.file('Stock'))
  const R = await p.load('crk_runtime')
  const problem = new Error('rollback')
  async function move(cause) {
    const store = asyncStore(R)
    const adapter = {...store,async begin(...args) {
      return {...await store.begin(...args),async write() { throw cause },async rollback() { throw problem }}
    }}
    const app = await (await p.load('Stock')).start({Database:R.asyncDatabase(adapter)})
    t.after(() => app.stop())
    return app.move(1)
  }
  await assert.rejects(move(Object.assign(new Error('busy'),{databaseFailure:'conflict'})),({name,cause}) =>
    name === 'CrkDefect' && cause instanceof AggregateError && cause.errors[0].value.tag.startsWith('WriteConflict') &&
    cause.errors[1] === problem)
  const defect = new Error('write')
  await assert.rejects(move(defect),{name:'CrkDefect',cause:defect})
})

test('a commit without a promise is never reported as complete',async t => {
  const {store,app} = await plainApp(t,store => ({...store,async begin(...args) {
    const transaction = await store.begin(...args)
    return {...transaction,commit() {}}
  }}))
  await assert.rejects(app.put(1),/must return a Promise from commit/)
  assert.equal(store.active(),0)
})

test('a transaction that opens after cancellation is rolled back',async t => {
  let opening
  const started = new Promise(done => { opening = done })
  const {store,app} = await plainApp(t,store => ({...store,async begin(tables,options) {
    const transaction = await store.begin(tables,options)
    opening()
    await new Promise(done => setTimeout(done,10))
    return transaction
  }}))
  const call = assert.rejects(app.put(1),{name:'CrkCancelled'})
  await started
  await app.stop()
  await call
  assert.equal(store.active(),0)
})

test('a commit that is cancelled after it was sent is observed',async t => {
  let stopped
  const {store,app} = await plainApp(t,store => ({...store,async begin(...args) {
    const transaction = await store.begin(...args)
    return {...transaction,commit() { stopped = app.stop(); return transaction.commit() }}
  }}))
  assert.equal((await app.put(1)).tag,'Ok')
  await stopped
  assert.equal(await store.read('Plain.rows',1n),1n)
  assert.equal(store.active(),0)
})
