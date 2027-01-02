import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

// Throw from one operation of the synchronous store and record what follows.
async function open(t,source = stock) {
  const p = project(t,{Stock:source})
  build(p.file('Stock'))
  const R = await p.load('crk_runtime')
  const store = R.simulatedStore(), calls = []
  let fault = {}
  const step = (name,run) => (...args) => {
    calls.push(name)
    if (fault.name === name && (!fault.table || fault.table === args[0])) throw fault.cause
    return run(...args)
  }
  const wrap = target => Object.fromEntries(Object.entries(target).map(([name,run]) => [name,step(name,run)]))
  const adapter = {...wrap(store),begin:step('begin',keys => wrap(store.begin(keys)))}
  const app = await (await p.load('Stock')).start({Database:R.database(adapter)})
  t.after(() => app.stop())
  return {app,store,calls,fail(name,cause,table) { calls.length = 0; fault = {name,cause,table} }}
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
    fail('write',cause)
    assert.deepEqual(await app.put(1,1),expected)
    for (const name of ['begin','commit']) {
      fail(name,cause)
      assert.deepEqual(await app.move(1),expected)
      assert.deepEqual(await app.setup(),expected)
    }
    assert.equal(calls.at(-1),'rollback')
  }
  assert.equal(store.read('Stock.stock',1n),undefined)
  assert.equal(store.read('Stock.stock',0n),undefined)
})

test('a database failure leaves the transaction past attempt and retry, then rolls back',async t => {
  const {app,store,calls,fail} = await open(t)
  fail('write',problem('conflict'),'Stock.stock')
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
    fail('write',cause,'Stock.stock')
    for (const call of [() => app.put(1,1),() => app.move(1)])
      await assert.rejects(call(),{name:'CrkDefect',cause})
    assert.deepEqual(calls.slice(1),['begin','write','write','rollback'])
  }
})
