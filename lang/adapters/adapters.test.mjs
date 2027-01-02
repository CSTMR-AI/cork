import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseConformance } from './conformance.mjs'
import { asyncStore } from './fake.mjs'

databaseConformance(test,'synchronous store',R => ({adapter:R.simulatedStore(),close() {}}),{async:false})

databaseConformance(test,'asynchronous fake',() => {
  const store = asyncStore({size:3})
  return {
    adapter:store, close() {},
    async idle() { assert.deepEqual(store.stats(),{size:3,active:0,waiting:0}) },
    async occupy() {
      const signal = new AbortController().signal
      const held = await Promise.all([1,2,3].map(() => store.begin([],{migration:false},signal)))
      return () => Promise.all(held.map(transaction => transaction.rollback()))
    },
    async block() { return store.block() },
    blocked:() => store.blocked(),
    async unique(table,name) { store.unique(table,name) },
    async unreachable() { return asyncStore({offline:true}) },
    async losing(applied) { store.loseCommit({applied}); return store }
  }
},{async:true})
