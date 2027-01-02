import test from 'node:test'
import assert from 'node:assert/strict'
import { databaseConformance } from './conformance.mjs'
import { asyncStore } from './fake.mjs'

databaseConformance(test,'synchronous store',R => ({adapter:R.simulatedStore(),close() {}}),{async:false})

databaseConformance(test,'asynchronous fake',() => {
  const store = asyncStore({size:3})
  return {
    adapter:store, close() {},
    async idle() { assert.deepEqual(store.stats(),{size:3,active:0,waiting:0}) }
  }
},{async:true})
