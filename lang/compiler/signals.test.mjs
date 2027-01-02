import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { getEventListeners } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as turn } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { build } from './build.mjs'

const source = `module Work export (Missing, Counter, memory, pause, guarded, record, next, missing)
error Missing(Int)

service Counter do
  add : () -> Int
end

provider memory : Counter do
  state : Int = 0
  add() = do
    state.put(state.get() + 1)
    state.get()
  end
end

owns table stock
transaction change(stock)

foreign "host:gate" do
  enter : Text -> Unit needs Js fails JsError, BadData
end

pause : Text -> Unit needs Js fails JsError, BadData
pause(name) = enter(name)

guarded : Text -> Text needs Js fails JsError, BadData
guarded(name) = ensure do
  enter(name)
  name
cleanup status do
  _ = attempt do
    enter(if status == Completed then "completed" else if status == Cancelled then "cancelled" else "other")
  end
  ()
end

record : Int -> Unit needs Js, Database fails JsError, BadData
record(id) = do
  enter("before")
  transaction change do
    stock.write(id, 1)
    stock.write(id + 1, 1)
  end
  enter("after commit")
end

next : () -> Int needs Counter
next() = Counter.add()

missing : Int -> Int needs Counter fails Missing
missing(n) = fail Missing(n)
`

