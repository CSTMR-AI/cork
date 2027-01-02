import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { checkedFormat } from '../checker/format.mjs'
import { printChecked } from '../checker/print.mjs'
import { diff, extract } from '../project/arch.mjs'
import { build } from './build.mjs'
import { cli } from './cli.mjs'

const both = 'WriteConflict, UniqueViolation'
const stock = `module Stock export (stock_view, put, move, moved, setup, Refused)
import DatabaseErrors (${both})
owns table stock : Int fails ${both}
owns table log
publishes view stock_view
transaction change(stock, log)
error Refused
migration stock 1 do stock.write(0, 1) end
setup : () -> Unit needs Database fails ${both}
setup() = stock.migrate()
put : (Int, Int) -> Unit needs Database fails ${both}
put(k, n) = stock.write(k, n)
move : Int -> Unit needs Database fails Refused, ${both}
move(k) = transaction change do
  log.write(k, 1)
  result = attempt do
    retry(attempts(3)) do
      stock.write(k, 1)
      if k < 0 then fail Refused else ()
    end
  end
  match result do
    Ok(_) -> log.write(k, 2)
    Err(Refused) -> fail Refused
  end
end
moved : Int -> Bool needs Database
moved(k) = do
  result = attempt do move(k) end
  match result do
    Ok(_) -> true
    Err(_) -> false
  end
end
`

