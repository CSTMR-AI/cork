import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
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
const plain = `module Plain export (put, get, both, contest)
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
# The read wins when the transaction has finished its last write.
contest : Int -> Int needs Database
contest(k) = race do
  do
    _ = rows.read(k)
    0
  end
  transaction change do
    rows.write(k, 7)
    7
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
async function open(t,name,source,wrap = store => store) {
  const p = project(t,{[name]:source})
  build(p.file(name))
  const R = await p.load('crk_runtime')
  const store = asyncStore(R)
  const app = await (await p.load(name)).start({Database:R.asyncDatabase(wrap(store))})
  t.after(() => app.stop())
  return {R,store,app}
}
const plainApp = (t,wrap) => open(t,'Plain',plain,wrap)
// Run a hook around one operation, wherever the program calls it.
const hooked = (store,name,hook) => {
  const wrap = target => name in target ? {...target,[name]:(...args) => hook(() => target[name](...args),args)} : target
  return {...wrap(store),async begin(...args) { return wrap(await wrap(store).begin(...args)) }}
}

test('an asynchronous store commits, rolls back and migrates the same program',async t => {
  const begins = []
  const {R,store,app} = await open(t,'Stock',stock,store =>
    ({...store,begin(...args) { begins.push(args.slice(0,2)); return store.begin(...args) }}))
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
import { asyncStore, DatabaseError } from ${JSON.stringify(shipped('fake').replaceAll('\\','/'))}
import { pgStore } from ${JSON.stringify(shipped('pg').replaceAll('\\','/'))}
import { postgresStore } from ${JSON.stringify(shipped('postgres').replaceAll('\\','/'))}
const store = asyncStore({size:2})
asyncDatabase(pgStore({connect:async () => ({})},{schema:'app'}))
// @ts-expect-error a connection string is not a pool
pgStore('postgres://localhost/app')
asyncDatabase(postgresStore({reserve:async () => ({}),options:{}},{schema:'app'}))
// @ts-expect-error a pool from pg is not a postgres client
postgresStore({connect:async () => ({})})
const lost: 'conflict' | 'unique' | 'unavailable' | 'unknown' = new DatabaseError('unknown','lost').databaseFailure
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

// A consumer may compile without DOM or Node declarations.
test('generated TypeScript needs no ambient AbortSignal',{skip:!process.env.CRK_TSC},t => {
  const p = project(t,{Plain:plain})
  build(p.file('Plain'))
  const compile = (file,lib) => execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022',
    '--module','NodeNext','--lib',lib,'--typeRoots',join(p.dir,'none'),file],{cwd:p.dir,stdio:'inherit'})
  writeFileSync(join(p.dir,'bare.mts'),`import { start } from './out/Plain.js'
import { database, simulatedStore } from './out/crk_runtime.js'
await start({Database:database(simulatedStore())})
`)
  compile('bare.mts','ES2022')
  // Where AbortSignal exists, adapters receive exactly that type.
  writeFileSync(join(p.dir,'dom.mts'),`import type { AsyncDatabaseAdapter } from './out/crk_runtime.js'