async function setup(t) {
  const root = mkdtempSync(join(tmpdir(),'cork-signal-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'Work.crk'),source)
  build(join(root,'Work.crk'))
  const load = name => import(pathToFileURL(join(root,'out',name+'.js')))
  const [{start,memory},runtime] = await Promise.all(['Work','crk_runtime'].map(load))
  async function open() {
    const store = runtime.simulatedStore(), gate = gates()
    const app = await start({Js:runtime.real_js,Counter:memory,Database:runtime.database(store)},{host:gate.host})
    t.after(() => { gate.open(); return app.stop() })
    return {app,store,gate}
  }
  return {root,runtime,open}
}
// Each named wait stays open until released. It ignores the abort signal, so a
// test controls exactly when cancelled work settles.
function gates() {
  const waits = new Map(), events = []
  let free = false
  const at = name => {
    if (!waits.has(name)) waits.set(name,{entered:Promise.withResolvers(),released:Promise.withResolvers()})
    return waits.get(name)
  }
  function enter(name) {
    events.push(name)
    at(name).entered.resolve()
    return free ? null : at(name).released.promise
  }
  return {
    events,host:{gate:{enter}},
    entered:name => at(name).entered.promise,
    release:name => at(name).released.resolve(null),
    open() { free = true; for (const wait of waits.values()) wait.released.resolve(null) }
  }
}
const outcome = call => call.then(value => value,error => error.name)
const ok = value => ({tag:'Ok',args:[value]})

test('a signal cancels its own calls and leaves others running',async t => {
  const {runtime,open} = await setup(t)
  const {app,gate} = await open()
  const controller = new AbortController()
  const view = runtime.withSignal(app,controller.signal)
  assert.ok(!('stop' in view) && !('withHost' in view) && Object.isFrozen(view))
  const mine = outcome(view.pause('mine')), other = outcome(app.pause('other'))
  await Promise.all(['mine','other'].map(gate.entered))
  controller.abort()
  gate.release('mine')
  assert.equal(await mine,'CrkCancelled')
  gate.release('other')
  assert.deepEqual(await other,ok(null))
  const fresh = runtime.withSignal(app,new AbortController().signal)
  assert.deepEqual([await fresh.next(),await app.next()],[ok(1n),ok(2n)])
  const fake = {aborted:false,addEventListener() {},removeEventListener() {}}
  for (const bad of [[{},controller.signal],[app,undefined],[app,{}],[app,fake]]) assert.throws(() => runtime.withSignal(...bad),TypeError)
  await app.stop()
  await assert.rejects(fresh.next(),runtime.CrkStopped)
})

test('a signal and stop give the same cleanup, rollback and outcome',{timeout:20000},async t => {
  const {runtime,open} = await setup(t)
  // Each script cancels at one moment and says what the caller must observe.
  const moments = {
    async 'during the body'({run,gate,cancel}) {
      const call = run('guarded','body')
      await gate.entered('body')
      cancel()
      gate.release('body')
      await gate.entered('cancelled')
      gate.release('cancelled')
      assert.equal(await call,'CrkCancelled')
      assert.deepEqual(gate.events,['body','cancelled'])
    },
    async 'during cleanup'({run,gate,cancel}) {
      const call = run('guarded','body')
      gate.release('body')
      await gate.entered('completed')
      cancel()
      gate.release('completed')
      assert.deepEqual(await call,ok('body'))
      assert.deepEqual(gate.events,['body','completed'])
    },
    // A synchronous transaction contains no wait. An abort from inside the
    // adapter takes effect at the next wait, after both rows are stored.
    async 'during a transaction'({run,gate,cancel,store}) {
      const {begin} = store
      store.begin = tables => {
        const transaction = begin(tables), {write} = transaction
        transaction.write = (...row) => { write(...row); cancel() }
        return transaction
      }
      gate.release('before')
      assert.equal(await run('record',1),'CrkCancelled')
      assert.deepEqual([1n,2n].map(id => store.read('Work.stock',id)),[1n,1n])
      assert.deepEqual(gate.events,['before'])
    },
    async 'as the last wait settles'({run,gate,cancel}) {
      const call = run('pause','last')
      await gate.entered('last')
      gate.release('last')
      cancel()
      assert.equal(await call,'CrkCancelled')
    },
    async 'after the call completes'({run,gate,cancel}) {
      gate.release('last')
      const call = run('pause','last')
      assert.deepEqual(await call,ok(null))
      cancel()
      assert.deepEqual(await call,ok(null))
    }
  }
  for (const [moment,script] of Object.entries(moments)) for (const way of ['stop','signal']) {
    await t.test(moment+' · '+way,async () => {
      const {app,gate,store} = await open()
      const controller = new AbortController()
      const view = way === 'stop' ? app : runtime.withSignal(app,controller.signal)
      let stopped
      await script({gate,store,run:(name,value) => outcome(view[name](value)),
        cancel() { if (way === 'stop') stopped = app.stop(); else controller.abort() }})
      await stopped
    })
  }
})

test('an aborted signal prevents the call from starting',async t => {
  const {runtime,open} = await setup(t)
  const {app,gate} = await open()
  const view = runtime.withSignal(app,AbortSignal.abort())
  await assert.rejects(view.pause('never'),runtime.CrkCancelled)
  await assert.rejects(view.next(),runtime.CrkCancelled)
  await assert.rejects(view.pause(1),TypeError)
  assert.deepEqual(gate.events,[])
  assert.deepEqual(await app.next(),ok(1n))
})

test('signal views keep host callbacks and combine their signals',async t => {
  const {runtime,open} = await setup(t)
  const {app,gate} = await open()
  const own = gates()
  t.after(own.open)
  for (const which of [0,1]) {
    const name = 'call '+which, signals = [new AbortController(),new AbortController()]
    const inner = runtime.withSignal(app.withHost(own.host),signals[0].signal)
    const call = outcome(runtime.withSignal(inner,signals[1].signal).pause(name))
    await own.entered(name)
    signals[which].abort()
    own.release(name)
    assert.equal(await call,'CrkCancelled')
  }
  assert.deepEqual(own.events,['call 0','call 1'])
  assert.deepEqual(gate.events,[])
})

// Anything else that holds the signal may stop its event from propagating.
test('an earlier listener cannot keep a call from being cancelled',async t => {
  const {runtime,open} = await setup(t)
  const {app,gate} = await open()
  const controller = new AbortController()
  controller.signal.addEventListener('abort',event => event.stopImmediatePropagation())
  const call = outcome(runtime.withSignal(app,controller.signal).pause('x'))
  await gate.entered('x')
  controller.abort()
  gate.release('x')
  assert.equal(await call,'CrkCancelled')
})

test('a long-lived signal collects no listeners',async t => {
  const {runtime,open} = await setup(t)
  const {app,gate} = await open()
  const warnings = []
  const warn = warning => warnings.push(warning)
  process.on('warning',warn)
  t.after(() => process.off('warning',warn))
  const {signal} = new AbortController()
  const any = AbortSignal.any.bind(AbortSignal), own = []
  t.mock.method(AbortSignal,'any',signals => own[own.push(any(signals))-1])
  const view = runtime.withSignal(app,signal)
  const held = Array.from({length:50},() => view.pause('held'))
  await gate.entered('held')
  // The listeners sit on a signal that only the view holds.
  assert.deepEqual([signal,own[0]].map(s => getEventListeners(s,'abort').length),[0,50])
  gate.release('held')
  await Promise.all(held)
  for (let i=0;i<500;i++) {
    await view.next()
    await view.missing(i)
    await assert.rejects(view.missing('text'),TypeError)
  }
  // A synchronous throw in the host is a typed failure of pause.
  const broken = runtime.withSignal(app.withHost({gate:{enter() { throw new Error('broken') }}}),signal)
  assert.equal((await broken.pause('x')).tag,'Err')
  assert.deepEqual(own.map(s => getEventListeners(s,'abort').length),[0,0])
  await turn()
  assert.deepEqual(warnings,[])
})

test('the signal view keeps the typed methods of the application',{skip:!process.env.CRK_TSC},async t => {
  const {root} = await setup(t)
  writeFileSync(join(root,'types.mts'),`import { start, memory } from './out/Work.js'
import { database, real_js, withSignal } from './out/crk_runtime.js'
const app = await start({ Js: real_js, Counter: memory, Database: database() })
const view = withSignal(app, new AbortController().signal)
const next = await view.next()
export const value: bigint = next.args[0]
withSignal(app.withHost({ gate: { enter: () => null } }), AbortSignal.timeout(5)).pause('x')
// @ts-expect-error A view cannot stop the application.
view.stop()
// @ts-expect-error A signal is required.
withSignal(app)
// @ts-expect-error The application must have started.
withSignal(start({ Js: real_js, Counter: memory, Database: database() }), AbortSignal.timeout(5))
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext','types.mts'],{cwd:root,stdio:'inherit'})
})

test('the declarations compile without DOM or Node types',t => {
  if (!process.env.CRK_TSC) return t.skip('set CRK_TSC to check the declarations')
  const root = mkdtempSync(join(tmpdir(),'cork-signal-types-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'Plain.crk'),`module Plain export (one)
one : () -> Int
one() = 1
end
`)
  build(join(root,'Plain.crk'))
  writeFileSync(join(root,'client.mts'),`import { withSignal } from './out/crk_runtime.js'
const app = { one: async () => 1n }
declare const signal: { aborted: boolean; addEventListener(): void; removeEventListener(): void }
export const view = withSignal(app,signal)
// @ts-expect-error The runtime listens to the signal.
withSignal(app,{ aborted: false })
`)
  const options = ['--strict','--noEmit','--target','ES2022','--module','NodeNext','--lib','ES2022']
  execFileSync(process.env.CRK_TSC,[...options,join(root,'client.mts')],{cwd:root,encoding:'utf8'})
})