function project(t,files) {
  const dir = mkdtempSync(join(tmpdir(),'cork-failures-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  for (const [name,text] of Object.entries(files)) writeFileSync(join(dir,name+'.crk'),text)
  return {dir,file:name => join(dir,name+'.crk'),load:name => import(pathToFileURL(join(dir,'out',name+'.js')))}
}
const problem = (databaseFailure,fields) => Object.assign(new Error('database '+databaseFailure),{databaseFailure},fields)
const failed = (tag,...args) => ({tag:'Err',args:[{tag,args}]})

const providers = ['database','asyncDatabase']
// Record every call to the store. A fault names an operation and optionally
// its table and key. It throws its cause, or calls a function.
async function open(t,source = stock,provider = 'database') {
  const p = project(t,{Stock:source})
  build(p.file('Stock'))
  // Observe a pure helper. It counts the runs of a block and fails on zero.
  const key = Symbol.for(p.dir), output = join(p.dir,'out','Stock.js')
  let entered = 0
  globalThis[key] = n => { entered++; if (n === 0n) throw new Error('helper') }
  t.after(() => delete globalThis[key])
  writeFileSync(output,readFileSync(output,'utf8').replace(/(\["enter.*?\$args\){)/,`$1globalThis[Symbol.for(${JSON.stringify(p.dir)})]($args[0]);`))
  const R = await p.load('crk_runtime')
  const store = R.simulatedStore(), calls = []
  let faults = []
  const step = (name,run) => (...args) => {
    calls.push(name)
    for (const [at,cause,table = args[0],id = args[1]] of faults)
      if (at === name && table === args[0] && id === args[1]) {
        if (typeof cause !== 'function') throw cause
        const result = cause()
        if (result !== undefined) return result
      }
    return run(...args)
  }
  const wrap = target => Object.fromEntries(Object.entries(target).map(([name,run]) => [name,step(name,run)]))
  const adapter = {...wrap(store),begin:step('begin',keys => wrap(store.begin(keys)))}
  const promised = target => Object.fromEntries(Object.entries(target).map(([name,run]) => [name,async (...args) => {
    const result = run(...args)
    return name === 'begin' ? promised(result) : result
  }]))
  const supplied = provider === 'database' ? adapter :
    promised({...adapter,version:step('version',key => store.begin([key]).version(key))})
  const app = await (await p.load('Stock')).start({Database:R[provider](supplied),...(source.includes('Clock') && {Clock:R.real_clock})})
  t.after(() => app.stop())
  return {app,store,calls,entered:() => entered,fail(...next) { calls.length = entered = 0; faults = next }}
}

test('a fails clause adds database failures to operations, transactions and view reads',t => {
  const p = project(t,{Stock:stock})
  check(stock)
  for (const [before,after,reason] of [
    [/(put : .*) fails .*/,'$1',/put.*(WriteConflict|UniqueViolation)/],
    [/(setup : .*) fails .*/,'$1',/setup.*(WriteConflict|UniqueViolation)/],
    [/(move : .*) fails .*/,'$1 fails Refused',/move.*(WriteConflict|UniqueViolation)/],
    ['Int fails '+both,'Int fails WriteConflict, WriteConflict',/duplicate table failure WriteConflict/],
    ['Int fails '+both,'Int fails Full',/Full/],
    ['owns table log','owns table log fails Refused',/expected a table failure from the library module DatabaseErrors, got Refused/],
    ['owns table log','owns table log fails JsError',/expected a table failure.*got JsError/],
    ['do stock.write(0, 1) end','do fail WriteConflict end',/migration must handle/],
  ]) assert.throws(() => check(stock.replace(before,after)),reason)
  const reader = fails => `import Stock
import DatabaseErrors
get : Int -> Maybe(Int) needs Database${fails}
get(k) = Stock.stock_view.read(k)`
  const options = {filename:p.file('Reader')}
  assert.throws(() => check(reader(''),options),/get.*(WriteConflict|UniqueViolation)/)
  check(reader(' fails DatabaseErrors.WriteConflict, DatabaseErrors.UniqueViolation'),options)
})

test('only the bundled module names table failures and a local module keeps its name',t => {
  const p = project(t,{DatabaseErrors:'module DatabaseErrors export (WriteConflict)\nerror WriteConflict\n'})
  const options = {filename:p.file('Main')}
  const source = 'import DatabaseErrors (WriteConflict)\n'
  check(source+'f : () -> Int fails WriteConflict\nf() = fail WriteConflict',options)
  assert.throws(() => check(source+'owns table rows fails WriteConflict',options),/expected a table failure/)
})

test('the clause survives formatting and appears in cards and architecture diffs',async t => {
  const p = project(t,{Stock:stock})
  const options = {tree:true}
  const {tree} = check(checkedFormat(stock),options)
  assert.deepEqual(check(printChecked(tree),options).tree,tree)
  assert.match(printChecked(tree),/owns table stock : Int fails WriteConflict, UniqueViolation/)
  const lines = []
  writeFileSync(join(p.dir,'crk.json'),'{"version":1,"source":"."}')
  assert.equal(await cli(['card','Stock','--project',p.dir],{log:s => lines.push(s),error:assert.fail}),0)
  const fails = ' fails DatabaseErrors.UniqueViolation, DatabaseErrors.WriteConflict\n'
  for (const line of ['owns table stock : Int'+fails,'owns table log : Int\n','from stock : Int needs Database'+fails])
    assert.ok(lines.join('\n').includes(line),line)
  const model = source => extract({'Stock.crk':source}).modules
  const changed = source => diff(model(stock),model(source)).exports.changed ?? []
  assert.deepEqual(changed(stock.replace('Int fails '+both,'Int fails UniqueViolation, WriteConflict')),[])
  assert.deepEqual(changed(stock.replace('Int fails '+both,'Int fails WriteConflict')),['Stock.stock_view'])
})

test('listed failures from an adapter reach the caller as typed errors',async t => {
  const {app,store,calls,fail} = await open(t)
  for (const [cause,expected] of [[problem('conflict'),failed('WriteConflict')],
    [problem('unique',{constraint:'one_row'}),failed('UniqueViolation','one_row')]]) {
    fail(['write',cause])
    assert.deepEqual(await app.put(1,1),expected)
    for (const name of ['begin','commit','version','setVersion']) {
      fail([name,cause])
      if (name in store || name === 'commit') assert.deepEqual(await app.move(1),expected)
      assert.deepEqual(await app.setup(),expected)
    }
    assert.equal(calls.at(-1),'rollback')
  }
  assert.equal(store.read('Stock.stock',1n),undefined)
  assert.equal(store.read('Stock.stock',0n),undefined)
})

for (const provider of providers) test('a database failure leaves the transaction past attempt and retry, then rolls back with '+provider,async t => {
  const {app,store,calls,fail} = await open(t,stock,provider)
  fail(['write',problem('conflict'),'Stock.stock'])
  assert.deepEqual(await app.move(1),failed('WriteConflict'))
  assert.deepEqual(calls,['begin','write','write','rollback'])
  assert.equal(store.read('Stock.log',1n),undefined)
  assert.deepEqual(await app.moved(1),{tag:'Ok',args:[false]})
  fail()
  assert.equal((await app.move(1)).tag,'Ok')
  assert.equal(store.read('Stock.log',1n),2n)
})

test('unlisted failures and tables without the clause keep reporting defects',async t => {
  const listed = await open(t)
  const plain = await open(t,stock.replace('Int fails '+both,'Int'))
  for (const [{app,calls,fail},causes] of [
    [listed,[problem('unknown'),problem('toString'),problem(1),new Error('disk'),{databaseFailure:'conflict'},null]],
    [plain,[problem('conflict')]]]) for (const cause of causes) {
    fail(['write',cause,'Stock.stock'])
    for (const call of [() => app.put(1,1),() => app.move(1)])
      await assert.rejects(call(),{name:'CrkDefect',cause})
    assert.deepEqual(calls.slice(1),['begin','write','write','rollback'])
  }
})

const mixed = `module Stock export (edit, unwind, acquire, again)
import DatabaseErrors (${both}, DatabaseUnavailable, CommitUnknown)
owns table rows : Int fails WriteConflict, DatabaseUnavailable, CommitUnknown
owns table names : Int fails UniqueViolation
owns table plain
transaction all(rows, names, plain)
edit : () -> Unit needs Database fails ${both}, DatabaseUnavailable, CommitUnknown
edit() = transaction all do
  a = rows.read(1)
  b = names.read(1)
  c = plain.read(1)
  rows.write(1, 1)
  names.write(1, 1)
  plain.write(1, 1)
end
unwind : Int -> Unit needs Database fails ${both}, DatabaseUnavailable, CommitUnknown
unwind(n) = transaction all do
  result = attempt do
    ensure do
      ensure do
        rows.write(1, enter(n))
        if n < 0 then fail WriteConflict else ()
      cleanup status do
        rows.write(2, 1)
      end
    cleanup status do
      plain.write(3, 1)
    end
  end
  if enter(1) == 1 then () else ()
end
acquire : () -> Unit needs Clock, Database fails ${both}, DatabaseUnavailable, CommitUnknown
acquire() = do
  Clock.wait(milliseconds(1))
  transaction all do
    ensure held = rows.write(1, 1) do
      rows.write(2, 1)
    cleanup status do
      rows.write(3, 1)
    end
  end
end
enter : Int -> Int
enter(n) = n
again : Int -> Unit needs Database fails ${both}, DatabaseUnavailable, CommitUnknown
again(k) = transaction all do
  retry(attempts(3)) do
    retry(attempts(3)) do
      rows.write(enter(k), 1)
      if k < 0 then fail WriteConflict else ()
    end
  end
end
`
const unlisted = mixed.replace(/(owns table .*) fails .*/g,'$1')

test('a view read reports its failures wherever its owner is declared',async t => {
  const fails = ' fails WriteConflict'
  const read = (name,path) => `${name} : Int -> Maybe(Int) needs Database${fails}\n${name}(k) = ${path}(k)\n`
  const source = `module Stock export (child, shared, sibling, listed, Owner)
import DatabaseErrors (WriteConflict)
${read('child','Owner.rows_view.read')}${read('shared','Shared.Owner.rows_view.read')}${read('sibling','Reader.peek')}${read('listed','Lister.get')}module Reader export (peek)
import DatabaseErrors (WriteConflict)
${read('peek','Owner.rows_view.read')}end
module Lister export (get)
import Stock.Owner (rows_view)
import DatabaseErrors (WriteConflict)
${read('get','rows_view.read')}end
module Shared export (Owner)
end
module Owner export (rows_view)
import DatabaseErrors (WriteConflict)
owns table rows : Int fails WriteConflict
publishes view rows_view
end
end
`
  const options = {filename:project(t,{Stock:source}).file('Stock')}
  for (const name of ['child','shared','peek','sibling','get','listed'])
    assert.throws(() => check(source.replace(new RegExp('('+name+' : .*)'+fails),'$1'),options),new RegExp(name+'.*WriteConflict'))
  const {app,fail} = await open(t,source)
  fail(['read',problem('conflict')])
  for (const name of ['child','shared','sibling','listed'])
    assert.deepEqual(await app[name](1),failed('WriteConflict'),name)
})

for (const provider of providers) test('each operation handles the failures of its own table and begin and commit those of all with '+provider,async t => {
  const {app,calls,fail} = await open(t,mixed,provider)
  const causes = {conflict:failed('WriteConflict'),unavailable:failed('DatabaseUnavailable'),
    unknown:failed('CommitUnknown'),unique:failed('UniqueViolation','')}
  const all = Object.keys(causes)
  const cases = [['begin',undefined,all],['commit',undefined,all]]
  for (const name of ['read','write']) cases.push([name,'Stock.rows',all.slice(0,3)],
    [name,'Stock.names',['unique']],[name,'Stock.plain',[]])
  for (const [name,table,typed] of cases) for (const kind of all) {
    const cause = problem(kind)
    fail([name,cause,table])
    if (typed.includes(kind)) assert.deepEqual(await app.edit(),causes[kind],name+' '+table+' '+kind)
    else await assert.rejects(app.edit(),{name:'CrkDefect',cause},name+' '+table+' '+kind)
    assert.equal(calls.at(-1),name === 'begin' ? 'begin' : 'rollback')
  }
})

for (const provider of providers) test('the first error that ends a transaction decides its outcome during cleanup with '+provider,async t => {
  const {app,calls,fail,entered} = await open(t,mixed,provider)
  const at = (id,cause) => ['write',cause,id === 3n ? 'Stock.plain' : 'Stock.rows',id]
  const disk = new Error('disk'), later = new Error('later')
  const defect = cause => call => assert.rejects(call,{name:'CrkDefect',cause})
  const conflict = async call => assert.deepEqual(await call,failed('WriteConflict'))
  for (const [n,faults,outcome,writes] of [
    [1,[at(1n,disk),at(2n,problem('conflict')),at(3n,later)],defect(disk),1],
    [1,[at(1n,problem('conflict')),at(2n,disk)],conflict,1],
    [1,[at(2n,problem('conflict')),at(3n,later)],conflict,2],
    [-1,[at(2n,disk),at(3n,later)],defect(disk),2],
    [-1,[at(2n,problem('conflict'))],conflict,2],
    [0,[],call => assert.rejects(call,/helper/),2],
    [0,[at(2n,problem('conflict')),at(3n,later)],call => assert.rejects(call,/helper/),1],
  ]) {
    fail(...faults)
    await outcome(app.unwind(n))
    assert.equal(entered(),1)
    assert.deepEqual(calls,['begin',...Array(writes).fill('write'),'rollback'])
  }
  // Nothing was listed here, so cleanup keeps calling the adapter as before.
  const plain = await open(t,unlisted)
  plain.fail(at(1n,disk),at(2n,problem('conflict')))
  await assert.rejects(plain.app.unwind(1),{name:'CrkDefect'})
  assert.deepEqual(plain.calls,['begin','write','write','write','rollback'])
  // A rollback that throws is a defect even when the adapter tags its error.
  fail(['write',problem('conflict')],['rollback',problem('conflict')])
  await assert.rejects(app.unwind(1),{name:'CrkDefect'})
  // Stopping the application cancels the block. Cleanup cannot undo that.
  const held = await open(t,mixed,provider)
  let stopped
  held.fail(['write',() => { stopped = held.app.stop() },'Stock.rows',1n],['write',problem('conflict'),'Stock.rows',3n])
  await assert.rejects(held.app.acquire(),{name:'CrkCancelled'})
  assert.deepEqual(held.calls,['begin','write','write','rollback'])
  await stopped
  if (provider === 'database') return
  // Cancelling a pending write ends the transaction. Its late error and the
  // later cleanup writes cannot replace that outcome.
  const pending = await open(t,mixed,provider)
  pending.fail(['write',() => { stopped = pending.app.stop(); throw problem('conflict') }])
  await assert.rejects(pending.app.unwind(1),{name:'CrkCancelled'})
  assert.deepEqual(pending.calls,['begin','write','rollback'])
  await stopped
})

for (const provider of providers) test('a malformed read ends the transaction like any other database error with '+provider,async t => {
  const source = `module Stock export (copy)
import DatabaseErrors (WriteConflict)
owns table rows : Int fails WriteConflict
owns table audit : Int fails WriteConflict
transaction all(rows, audit)
copy : () -> Unit needs Database fails WriteConflict
copy() = transaction all do
  ensure do
    rows.write(1, 1)
    held = rows.read(2)
    ()
  cleanup status do
    audit.write(3, 1)
  end
end
end
`
  const {app,calls,fail} = await open(t,source,provider)
  for (const cleanup of [[],[['write',new Error('cleanup'),'Stock.audit']]]) {
    fail(['read',() => 7],...cleanup)
    await assert.rejects(app.copy(),{name:'CrkDefect',message:/expected Int/})
    assert.deepEqual(calls,['begin','write','read','rollback'])
  }
})

for (const provider of providers) test('an ending failure passes every retry without running the block again with '+provider,async t => {
  const {app,calls,fail,entered} = await open(t,mixed,provider)
  fail(['write',problem('conflict')])
  assert.deepEqual(await app.again(1),failed('WriteConflict'))
  assert.equal(entered(),1)
  assert.deepEqual(calls,['begin','write','rollback'])
  fail()
  assert.deepEqual(await app.again(-1),failed('WriteConflict'))
  assert.equal(entered(),9)
})

for (const provider of providers) test('an adapter error keeps its identity when its fields cannot be read with '+provider,async t => {
  const {app,fail} = await open(t,stock,provider)
  const plain = await open(t,stock.replace('Int fails '+both,'Int'),provider)
  let reads = 0
  const trap = (name,fields) => Object.defineProperty(Object.assign(new Error('disk'),fields),name,
    {get() { reads++; throw new Error('getter') }})
  const causes = [trap('databaseFailure'),trap('constraint',{databaseFailure:'unique'}),
    problem('unique',{constraint:{toString() { throw new Error('text') }}})]
  for (const cause of causes) {
    for (const [target,methods] of [[app,[app.put,app.setup]],[plain.app,[plain.app.put,plain.app.setup]]]) {
      reads = 0
      for (const name of ['write','begin','version','setVersion','commit']) {
        for (const set of [fail,plain.fail]) set([name,cause])
        const call = name === 'write' ? methods[0](1,1) : methods[1]()
        await assert.rejects(call,e => e.name === 'CrkDefect' && e.cause === cause)
      }
      if (target === plain.app) assert.equal(reads,0)
    }
  }
})

for (const provider of providers) test('errors from another realm count and objects that imitate them do not with '+provider,async t => {
  const {app,fail} = await open(t,stock,provider)
  fail(['write',runInNewContext("Object.assign(new Error('x'),{databaseFailure:'conflict'})")])
  assert.deepEqual(await app.put(1,1),failed('WriteConflict'))
  const fields = {databaseFailure:'conflict',message:'x',stack:''}
  for (const cause of [fields,Object.assign(Object.create(Error.prototype),fields),new Proxy(problem('conflict'),{})]) {
    fail(['write',cause])
    await assert.rejects(app.put(1,1),e => e.name === 'CrkDefect' && e.cause === cause)
  }
})

// A consumer may re-export a module beside the runtime. A new runtime name
// would then collide with the same name in an existing program (TS2308).
test('generated TypeScript adds no runtime name that a program could already export',{skip:!process.env.CRK_TSC},t => {
  const p = project(t,{Data:`module Data export (DatabaseFailure, put)
error DatabaseFailure
owns table rows : Int
put : Int -> Unit needs Database
put(k) = rows.write(k, 1)
`})
  build(p.file('Data'))
  writeFileSync(join(p.dir,'index.mts'),"export * from './out/Data.js'\nexport * from './out/crk_runtime.js'\n")
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext','--lib','ES2022',
    '--typeRoots',join(p.dir,'none'),'index.mts'],{cwd:p.dir,stdio:'inherit'})
})

test('a listed failure stays typed on a host without Error.isError',async t => {
  const native = Error.isError
  delete Error.isError
  t.after(() => { Error.isError = native })
  const {app,fail} = await open(t)
  fail(['write',problem('conflict')])
  assert.deepEqual(await app.put(1,2),failed('WriteConflict'))
})
