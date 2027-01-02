import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from './build.mjs'

const source = `module App export (one, two, tidy, say, save, sized, shout, held)
foreign "host:api" do
  first : Int -> Int needs Js fails JsError, BadData
  second : Int -> Int needs Js fails JsError, BadData
  clean : Int -> Int needs Js fails JsError, BadData
end
owns table rows
one : Int -> Int needs Js fails JsError, BadData
one(n) = first(n)
two : Int -> Int needs Js fails JsError, BadData
two(n) = second(first(n))
tidy : (Int, Bool) -> Int needs Js fails JsError, BadData
tidy(n, more) = do
  a = ensure do
    first(n)
  cleanup status do
    result = attempt do clean(n) end
    match result do
      Ok(_) -> ()
      Err(_) -> ()
    end
  end
  if more then second(a) else a
end
say : Int -> Int needs Js, Console fails JsError, BadData
say(n) = do
  Console.print(show(n))
  first(n)
end
save : Int -> Int needs Js, Database fails JsError, BadData
save(n) = do
  rows.write(1, n)
  first(n)
end
sized : List(Int) -> Int needs Js fails JsError, BadData
sized(xs) = first(length(xs))
shout : List(Int) -> Unit needs Console
shout(xs) = Console.print(show(length(xs)))
held : Int -> Int needs Js fails JsError, BadData
held(n) = ensure x = first(n) do
  x
cleanup status do
  result = attempt do clean(x) end
  match result do
    Ok(_) -> ()
    Err(_) -> ()
  end
end
end
`

async function open(t,callbacks = {},options = {}) {
  const root = mkdtempSync(join(tmpdir(),'cork-stop-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'App.crk'),source)
  build(join(root,'App.crk'))
  const load = name => import(pathToFileURL(join(root,'out',name+'.js')))
  const R = await load('crk_runtime'), log = [], store = R.simulatedStore()
  const callback = name => (n,signal) => {
    log.push(name)
    return callbacks[name] ? callbacks[name](n,signal) : n
  }
  const api = Object.fromEntries(['first','second','clean'].map(name => [name,callback(name)]))
  const Database = R.database({...store,write(...args) { options.write?.(); return store.write(...args) }})
  const app = await (await load('App')).start({Js:R.real_js,Console:R.real_console,Database},{host:{api},print:options.print})
  t.after(() => app.stop())
  return {R,app,log,
    stop() { return app.stop().then(() => log.push('stopped')) },
    // Record when the caller sees the result, to compare it with stop().
    call:(name,...args) => app[name](...args).then(
      result => { log.push(result.tag); return result.args[0] },
      error => { log.push(error.name) })}
}
// Stop from the callback, which then returns at once or after more work.
const stopping = (context,late) => (n,signal) => {
  context.stopped = context.stop()
  context.aborted = signal.aborted
  return late ? wait(10,n) : n
}

test('stop from any callback cancels the call, then resolves after it settles',async t => {
  for (const late of [false,true]) for (const [name,at,log,aborted] of [
    ['two','first',['first','CrkCancelled','stopped'],true],
    ['one','first',['first',late ? 'CrkCancelled' : 'Ok','stopped'],true],
    ['two','second',['first','second',late ? 'CrkCancelled' : 'Ok','stopped'],true]
  ]) {
    const callbacks = {}, context = await open(t,callbacks)
    callbacks[at] = stopping(context,late)
    await context.call(name,1)
    await context.stopped
    assert.deepEqual(context.log,log,name+' '+at+' '+late)
    assert.equal(context.aborted,aborted)
    await assert.rejects(context.app.one(1),{name:'CrkStopped'})
  }
})

test('stop during cleanup waits for the cleanup',async t => {
  for (const late of [false,true]) for (const more of [false,true]) {
    const callbacks = {}, context = await open(t,callbacks)
    callbacks.clean = stopping(context,late)
    await context.call('tidy',1,more)
    await context.stopped
    // Cleanup holds the request until the next wait, which only more reaches.
    assert.deepEqual(context.log,['first','clean',more ? 'CrkCancelled' : 'Ok','stopped'])
    assert.equal(context.aborted,false)
  }
  const callbacks = {}, context = await open(t,callbacks)
  callbacks.first = stopping(context,true)
  callbacks.clean = n => wait(10,n)
  await context.call('tidy',1,true)
  await context.stopped
  assert.deepEqual(context.log,['first','clean','CrkCancelled','stopped'])
})

test('stop covers every host entry point and a call still reading its arguments',async t => {
  for (const [name,option] of [['say','print'],['save','write']]) {
    const options = {[option]() { context.stopped = context.stop() }}
    const context = await open(t,{},{print() {},...options})
    await context.call(name,1)
    await context.stopped
    assert.deepEqual(context.log,['CrkCancelled','stopped'],name)
  }
  const context = await open(t)
  await context.call('sized',proxy(context))
  await context.stopped
  assert.deepEqual([...context.log].sort(),['CrkCancelled','stopped'])
})

// A stopping argument proxy, as a host that shuts down while it hands over data.
const proxy = context => new Proxy([],{ownKeys(xs) { context.stopped ??= context.stop(); return Reflect.ownKeys(xs) }})

test('stop while reading arguments drops a body that has not started',async t => {
  const printed = [], context = await open(t,{},{print:line => printed.push(line)})
  await context.call('shout',proxy(context))
  await context.stopped
  assert.deepEqual([...context.log].sort(),['CrkCancelled','stopped'])
  assert.deepEqual(printed,[])
})

test('stop during a synchronous acquisition cancels once the resource is held',async t => {
  const callbacks = {}, context = await open(t,callbacks)
  callbacks.first = stopping(context,false)
  await context.call('held',1)
  await context.stopped
  // No wait follows, yet the body is skipped, cleanup runs and the call is cancelled.
  assert.deepEqual(context.log,['first','clean','CrkCancelled','stopped'])
})

test('stop joins every call, including nested and simultaneous ones',async t => {
  let nested
  const callbacks = {}, context = await open(t,callbacks)
  callbacks.first = (n,signal) => {
    if (n === 1n) nested = context.call('one',2)
    else if (n === 2n) return stopping(context,true)(n,signal)
    return wait(30,n)
  }
  const calls = [context.call('one',3),context.call('one',1),nested]
  await Promise.all(calls)
  await nested
  await context.stopped
  assert.deepEqual(context.log,['first','first','first','CrkCancelled','CrkCancelled','CrkCancelled','stopped'])
})

test('repeated stops share one result and an application can stop before its first call',async t => {
  const callbacks = {}, context = await open(t,callbacks), stops = []
  callbacks.first = (n,signal) => {
    signal.addEventListener('abort',() => stops.push(context.app.stop()))
    stops.push(context.app.stop(),context.app.stop())
    return wait(10,n)
  }
  await context.call('one',1)
  await Promise.all(stops)
  assert.equal(stops.length,3)
  assert.equal(new Set(stops).size,1)
  const idle = await open(t)
  await idle.stop()
  await assert.rejects(idle.app.one(1),{name:'CrkStopped'})
  assert.deepEqual(idle.log,['stopped'])
})
