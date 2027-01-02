// One contract for every Database store. A harness describes how to open a
// fresh store.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from '../compiler/build.mjs'

const failures = 'WriteConflict, UniqueViolation, DatabaseUnavailable, CommitUnknown'
export const ledger = `module Ledger export (counts_view, flags_view, notes_view, get, flagged, noted, setup, put, note,
  save, refuse, recover, overflow, bump, contend, Refused)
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

const key = name => 'Ledger.'+name
const some = value => ({tag:'Some',args:[value]}), none = {tag:'None',args:[]}
const ok = value => ({tag:'Ok',args:[value]})
const failed = (tag,...args) => ({tag:'Err',args:[{tag,args}]})

/**
 * Register the suite with node:test. open(runtime) returns a harness:
 *   adapter, close()
 * and, when the async option is true:
 *   idle()   reject unless every connection is released
 */
export function databaseConformance(test,name,open,{async}) {
  let dir, runtime, program
  test.before(async () => {
    dir = mkdtempSync(join(tmpdir(),'cork-store-'))
    buildLedger(dir)
    ;({runtime,program} = await loadLedger(dir))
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
      const app = await program.start({Database},options)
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

  asynchronous('applies concurrent migrations once',async ({store,start}) => {
    let versions = 0
    const counting = () => intercept(store.adapter,{transaction:{setVersion(next) { versions++; return next() }}})
    const apps = await Promise.all([start(counting()),start(counting()),start(counting())])
    for (const result of await Promise.all(apps.map(app => app.setup()))) assert.equal(result.tag,'Ok')
    assert.equal(versions,2)
    assert.deepEqual(await apps[0].get(0),ok(some(11n)))
  })
}
