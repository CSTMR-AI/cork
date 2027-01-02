import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from '../compiler/build.mjs'

test('the network provider maps every host outcome to a declared result',{timeout:20000},async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-http-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Client.crk'),`module Client export (call, limited)
import HttpFetch
import HttpClient (Http, Request(..), Response(..), NetworkFailure, BadResponse, RequestRefused)
call : Request -> Response needs Http fails NetworkFailure, BadResponse, RequestRefused
call(outgoing) = Http.send(outgoing)
limited : Request -> Response needs Http, Clock fails NetworkFailure, BadResponse, RequestRefused, Timeout
limited(outgoing) = Clock.timeout(milliseconds(50)) do
  call(outgoing)
end
`)
  build(join(dir,'Client.crk'))
  const load = name => import(pathToFileURL(join(dir,'out',name)))
  const [{start},{network},{real_clock,real_js}] = await Promise.all(['Client.js','HttpFetch.js','crk_runtime.js'].map(load))
  let answer
  const requests = []
  const exchange = (value,signal) => { requests.push(value); assert.ok(signal instanceof AbortSignal); return answer(signal) }
  const app = await start({Http:network,Clock:real_clock,Js:real_js},{host:{http_client:{exchange}}})
  t.after(() => app.stop())
  const sent = {method:{tag:'Post',args:[]},url:'https://a.test/',headers:[['x','1'],['x','2']],body:{tag:'Some',args:['雪']}}
  const failed = (tag,reason) => ({tag:'Err',args:[{tag,args:[reason]}]})
  for (const [host,expected] of [
    [() => ({tag:'Received',args:[{status:404,body:'none'}]}),{tag:'Ok',args:[{status:404n,body:'none'}]}],
    [() => ({tag:'Unreachable',args:['ENOTFOUND']}),failed('NetworkFailure','ENOTFOUND')],
    [() => ({tag:'Malformed',args:['too large']}),failed('BadResponse','too large')],
    [() => ({tag:'Refused',args:['not allowed']}),failed('RequestRefused','not allowed')],
    // A broken adapter stays within the declared failures and its message is not repeated.
    [() => { throw new Error('secret') },failed('NetworkFailure','HTTP adapter failed')],
    [async () => { throw new Error('secret') },failed('NetworkFailure','HTTP adapter failed')],
    [() => ({status:200}),failed('BadResponse','HTTP adapter returned invalid data')]
  ]) {
    answer = host
    assert.deepEqual(await app.call(sent),expected)
    // One call is one request. A repeated request could repeat its effect.
    assert.deepEqual(requests.splice(0),[sent])
  }
  // Cancellation aborts the callback's signal. Its late rejection is not a network failure.
  let entered, signal
  answer = given => new Promise((_,reject) => {
    signal = given
    signal.addEventListener('abort',() => reject(new Error('secret')))
    entered.resolve()
  })
  entered = Promise.withResolvers()
  assert.deepEqual(await app.limited(sent),{tag:'Err',args:[{tag:'Timeout',args:[]}]})
  assert.ok(signal.aborted)
  assert.deepEqual(requests.splice(0),[sent])
  entered = Promise.withResolvers()
  const cancelled = assert.rejects(app.call(sent),{name:'CrkCancelled'})
  await entered.promise
  assert.equal(signal.aborted,false)
  await app.stop()
  await cancelled
  assert.ok(signal.aborted)
  assert.deepEqual(requests,[sent])
})
