// One contract for every Database store. A harness describes how to open a
// fresh store and, for asynchronous ones, how to provoke real failures.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from '../compiler/build.mjs'

const failures = 'WriteConflict, UniqueViolation, DatabaseUnavailable, CommitUnknown'
export const ledger = `module Ledger export (counts_view, flags_view, notes_view, get, flagged, noted, setup, put, note,
  save, refuse, recover, persist, overflow, bump, contend, bounded, contest, Refused)
import DatabaseErrors (${failures})

owns table counts : Int fails ${failures}
owns table flags : Bool fails ${failures}
owns table notes : Text fails ${failures}
publishes view counts_view
publishes view flags_view
publishes view notes_view
transaction change(counts, flags, notes)
error Refused

migration counts 1 do
  counts.write(0, 10)
end
migration counts 2 do
  n = match counts.read(0) do
    None -> 0
    Some(n) -> n
  end
  counts.write(0, n + 1)
end

get : Int -> Maybe(Int) needs Database fails ${failures}
get(k) = counts.read(k)
flagged : Int -> Maybe(Bool) needs Database fails ${failures}
flagged(k) = flags.read(k)
noted : Int -> Maybe(Text) needs Database fails ${failures}
noted(k) = notes.read(k)

setup : () -> Unit needs Database fails ${failures}
setup() = counts.migrate()
put : (Int, Int) -> Unit needs Database fails ${failures}
put(k, n) = counts.write(k, n)
note : (Int, Text) -> Unit needs Database fails ${failures}
note(k, text) = notes.write(k, text)

save : (Int, Int, Bool, Text) -> (Maybe(Int), Maybe(Text)) needs Database fails ${failures}
save(k, n, flag, text) = transaction change do
  counts.write(k, n)
  flags.write(k, flag)
  notes.write(k, text)
  (counts.read(k), notes.read(k))
end

refuse : Int -> Unit needs Database fails Refused, ${failures}
refuse(k) = transaction change do
  counts.write(k, 1)
  flags.write(k, true)
  fail Refused
end

recover : Int -> Unit needs Database fails ${failures}
recover(k) = transaction change do
  counts.write(k, 1)
  result = attempt do
    counts.write(k, 2)
    if k > 0 then fail Refused else ()
  end
  match result do
    Ok(_) -> ()
    Err(Refused) -> flags.write(k, true)
  end
end

# A database failure must leave the transaction, past this handler and retry.
persist : (Int, Text) -> Unit needs Database fails Refused, ${failures}
persist(k, text) = transaction change do
  counts.write(k, 1)
  result = attempt do
    retry(attempts(3)) do
      notes.write(k, text)
      if k < 0 then fail Refused else ()
    end
  end
  match result do
    Ok(_) -> counts.write(k, 2)
    Err(Refused) -> fail Refused
  end
end

depth : Int -> Int
depth(n) = if n == 0 then 0 else 1 + depth(n - 1)
overflow : Int -> Unit needs Database fails ${failures}
overflow(k) = transaction change do
  counts.write(k, 1)
  counts.write(k, depth(1000))
end

bump : Int -> Int needs Database fails ${failures}
bump(k) = transaction change do
  n = match counts.read(k) do
    None -> 1
    Some(n) -> n + 1
  end
  counts.write(k, n)
  n
end

bounded : Int -> Int needs Database, Clock fails Timeout, ${failures}
bounded(k) = Clock.timeout(milliseconds(50)) do
  bump(k)
end

# The read wins while the transaction has finished its last write.
contest : Int -> Int needs Database fails ${failures}
contest(k) = race do
  do
    _ = flags.read(k)
    0
  end
  transaction change do
    counts.write(k, 7)
    7
  end
end

contend : Int -> Maybe(Text) needs Database fails ${failures}
contend(k) = transaction change do
  before = notes.read(k)
  counts.write(k, 100)
  flags.write(k, true)
  notes.write(k, "mine")
  before
end

end
`