type Signal = Parameters<AsyncDatabaseAdapter['read']>[2]
type Same<A,B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same: Same<Signal,AbortSignal> = true
console.log(same)
`)
  compile('dom.mts','ES2022,DOM')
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
  const problem = new Error('rollback')
  async function move(cause) {
    const {app} = await open(t,'Stock',stock,store => ({...store,async begin(...args) {
      return {...await store.begin(...args),async write() { throw cause },async rollback() { throw problem }}
    }}))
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

test('a call cancelled while an operation is pending ignores how it settles',async t => {
  const conflict = Object.assign(new Error('late'),{databaseFailure:'conflict'})
  for (const name of ['read','write','begin','version','setVersion']) for (const late of [conflict,null]) {
    let stopped, commits = 0
    const {store,app} = await open(t,'Stock',stock,store => hooked(hooked(store,'commit',run => { commits++; return run() }),
      name,async (run,args) => {
        const value = await run()
        stopped = app.stop()
        assert.equal(args.at(-1).aborted,true)
        await new Promise(done => setTimeout(done,2))
        if (late && name !== 'begin') throw late
        return value
      }))
    const call = name === 'read' ? app.refuse(1) : name.endsWith('ersion') ? app.setup() : app.move(1)
    await assert.rejects(call,{name:'CrkCancelled'},name)
    await stopped
    assert.deepEqual([commits,store.active()],[0,0],name)
    for (const id of [0n,1n]) assert.equal(await store.read('Stock.stock',id),undefined)
  }
})

test('a transaction cancelled after its last write never commits',async t => {
  // Settle both operations in one turn. The race then cancels a branch with
  // no operation in progress, so only the check before commit can stop it.
  const read = Promise.withResolvers(), write = Promise.withResolvers()
  let writing, commits = 0
  const {store,app} = await plainApp(t,store => ({...store,
    async read(...args) { const value = await store.read(...args); read.resolve(); await write.promise; return value },
    async begin(...args) {
      const transaction = await store.begin(...args)
      return {...transaction,
        async write(...args) { writing = args.at(-1); await transaction.write(...args); await read.promise; write.resolve(); await null },
        commit() { commits++; return transaction.commit() }}
    }}))
  assert.deepEqual(await app.contest(1),{tag:'Ok',args:[0n]})
  assert.deepEqual([writing.aborted,commits,store.active()],[false,0,0])
  assert.equal(await store.read('Plain.rows',1n),undefined)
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

test('a stop requested while begin is still running waits for the rollback',async t => {
  let stopped, commits = 0, resolved = false
  const {store,app} = await plainApp(t,store => ({...store,begin(...args) {
    stopped = app.stop().then(() => { resolved = true; return store.active() })
    return new Promise(done => setTimeout(done,5)).then(async () => {
      const transaction = await store.begin(...args)
      return {...transaction,commit() { commits++; return transaction.commit() }}
    })
  }}))
  await assert.rejects(app.put(1),{name:'CrkCancelled'})
  assert.equal(await stopped,0)
  assert.deepEqual([resolved,commits,await store.read('Plain.rows',1n)],[true,0,undefined])
})

// A native promise from another realm is not an instance of this Promise.
const foreignPromise = runInNewContext('source => new Promise((resolve,reject) => source.then(resolve,reject))')

test('promises from another realm are observed like any other',async t => {
  const {store,app} = await plainApp(t,store => ({...store,
    read:(...args) => foreignPromise(store.read(...args)),
    begin:(...args) => foreignPromise(store.begin(...args).then(transaction => ({...transaction,
      write:(...args) => foreignPromise(transaction.write(...args)),
      commit:() => foreignPromise(new Promise(done => setTimeout(done,2)).then(() => transaction.commit()))})))
  }))
  assert.equal((await app.put(1)).tag,'Ok')
  assert.deepEqual(await app.get(1),{tag:'Ok',args:[{tag:'Some',args:[1n]}]})
  assert.equal(store.active(),0)
})

test('an object that only inherits from Promise is not a promise',async t => {
  const {store,app} = await plainApp(t,store => ({...store,async begin(...args) {
    return {...await store.begin(...args),commit:() => Object.create(Promise.prototype)}
  }}))
  await assert.rejects(app.put(1),/must return a Promise from commit/)
  assert.equal(store.active(),0)
})

test('cancellation outranks an error thrown before a promise is returned',async t => {
  let stopped, aborted
  const {store,app} = await plainApp(t,store => ({...store,async begin(...args) {
    return {...await store.begin(...args),write(...args) {
      stopped = app.stop()
      aborted = args.at(-1).aborted
      throw Object.assign(new Error('busy'),{databaseFailure:'conflict'})
    }}
  }}))
  await assert.rejects(app.put(1),{name:'CrkCancelled'})
  await stopped
  assert.deepEqual([aborted,store.active()],[true,0])
})

test('commit and rollback receive no arguments',async t => {
  const counts = []
  const {app} = await open(t,'Stock',stock,store => ({...store,async begin(...args) {
    const transaction = await store.begin(...args)
    const counted = name => (...args) => { counts.push([name,args.length]); return transaction[name]() }
    return {...transaction,commit:counted('commit'),rollback:counted('rollback')}
  }}))
  await app.move(1)
  await app.refuse(1)
  assert.deepEqual(counts,[['commit',0],['rollback',0]])
})

test('a write that resolves with a value is not reported as complete',async t => {
  for (const name of ['write','setVersion']) {
    const {store,app} = await open(t,'Stock',stock,store => ({...store,async begin(...args) {
      return {...await store.begin(...args),[name]:async () => false}
    }}))
    await assert.rejects(name === 'write' ? app.move(1) : app.setup(),
      {name:'CrkDefect',message:new RegExp('resolve to undefined from '+name)})
    assert.equal(store.active(),0)
  }
  const {app} = await plainApp(t,store => ({...store,write:async () => false}))
  await assert.rejects(app.both(),{name:'CrkDefect'})
})

// A barrel that re-exports a module beside the runtime meets every runtime name.
test('an explicit re-export resolves a name the runtime also exports',{skip:!process.env.CRK_TSC},t => {
  const types = ['AsyncDatabaseAdapter','AsyncDatabaseRows','AsyncDatabaseTransaction','DatabaseSignal']
  const p = project(t,{Data:`module Data export (${types.join(', ')}, asyncDatabase)
${types.map(name => 'error '+name).join('\n')}
asyncDatabase : Int -> Int
asyncDatabase(n) = n
`})
  build(p.file('Data'))
  const barrel = "export * from './out/Data.js'\nexport * from './out/crk_runtime.js'\n"
  const compile = text => {
    writeFileSync(join(p.dir,'index.mts'),text)
    return execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext',
      '--lib','ES2022','--typeRoots',join(p.dir,'none'),'index.mts'],{cwd:p.dir,encoding:'utf8'})
  }
  assert.throws(() => compile(barrel),error => [...types,'asyncDatabase'].every(name =>
    error.stdout.includes("TS2308: Module './out/Data.js' has already exported a member named '"+name+"'")))
  compile(barrel+`export { ${[...types,'asyncDatabase'].join(', ')} } from './out/Data.js'\n`)
})
