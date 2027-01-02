import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseConformance } from './conformance.mjs'
import { asyncStore } from './fake.mjs'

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