// Only notes list a failure. The parent comes before the module it reads.
const desk = `module Desk export (peek, file)
import DatabaseErrors (UniqueViolation, DatabaseUnavailable)
peek : Int -> Maybe(Text) needs Database fails UniqueViolation, DatabaseUnavailable
peek(k) = Shelf.notes_view.read(k)
file : (Int, Text, Text) -> Unit needs Database fails UniqueViolation, DatabaseUnavailable
file(k, note, entry) = Shelf.file(k, note, entry)
module Shelf export (notes_view, file)
import DatabaseErrors (UniqueViolation, DatabaseUnavailable)
owns table notes : Text fails UniqueViolation, DatabaseUnavailable
owns table audit : Text
publishes view notes_view
transaction change(notes, audit)
file : (Int, Text, Text) -> Unit needs Database fails UniqueViolation, DatabaseUnavailable
file(k, note, entry) = transaction change do
  ensure do
    retry(attempts(3)) do
      audit.write(k, entry)
      notes.write(k, note)
    end
  cleanup status do
    notes.write(k + 1, note)
    audit.write(k + 1, entry)
  end
end
end
end
`

// Override single operations while keeping the rest of a real adapter.
export function intercept(adapter,{transaction:inner = {},...outer}) {
  const wrap = (target,names,hooks) => Object.fromEntries(names.map(name => [name,(...args) => {
    const next = () => target[name](...args)
    return hooks[name] ? hooks[name](next,...args) : next()
  }]))
  return {
    ...wrap(adapter,['read','write','version'],outer),
    async begin(...args) {
      return wrap(await adapter.begin(...args),
        ['read','write','version','setVersion','commit','rollback'],inner)
    }
  }
}

export function buildLedger(dir) {
  const file = join(dir,'Ledger.crk')
  writeFileSync(file,ledger)
  build(file)
}
export async function loadLedger(dir) {
  const load = name => import(pathToFileURL(join(dir,'out',name+'.js')))
  return {runtime:await load('crk_runtime'),program:await load('Ledger')}
}

export function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return {promise,resolve}
}

const key = name => 'Ledger.'+name
const some = value => ({tag:'Some',args:[value]}), none = {tag:'None',args:[]}
const ok = value => ({tag:'Ok',args:[value]})
const failed = (tag,...args) => ({tag:'Err',args:[{tag,args}]})
const cancelled = {name:'CrkCancelled'}

/**
 * Register the suite with node:test. open(runtime) returns a harness:
 *   adapter, close()
 * and, when the async option is true:
 *   idle()              reject unless every connection is released
 *   occupy()            hold every connection, resolve to a release function
 *   block()             make the next row operation wait, resolve to a release function
 *   blocked()           resolve once an operation is waiting for block()
 *   unique(table,name)  add a unique constraint on the values of a table
 *   unreachable()       an adapter that cannot connect
 *   losing(applied)     an adapter that loses its connection during commit
 */
