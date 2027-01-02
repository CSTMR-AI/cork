import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { inspect } from 'node:util'
import { databaseConformance } from './conformance.mjs'
import { asyncStore } from './fake.mjs'
import { postgresStore } from './postgres.mjs'

databaseConformance(test,'synchronous store',R => ({adapter:R.simulatedStore(),close() {}}),{async:false})

databaseConformance(test,'asynchronous fake',() => {
  const store = asyncStore({size:3}), offline = asyncStore({size:3,offline:true})
  return {
    adapter:store, close() {},
    async idle() {
      for (const used of [store,offline]) assert.deepEqual(used.stats(),{size:3,active:0,waiting:0})
    },
    async occupy() {
      const signal = new AbortController().signal
      const held = await Promise.all([1,2,3].map(() => store.begin([],{migration:false},signal)))
      return () => Promise.all(held.map(transaction => transaction.rollback()))
    },
    async block() { return store.block() },
    blocked:() => store.blocked(),
    async unique(table,name) { store.unique(table,name) },
    async unreachable() { return offline },
    async losing(applied) { store.loseCommit({applied}); return store }
  }
},{async:true})

test('the database tests fail without a database',() => {
  const file = fileURLToPath(new URL('./postgres.integration.mjs',import.meta.url))
  for (const [url,reason] of [[undefined,/set CORK_POSTGRES_URL/],
    ['postgres://nobody:hidden-password@127.0.0.1:1/none',/cannot reach PostgreSQL/]]) {
    const env = {...process.env,CORK_POSTGRES_URL:url}
    if (!url) delete env.CORK_POSTGRES_URL
    delete env.NODE_TEST_CONTEXT
    const result = spawnSync(process.execPath,['--test','--test-isolation=none',file],{env,encoding:'utf8',timeout:60000})
    assert.equal(result.status,1)
    assert.match(result.stdout+result.stderr,reason)
    assert.doesNotMatch(result.stdout+result.stderr,/hidden-password/)
  }
})

test('postgresStore reports only known connection codes as unavailable',async () => {
  // A client whose statements all succeed until one matches fails.
  function client(fails,error) {
    const lazy = run => {
      const query = {then:(...args) => run().then(...args)}
      for (const name of ['values','transform','parsers','signal']) query[name] = () => query
      return query
    }
    const reserved = {release() {},unsafe:text => lazy(async () => {
      if (text.startsWith(fails)) throw error
      return Object.assign([],{command:text})
    })}
    return Object.assign(() => {},{options:{cancel_timeout:5},reserve:() => lazy(async () => {
      if (fails === 'reserve') throw error
      return reserved
    })})
  }
  const signal = new AbortController().signal
  const driverError = (code,fields) => Object.assign(new Error('hidden'),{code,query:'hidden',parameters:['hidden']},fields)
  for (const [at,lost] of [['reserve','unavailable'],['SELECT','unavailable'],['COMMIT','unknown']])
    for (const [error,failure] of [
      [driverError('CONNECTION_CLOSED'),lost],[driverError('QUERY_TIMEOUT'),lost],[driverError('QUEUE_TIMEOUT'),lost],
      [driverError('ECONNRESET'),lost],[driverError('57P01',{severity:'FATAL'}),lost],
      [driverError('UNDEFINED_VALUE')],[driverError('MAX_PARAMETERS_EXCEEDED')],[driverError('AUTH_TYPE_NOT_IMPLEMENTED')],
      [driverError('EPERM')],[new Error('hidden')],[driverError('23514',{severity:'ERROR',detail:'hidden'})]
    ]) {
      const store = postgresStore(client(at,error))
      const run = at === 'COMMIT' ? store.write('T',1n,1n,signal) : store.read('T',1n,signal)
      await assert.rejects(run,caught => {
        assert.equal(caught.databaseFailure,failure,at+' '+error.code)
        assert.equal(caught.code,error.code)
        assert.doesNotMatch(inspect(caught,{depth:null,showHidden:true}),/hidden/)
        return true
      })
    }
  assert.throws(() => postgresStore({}),/expects the client/)
  assert.throws(() => postgresStore(Object.assign(() => {},{options:{cancel_timeout:0},reserve() {}})),/cancel_timeout/)
})

test('the asynchronous fake takes only a positive safe integer pool size',() => {
  for (const size of [0,-1,1.5,NaN,Infinity,2**53,'3',null])
    assert.throws(() => asyncStore({size}),{name:'RangeError',message:/positive safe integer/},String(size))
})

test('a transaction that cannot start gives its connection and turn back',{timeout:60000},async () => {
  const store = asyncStore({size:1}), signal = new AbortController().signal
  await assert.rejects(store.begin(undefined,{migration:true},signal),TypeError)
  assert.deepEqual(store.stats(),{size:1,active:0,waiting:0})
  await (await store.begin(['t'],{migration:true},signal)).rollback()
})

test('callers beyond the pool wait in turn and can be cancelled',async () => {
  const store = asyncStore({size:1}), signal = new AbortController().signal, cancel = new AbortController()
  const held = await store.begin(['t'],{},signal)
  const cancelled = store.read('t',1n,cancel.signal), queued = store.read('t',1n,signal)
  await new Promise(setImmediate)
  assert.deepEqual(store.stats(),{size:1,active:1,waiting:2})
  cancel.abort(new Error('gone'))
  await assert.rejects(cancelled,/gone/)
  assert.deepEqual(store.stats(),{size:1,active:1,waiting:1})
  await held.commit()
  await queued
  assert.deepEqual(store.stats(),{size:1,active:0,waiting:0})
})
