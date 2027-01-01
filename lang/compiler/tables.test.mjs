import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { checkedFormat } from '../checker/format.mjs'
import { printChecked } from '../checker/print.mjs'
import { verify } from '../verify/runner.mjs'
import { cli } from './cli.mjs'
import { build } from './build.mjs'

const billing = `module Billing export (Refunds)
  module Refunds export (refunds_view, history, setup, save, settle, Refused)
    owns table refunds
    owns table audit : Bool
    publishes view refunds_view
    publishes view history from audit
    migration refunds 1 do
      refunds.write(0, 10)
    end
    migration refunds 2 do
      refunds.write(0, 20)
    end
    transaction record(refunds, audit)
    error Refused

    setup : () -> Unit needs Database
    setup() = refunds.migrate()
    save : (Int, Int) -> Unit needs Database
    save(k, amount) = refunds.write(k, amount)
    settle : (Int, Bool) -> Maybe(Int) needs Database fails Refused
    settle(k, approved) = transaction record do
      refunds.write(k, 100)
      audit.write(k, approved)
      if approved then refunds.read(k) else fail Refused
    end
  end
end
`

const orders = `module Orders export (lookup, recorded)
  uses Billing.Refunds
  lookup : Int -> Maybe(Int) needs Database
  lookup(k) = Billing.Refunds.refunds_view.read(k)
  recorded : Int -> Maybe(Bool) needs Database
  recorded(k) = Billing.Refunds.history.read(k)
end
`