export function databaseConformance(test,name,open,{async}) {
  let dir, runtime, program, other
  test.before(async () => {
    dir = mkdtempSync(join(tmpdir(),'cork-store-'))
    buildLedger(dir)
    ;({runtime,program} = await loadLedger(dir))
    if (async) {
      const file = join(dir,'desk','Desk.crk'), output = name => import(pathToFileURL(join(dir,'desk','out',name+'.js')))
      mkdirSync(join(dir,'desk'))
      writeFileSync(file,desk)
      build(file)
      other = {runtime:await output('crk_runtime'),program:await output('Desk')}
    }
  })
  test.after(() => rmSync(dir,{recursive:true,force:true}))

  async function setup(t) {
    const store = await open(runtime)
    const apps = []
    t.after(async () => {
      await Promise.all(apps.map(app => app.stop()))
      await store.close()
    })
    return {store,async start(adapter = store.adapter,options) {
      const Database = (async ? runtime.asyncDatabase : runtime.database)(adapter)
      const app = await program.start({Database,Clock:runtime.real_clock},options)
      apps.push(app)
      return app
    }}
  }
  const shared = (title,run) => test(name+': '+title,{timeout:60000},async t => {
    const context = await setup(t)
    await run(context,t)
    if (async) await context.store.idle()
  })

  shared('stores every value type exactly and replaces rows',async ({start}) => {
    const app = await start()
    assert.deepEqual(await app.get(1),ok(none))
    const big = -(2n**200n)
    for (const n of [0n,-1n,9007199254740993n,big]) {
      assert.equal((await app.put(n,n)).tag,'Ok')
      assert.deepEqual(await app.get(n),ok(some(n)))
    }
    for (const text of ['','true','42',"'; DROP TABLE rows; --",'é\n\u{1f9ea}','e\u0301',' padded\t']) {
      await app.note(1,text)
      assert.deepEqual(await app.noted(1),ok(some(text)))
    }
    // Each key keeps its own row, also where a Number would merge two keys.
    const keys = [1n,2n,9007199254740992n,9007199254740993n]
    for (const [row,id] of keys.entries()) assert.equal((await app.put(id,row)).tag,'Ok')
    for (const [row,id] of keys.entries()) assert.deepEqual(await app.get(id),ok(some(BigInt(row))))
    for (const flag of [true,false]) {
      await app.save(2,1,flag,'')
      assert.deepEqual(await app.flagged(2),ok(some(flag)))
    }
  })

  shared('reads its own writes and commits several tables together',async ({start}) => {
    const app = await start()
    assert.deepEqual(await app.save(1,5,false,'five'),ok([some(5n),some('five')]))
    const reader = await start()
    assert.deepEqual(await reader.get(1),ok(some(5n)))
    assert.deepEqual(await reader.flagged(1),ok(some(false)))
    assert.deepEqual(await reader.noted(1),ok(some('five')))
  })

  shared('rolls back a typed failure and commits after one is handled',async ({start}) => {
    const app = await start()
    assert.deepEqual(await app.refuse(1),failed('Refused'))
    assert.deepEqual(await app.get(1),ok(none))
    assert.deepEqual(await app.flagged(1),ok(none))
    assert.equal((await app.recover(1)).tag,'Ok')
    assert.deepEqual(await app.get(1),ok(some(2n)))
    assert.deepEqual(await app.flagged(1),ok(some(true)))
  })

  shared('rolls back a defect',async ({start}) => {
    const app = await start(undefined,{maxFrames:100})
    await assert.rejects(app.overflow(1),{name:'CrkDefect',message:/frame limit/})
    assert.deepEqual(await app.get(1),ok(none))
  })

  shared('migrates once and rejects a newer stored version',async ({store,start}) => {
    const app = await start()
    assert.equal((await app.setup()).tag,'Ok')
    assert.deepEqual(await app.get(0),ok(some(11n)))
    await app.put(0,50)
    assert.equal((await (await start()).setup()).tag,'Ok')
    assert.deepEqual(await app.get(0),ok(some(50n)))
    const signal = new AbortController().signal
    const transaction = await store.adapter.begin([key('counts')],{migration:true},signal)
    assert.equal(await transaction.version(key('counts'),signal),2)
    await transaction.setVersion(key('counts'),3,signal)
    await transaction.commit()
    await assert.rejects(app.setup(),{name:'CrkDefect',message:/unsupported migration version for Ledger.counts/})
    assert.deepEqual(await app.get(0),ok(some(50n)))
  })

  if (!async) return
  const asynchronous = shared

  // The other write is to the last table of the transaction, so a store that
  // publishes any table before it finds the conflict leaves a change behind.
  asynchronous('rejects a competing transaction without partial writes',async ({store,start}) => {
    const rival = await start()
    await rival.put(1,1)
    let competed = false
    const app = await start(intercept(store.adapter,{transaction:{async read(next) {
      const value = await next()
      if (!competed) {
        competed = true
        assert.equal((await rival.note(1,'theirs')).tag,'Ok')
      }
      return value
    }}}))
    assert.deepEqual(await app.contend(1),failed('WriteConflict'))
    assert.deepEqual(await rival.noted(1),ok(some('theirs')))
    assert.deepEqual(await rival.get(1),ok(some(1n)))
    assert.deepEqual(await rival.flagged(1),ok(none))
    assert.deepEqual(await app.contend(1),ok(some('theirs')))
    assert.deepEqual(await rival.get(1),ok(some(100n)))
  })

  asynchronous('ends the transaction on a unique violation despite a handler',async ({store,start}) => {
    await store.unique(key('notes'),'one_note')
    let writes = 0
    const app = await start(intercept(store.adapter,{transaction:{write(next,table) {
      if (table === key('notes')) writes++
      return next()
    }}}))
    assert.equal((await app.note(1,'taken')).tag,'Ok')
    assert.deepEqual(await app.note(2,'taken'),failed('UniqueViolation','one_note'))
    assert.deepEqual(await app.noted(2),ok(none))
    writes = 0
    assert.deepEqual(await app.persist(3,'taken'),failed('UniqueViolation','one_note'))
    assert.equal(writes,1)
    assert.deepEqual(await app.get(3),ok(none))
    assert.equal((await app.persist(4,'free')).tag,'Ok')
  })

  asynchronous('handles only the failures of the table and keeps the first error',async ({store},t) => {
    const shelf = name => 'Desk.Shelf.'+name
    await store.unique(shelf('notes'),'one_note')
    await store.unique(shelf('audit'),'one_entry')
    const writes = []
    async function start(adapter) {
      const app = await other.program.start({Database:other.runtime.asyncDatabase(adapter)})
      t.after(() => app.stop())
      return app
    }
    const app = await start(intercept(store.adapter,{transaction:{
      write(next,table) { writes.push(table); return next() }}}))
    const signal = new AbortController().signal
    await store.adapter.write(shelf('notes'),100n,'taken',signal)
    await store.adapter.write(shelf('audit'),100n,'taken',signal)
    // Both tables break a constraint. Only notes list it, so order matters.
    await assert.rejects(app.file(1,'taken','taken'),({name,cause}) =>
      name === 'CrkDefect' && cause.databaseFailure === 'unique' && cause.constraint === 'one_entry')
    assert.deepEqual(writes.splice(0),[shelf('audit')])
    assert.deepEqual(await app.file(1,'taken','free'),failed('UniqueViolation','one_note'))
    assert.deepEqual(writes,[shelf('audit'),shelf('notes')])
    assert.deepEqual(await app.peek(1),ok(none))
    assert.deepEqual(await app.peek(100),ok(some('taken')))
    assert.deepEqual(await (await start(await store.unreachable())).peek(1),failed('DatabaseUnavailable'))
  })

  asynchronous('reports an unavailable database from every operation',async ({store,start}) => {
    const offline = await store.unreachable()
    let calls = 0
    const app = await start(Object.fromEntries(['read','write','version','begin'].map(method =>
      [method,(...args) => { calls++; return offline[method](...args) }])))
    for (const call of [() => app.get(1),() => app.put(1,1),() => app.bump(1),() => app.setup()]) {
      calls = 0
      assert.deepEqual(await call(),failed('DatabaseUnavailable'))
      // No retry: one failed call reaches the store once.
      assert.equal(calls,1)
    }
  })

  for (const applied of [true,false])
    asynchronous('reports an unknown commit that was '+(applied ? '' : 'not ')+'applied, without a retry',async ({store,start}) => {
      let begins = 0
      const losing = await store.losing(applied)
      const app = await start({...losing,begin(...args) { begins++; return losing.begin(...args) }})
      assert.deepEqual(await app.bump(1),failed('CommitUnknown'))
      assert.equal(begins,1)
      assert.deepEqual(await (await start()).get(1),ok(applied ? some(1n) : none))
    })

  asynchronous('cancels while waiting for a connection',async ({store,start}) => {
    for (const method of ['bump','get','setup']) {
      const release = await store.occupy()
      const app = await start()
      const call = app[method](...(method === 'setup' ? [] : [1]))
      const rejected = assert.rejects(call,cancelled)
      await new Promise(resolve => setTimeout(resolve,20))
      await app.stop()
      await rejected
      await release()
      await store.idle()
    }
    assert.deepEqual(await (await start()).get(1),ok(none))
  })

  asynchronous('cancels reads and writes in progress',async ({store,start}) => {
    for (const [method,...args] of [['get',1],['put',1,1],['bump',1],['save',1,1,true,'']]) {
      const release = await store.block()
      try {
        const app = await start()
        const rejected = assert.rejects(app[method](...args),cancelled)
        await store.blocked()
        await app.stop()
        await rejected
        // A write must end on the server too, not wait for its lock. A single
        // read holds nothing, so its statement may finish later.
        if (method !== 'get') await store.idle()
      } finally { await release() }
      await store.idle()
    }
    const app = await start()
    assert.deepEqual(await app.get(1),ok(none))
    const release = await store.block()
    assert.deepEqual(await app.bounded(1),failed('Timeout'))
    await release()
    assert.deepEqual(await app.get(1),ok(none))
  })

  asynchronous('cancels after the last write and before commit',async ({store,start}) => {
    // Settle both operations in one turn. The race then cancels a branch
    // that has no operation in progress, so only the commit check can stop it.
    const read = deferred(), write = deferred(), calls = []
    let writing
    const app = await start(intercept(store.adapter,{
      async read(next) { const value = await next(); read.resolve(); await write.promise; return value },
      transaction:{
        async write(next,table,id,value,signal) {
          writing = signal
          await next()
          await read.promise
          write.resolve()
          await null
        },
        commit(next) { calls.push('commit'); return next() },
        rollback(next) { calls.push('rollback'); return next() }
      }
    }))
    assert.deepEqual(await app.contest(1),ok(0n))
    assert.equal(writing.aborted,false)
    assert.deepEqual(calls,['rollback'])
    assert.deepEqual(await (await start()).get(1),ok(none))
  })

  asynchronous('observes a commit that is cancelled after it was sent',async ({store,start}) => {
    let app, stopped
    app = await start(intercept(store.adapter,{transaction:{async commit(next) {
      stopped = app.stop()
      await next()
    }}}))
    assert.deepEqual(await app.bump(1),ok(1n))
    await stopped
    assert.deepEqual(await (await start()).get(1),ok(some(1n)))
  })

  asynchronous('rejects the later of two overlapping transactions',async ({store,start}) => {
    const rival = await start()
    await rival.put(1,1)
    let competed = false
    const app = await start(intercept(store.adapter,{transaction:{async read(next) {
      const value = await next()
      if (!competed) {
        competed = true
        assert.deepEqual(await rival.bump(1),ok(2n))
      }
      return value
    }}}))
    assert.deepEqual(await app.bump(1),failed('WriteConflict'))
    assert.deepEqual(await rival.get(1),ok(some(2n)))
    assert.deepEqual(await app.bump(1),ok(3n))
  })

  asynchronous('applies concurrent migrations once',async ({store,start}) => {
    let versions = 0
    const counting = () => intercept(store.adapter,{transaction:{setVersion(next) { versions++; return next() }}})
    const apps = await Promise.all([start(counting()),start(counting()),start(counting())])
    for (const result of await Promise.all(apps.map(app => app.setup()))) assert.equal(result.tag,'Ok')
    assert.equal(versions,2)
    assert.deepEqual(await apps[0].get(0),ok(some(11n)))
  })
}
