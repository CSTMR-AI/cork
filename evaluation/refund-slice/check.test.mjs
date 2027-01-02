// Checks that the expectations are complete and agree with themselves. It does
// not run an implementation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { captured, scenarios } = JSON.parse(readFileSync(new URL('expectations.json',import.meta.url),'utf8'))
const total = rows => Object.values(rows).reduce((sum,amount) => sum+amount,0)

function consistent(state,where) {
  assert.ok(total(state.moved) <= captured,where+': more money moved than was captured')
  assert.deepEqual(state.refunds,state.moved,where+': every movement has one refund row')
  for (const [key,amount] of Object.entries(state.transactions))
    assert.equal(-amount,state.moved[key],where+': an order row has its own refund amount')
}

test('every required case has a scenario',() => {
  assert.deepEqual([...new Set(scenarios.map(s => s.covers))].sort(),
    ['concurrent','interrupted','over_captured','recovery','repeated','success'])
  assert.equal(new Set(scenarios.map(s => s.name)).size,scenarios.length)
})

test('steps move money only when they say they call the provider',() => {
  for (const {name,steps} of scenarios.filter(s => s.steps)) {
    let moved = {}
    for (const {refund,outcome,call,after} of steps) {
      consistent(after,name)
      const added = Object.keys(after.moved).filter(key => !(key in moved))
      // A retry can call again for money that has already moved.
      if (call === 'one' && !(refund.key in moved)) {
        assert.deepEqual(added,[refund.key],name)
        assert.equal(after.moved[refund.key],refund.amount,name)
      } else assert.deepEqual(after.moved,moved,name)
      if (outcome === 'ok') assert.equal(after.transactions[refund.key],-refund.amount,name)
      moved = after.moved
    }
  }
})

test('each order of concurrent refunds is consistent',() => {
  for (const {name,together,either} of scenarios.filter(s => s.together))
    for (const {outcomes,after} of either) {
      consistent(after,name)
      assert.equal(outcomes.length,together.length,name)
      for (const [i,{key,amount}] of together.entries())
        if (outcomes[i] === 'ok') assert.equal(after.transactions[key],-amount,name)
    }
})