function project(t) {
  const dir = mkdtempSync(join(tmpdir(),'cork-tables-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const filename = join(dir,'Orders.crk')
  writeFileSync(join(dir,'Billing.crk'),billing)
  writeFileSync(filename,orders)
  return {filename, check:source => check(source,{filename,tree:true}),
    load:name => import(pathToFileURL(join(dir,'out',name+'.js')))}
}

test('foreign access names the exact owner and published view, even through parent imports', t => {
  const p = project(t)
  for (const dependency of ['uses Billing.Refunds','import Billing']) {
    for (const action of ['write(1, 100)','read(1)','migrate()']) {
      assert.throws(() => p.check(`${dependency}
bad : () -> Unit
bad() = Billing.Refunds.refunds.${action}`), /Billing\.Refunds owns table refunds.*refunds_view/)
    }
  }
  assert.throws(() => p.check(`import Billing.Refunds (refunds_view)
bad : () -> Unit needs Database
bad() = refunds_view.write(1, 2)`), /read-only view Billing\.Refunds\.refunds_view.*owner Billing\.Refunds/)
  assert.throws(() => check(billing.replace('  module Refunds',`  bad : () -> Unit needs Database
  bad() = Refunds.refunds.write(1, 2)
  module Refunds`)), /Billing\.Refunds owns table refunds.*refunds_view/)
})

test('only local table capabilities can be used for migrations, views and transactions',t => {
  const p = project(t)
  for (const declaration of ['migration Billing.Refunds.refunds 1 do () end',
    'transaction steal(Billing.Refunds.refunds)','publishes view fake from Billing.Refunds.refunds'])
    assert.throws(() => p.check('uses Billing.Refunds\n'+declaration), /Billing\.Refunds owns table refunds/)
  assert.throws(() => check(billing.replace('export (refunds_view','export (refunds, refunds_view')), /cannot export table/)
  assert.throws(() => check(billing.replace('from audit','from unknown')), /unknown.*table/)
  assert.throws(() => check(billing.replace('migration refunds 2','migration refunds 1')), /migration.*version/)
  assert.throws(() => check(billing.replace('refunds.write(0, 10)','audit.write(0, true)')), /outside.*migration/)
  assert.throws(() => check(billing.replace('refunds.write(0, 10)','fail Refused')), /migration.*fail/)
})

test('transaction declarations constrain access and preserve effect and type checks', () => {
  for (const [before,after,reason] of [
    ['transaction record do','transaction missing do',/undeclared transaction/],
    ['record(refunds, audit)','record(refunds)',/audit.*outside.*transaction/],
    ['record(refunds, audit)','record(refunds, refunds)',/duplicate.*refunds/],
    ['record(refunds, audit)','record(missing)',/unknown.*table/],
    ['refunds.write(k, 100)','save(k, 100)',/transaction.*direct/],
    ['refunds.write(k, 100)','Clock.wait(seconds(1))',/transaction/],
    ['refunds.write(k, 100)','transaction record do () end',/nested transaction/],
    ['refunds.write(k, amount)','refunds.write(k, true)',/Int.*Bool|Bool.*Int/],
    ['Unit needs Database\n    save','Unit\n    save',/omits needs Database/],
  ]) assert.throws(() => check(billing.replace(before,after)),reason)
})

test('checked printing preserves owner declarations, references and ordinary identifiers', t => {
  const p = project(t)
  for (const source of [billing,orders]) {
    const options = {filename:source === orders ? p.filename : undefined,tree:true}
    const {tree} = check(checkedFormat(source),options)
    assert.deepEqual(check(printChecked(tree),options).tree,tree)
  }
  for (const id of ['transaction','migration','owns','table','publishes','view','from'])
    check(id+' : Int -> Int\n'+id+'(n) = n')
  check('service Database do read : Int -> Int end\nf : Int -> Int needs Database\nf(n) = Database.read(n)')
})

test('generated owner and consumer share a supplied adapter, commit, roll back and migrate once', async t => {
  const p = project(t)
  build(p.filename)
  const R = await p.load('crk_runtime')
  const store = R.simulatedStore()
  const supply = {Database:R.database(store)}
  const owner = await (await p.load('Billing.Refunds')).start(supply)
  const reader = await (await p.load('Orders')).start(supply)
  const separate = await (await p.load('Orders')).start({Database:R.database()})
  t.after(() => Promise.all([owner.stop(),reader.stop(),separate.stop()]))
  assert.deepEqual(R.unwrap(await reader.lookup(0)),R.none)
  R.unwrap(await owner.setup())
  assert.deepEqual(R.unwrap(await reader.lookup(0)),R.some(20n))
  R.unwrap(await owner.save(0, 99))
  R.unwrap(await owner.setup())
  assert.deepEqual(R.unwrap(await reader.lookup(0)),R.some(99n))
  assert.equal((await owner.settle(0,false)).tag,'Err')
  assert.deepEqual(R.unwrap(await reader.lookup(0)),R.some(99n))
  assert.deepEqual(R.unwrap(await reader.recorded(0)),R.none)
  assert.deepEqual(R.unwrap(await owner.settle(0,true)),R.some(100n))
  assert.deepEqual(R.unwrap(await reader.lookup(0)),R.some(100n))
  assert.deepEqual(R.unwrap(await reader.recorded(0)),R.some(true))
  assert.deepEqual(R.unwrap(await separate.lookup(0)),R.none)
  assert.throws(() => R.database({}),/adapter/)
})

test('verification runs with an isolated simulated database per example', async t => {
  const p = project(t)
  writeFileSync(p.filename,orders.replace(/end\n$/,`test "write through owner" do
    Billing.Refunds.save(4, 70)
    expect lookup(4) == Some(70)
  end
  test "new store" do
    expect lookup(4) == None
  end
end
`))
  const report = await verify(p.filename,{cases:2})
  assert.equal(report.ok,true)
  const examples = report.checks.filter(c => ['write through owner','new store'].includes(c.name))
  assert.deepEqual(examples.map(c => c.status),['Passed','Passed'])
})

test('run simulates Database only for table programs and keeps user services distinct', async t => {
  const p = project(t)
  const output = []
  const run = async source => {
    writeFileSync(p.filename,source)
    return cli(['run',p.filename],{log:s=>output.push(s),error:s=>output.push(s)})
  }
  assert.equal(await run(`owns table notes : Text
main : () -> Maybe(Text) needs Database
main() = do
  notes.write(1, "saved")
  notes.read(1)
end`),0)
  assert.match(output.pop(),/Some\("saved"\)/)
  assert.notEqual(await run(`service Database do fetch : () -> Int end
main : () -> Int needs Database
main() = Database.fetch()`),0)
  assert.match(output.pop(),/missing service Database/)
})

test('the adapter receives the declared tables and rolls back defects including migration versions', async t => {
  const p = project(t)
  build(p.filename,{sourceMap:true})
  const R = await p.load('crk_runtime')
  const store = R.simulatedStore()
  const events = []
  const adapter = {...store, begin(keys) {
    events.push(keys)
    const tx = store.begin(keys)
    return {...tx,
      write(key,id,value) {
        tx.write(key,id,value)
        if (value === 20n || value === true) throw new Error('write defect')
      },
      rollback() { events.push('rollback'); tx.rollback() }
    }
  }}
  const app = await (await p.load('Billing.Refunds')).start({Database:R.database(adapter)})
  t.after(() => app.stop())
  await assert.rejects(app.setup(),/write defect/)
  await assert.rejects(app.settle(1,true),/write defect/)
  const refunds = 'Billing.Refunds.refunds'
  assert.deepEqual(events,[[refunds],'rollback',[refunds,'Billing.Refunds.audit'],'rollback'])
  assert.equal(store.read(refunds,0n),undefined)
  assert.equal(store.read(refunds,1n),undefined)
  const tx = store.begin([refunds])
  assert.equal(tx.version(refunds),0)
  tx.rollback()
  store.write(refunds,0n,'invalid')
  const reader = await (await p.load('Orders')).start({Database:R.database(store)})
  t.after(() => reader.stop())
  await assert.rejects(reader.lookup(0),/expected Int/)
})

test('transactions and migrations reject every thrown commit value and discard staged changes', async t => {
  const p = project(t)
  writeFileSync(p.filename,`module Orders export (save, setup)
  owns table rows
  transaction update(rows)
  done : () -> Unit
  done() = ()
  save : () -> Unit needs Database
  save() = transaction update do
    rows.write(1, 7)
    done()
  end
  migration rows 1 do
    rows.write(1, 7)
    done()
  end
  setup : () -> Unit needs Database
  setup() = rows.migrate()
end`)
  build(p.filename)
  const R = await p.load('crk_runtime')
  const {start} = await p.load('Orders')
  const rows = 'Orders.rows'
  const success = Symbol('success')
  for (const [kind,method,version] of [['transaction','save',0],['migration','setup',1]]) {
    for (const value of [null,undefined,false,0,'',new Error('commit failed'),success]) {
      const commits = value === success
      const action = commits ? 'succeeds' : 'throws ' + (value === '' ? '""' : String(value))
      await t.test(kind + ' commit ' + action, async t => {
        const store = R.simulatedStore()
        let rollbacks = 0
        const adapter = {...store, begin(keys) {
          const tx = store.begin(keys)
          return {...tx,
            commit() { if (!commits) throw value; tx.commit() },
            rollback() { rollbacks++; tx.rollback() }
          }
        }}
        const app = await start({Database:R.database(adapter)})
        t.after(() => app.stop())
        if (commits) assert.equal((await app[method]()).tag,'Ok')
        else await assert.rejects(app[method](),{name:'CrkDefect',cause:value})
        assert.equal(rollbacks,commits ? 0 : 1)
        assert.equal(store.read(rows,1n),commits ? 7n : undefined)
        const tx = store.begin([rows])
        assert.equal(tx.version(rows),commits ? version : 0)
        tx.rollback()
      })
    }
  }
})

test('falsy exceptions from other database operations reach the caller as defects', async t => {
  const p = project(t)
  build(p.filename)
  const R = await p.load('crk_runtime')
  const owner = await p.load('Billing.Refunds')
  const reader = await p.load('Orders')
  for (const [operation,run] of [
    ['read',app => app.lookup(1)],
    ['write',app => app.save(1,7)],
    ['begin',app => app.setup()],
    ['version',app => app.setup()],
    ['setVersion',app => app.setup()],
    ['rollback',app => app.settle(1,false)],
  ]) {
    const store = R.simulatedStore()
    const fail = () => { throw undefined }
    const adapter = operation in store ? {...store,[operation]:fail} :
      {...store,begin:keys => ({...store.begin(keys),[operation]:fail})}
    const module = operation === 'read' ? reader : owner
    const app = await module.start({Database:R.database(adapter)})
    t.after(() => app.stop())
    await assert.rejects(run(app),{name:'CrkDefect',cause:undefined},operation)
    assert.equal(store.read('Billing.Refunds.refunds',0n),undefined)
    assert.equal(store.read('Billing.Refunds.refunds',1n),undefined)
  }
})

test('table diagnostics survive listed imports and structured checks', async t => {
  const p = project(t)
  assert.throws(() => p.check('import Billing.Refunds (refunds)'),/Billing\.Refunds owns table refunds.*refunds_view/)
  writeFileSync(p.filename,`uses Billing.Refunds
bad : () -> Unit needs Database
bad() = Billing.Refunds.refunds.write(1, 10)`)
  const lines = []
  const status = await cli(['check',p.filename,'--suggest','--json'],{log:s=>lines.push(s),error:assert.fail})
  assert.equal(status,1)
  const [issue] = JSON.parse(lines[0]).diagnostics
  assert.equal(issue.code,'TABLE_OWNERSHIP')
  assert.equal(issue.line,3)
  assert.equal(issue.owner,'Billing.Refunds')
  assert.equal(issue.view,'Billing.Refunds.refunds_view')
})

test('sibling owners can reuse a spelling without sharing authority or data', async t => {
  const p = project(t)
  const source = `module Orders export (A, B)
  module A export (rows_view, save)
    owns table rows
    publishes view rows_view
    save : () -> Unit needs Database
    save() = rows.write(1, 7)
  end
  module B export ()
    owns table rows
    test "separate keys" do
      A.save()
      rows.write(1, 2)
      expect rows.read(1) == Some(2)
      expect A.rows_view.read(1) == Some(7)
    end
  end
end`
  assert.throws(() => p.check(source.replace('rows.write(1, 2)','A.rows.write(1, 2)')),/Orders.A owns table rows.*rows_view/)
  writeFileSync(p.filename,source)
  const report = await verify(p.filename,{cases:2})
  assert.equal(report.checks.find(c => c.name === 'separate keys').status,'Passed')
})

test('transactions never overwrite a competing change with an old snapshot', async t => {
  const p = project(t)
  build(p.filename)
  const store = (await p.load('crk_runtime')).simulatedStore()
  const tx = store.begin(['a','b'])
  tx.write('a',1n,2n)
  store.write('b',1n,5n)
  assert.throws(() => tx.commit(),/conflict/)
  tx.rollback()
  assert.equal(store.read('a',1n),undefined)
  assert.equal(store.read('b',1n),5n)
})

test('transaction remains an ordinary name next to a boolean operator and block',() => {
  check('transaction : Bool\ntransaction = true\nf : Bool\nf = transaction and do true end')
})
