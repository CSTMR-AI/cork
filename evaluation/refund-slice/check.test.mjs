// Checks that the expectations are complete and agree with themselves. It does
// not run an implementation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const expectations = JSON.parse(readFileSync(new URL('expectations.json',import.meta.url),'utf8'))
const checks = []
const total = rows => Object.values(rows).reduce((sum,amount) => sum+amount,0)

function consistent(state,captured,where) {
  assert.ok(total(state.moved) <= captured,where+': more money moved than was captured')
  assert.deepEqual(state.refunds,state.moved,where+': every movement has one refund row')
  for (const [key,amount] of Object.entries(state.transactions))
    assert.equal(-amount,state.moved[key],where+': an order row has its own refund amount')
}

checks.push(({scenarios}) => {
  assert.deepEqual([...new Set(scenarios.map(s => s.covers))].sort(),
    ['concurrent','interrupted','over_captured','recovery','repeated','success'])
  assert.equal(new Set(scenarios.map(s => s.name)).size,scenarios.length)
})

checks.push(({captured,scenarios}) => {
  for (const {name,steps} of scenarios.filter(s => s.steps)) {
    let moved = {}
    for (const {refund,outcome,call,after} of steps) {
      consistent(after,captured,name)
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

checks.push(({captured,scenarios}) => {
  for (const {name,together,either} of scenarios.filter(s => s.together))
    for (const {outcomes,after} of either) {
      consistent(after,captured,name)
      assert.equal(outcomes.length,together.length,name)
      for (const [i,{key,amount}] of together.entries())
        if (outcomes[i] === 'ok') assert.equal(after.transactions[key],-amount,name)
    }
})

// Each of these breaks the file. The check must refuse every one.
const named = (doc,name) => doc.scenarios.find(s => s.name === name)
const broken = {
  'no accepted concurrent result': doc => {
    for (const s of doc.scenarios) if (s.either) s.either = []
  },
  'no stop after the provider': doc => {
    doc.scenarios = doc.scenarios.filter(s => !s.steps?.some(step => step.fault === 'stop_after_provider'))
  },
  'a scenario without steps': doc => { named(doc,'a refund within the captured amount').steps = [] },
  'concurrent results without provider calls': doc => {
    for (const s of doc.scenarios) for (const result of s.either ?? []) delete result.calls
  },
  'a later refund that does not record the unfinished one': doc => {
    delete named(doc,'a later refund records the unfinished one with its own amount')
      .steps[1].after.transactions.a
  },
  'a later refund that records a stopped one': doc => {
    named(doc,'a later refund that fits leaves the stopped one open').steps[1].after.transactions.a = -25
  },
  'a retry that does not ask the provider': doc => {
    named(doc,'retrying a stopped request finishes it without moving money twice').steps[1].call = 'none'
  },
  'a finished refund that changes': doc => {
    const {after} = named(doc,'refunds up to exactly the captured amount').steps[1]
    after.moved.a = after.refunds.a = 59
    after.transactions.a = -59
  },
  'a refusal without outcome and call': doc => {
    const [step] = named(doc,'one refund above the captured amount').steps
    delete step.outcome
    delete step.call
  },
  'money moved with both requests refused': doc => {
    named(doc,'two refunds that cannot both fit').either[0].outcomes = ['over_captured','over_captured']
  }
}

const check = doc => { for (const one of checks) one(doc) }

test('the expectations are complete and follow the rules',() => check(expectations))

for (const [what,breaks] of Object.entries(broken)) test('the check refuses '+what,() => {
  const copy = structuredClone(expectations)
  breaks(copy)
  assert.throws(() => check(copy),assert.AssertionError)
})
