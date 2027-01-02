// Checks the expectations against the rules in the README, written out here a
// second time as a small model. It does not run an implementation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const expectations = JSON.parse(readFileSync(new URL('expectations.json',import.meta.url),'utf8'))
const total = rows => Object.values(rows).reduce((sum,amount) => sum+amount,0)
const CAPTURED = 100
const fields = (object,names,where) =>
  assert.deepEqual(Object.keys(object ?? {}).sort(),names.split(' ').sort(),where+': fields')
const start = () => ({moved:{},refunds:{},transactions:{},unknown:new Set()})
const rows = ({moved,refunds,transactions}) => structuredClone({moved,refunds,transactions})

// Changes the world as the rules say, and says what the caller and provider see.
function apply(world,captured,{key,amount},fault) {
  const {moved,refunds,transactions,unknown} = world
  const stored = Object.hasOwn(refunds,key)
  if (stored && refunds[key] !== amount) return {outcome:'key_reused',call:'none'}
  if (!stored && total(refunds)+amount > captured)
    return {outcome:'over_captured',call:'none'}
  if (Object.hasOwn(transactions,key)) return {outcome:'ok',call:'optional'}
  const call = stored && !unknown.has(key) ? 'optional' : 'one'
  refunds[key] = moved[key] = amount
  unknown.delete(key)
  if (fault === 'stop_after_provider') unknown.add(key)
  if (fault) return {outcome:'interrupted',call}
  for (const [other,value] of Object.entries(refunds))
    if (!unknown.has(other)) transactions[other] = -value
  return {outcome:'ok',call}
}

// Every expected result is worked out from a scenario's inputs alone.
function follow(steps) {
  const world = start()
  return steps.map(({refund,fault}) => {
    const seen = apply(world,CAPTURED,refund,fault)
    return {refund,...(fault && {fault}),...seen,after:rows(world)}
  })
}
// The results the rules allow for two requests in flight at once.
function race(together) {
  const allowed = []
  for (const order of [[0,1],[1,0]]) {
    const world = start(), outcomes = [], calls = {}
    for (const index of order) {
      const {key,amount} = together[index]
      const {outcome,call} = apply(world,CAPTURED,{key,amount})
      outcomes[index] = outcome
      const [least,most] = Object.hasOwn(calls,key) ? calls[key] : [0,0]
      calls[key] = [least+(call === 'one'),most+(call !== 'none')]
    }
    const result = {outcomes,calls,after:rows(world)}
    if (!allowed.some(one => isDeepStrictEqual(one,result))) allowed.push(result)
  }
  return allowed
}
// Each required scenario with its exact inputs. A step is a key, an amount and
// any fault, in order. Requests under `together` are in flight at once.
const pinned = [
  ['success','a refund within the captured amount',[['a',25]]],
  ['success','refunds up to exactly the captured amount',[['a',60],['b',40]]],
  ['over_captured','one refund above the captured amount',[['a',101]]],
  ['over_captured','refunds that together exceed the captured amount',[['a',60],['b',41]]],
  ['repeated','the same request again moves nothing more',[['a',25],['a',25]]],
  ['repeated','the same request after the full amount is refunded',[['a',100],['a',100]]],
  ['repeated','a key used again with another amount is refused',[['a',25],['a',10]]],
  ['interrupted','the order write fails after the provider succeeds',[['a',25,'order_write']]],
  ['interrupted','money moved by an unfinished refund counts against the captured amount',
    [['a',25,'order_write'],['b',80]]],
  ['recovery','retrying the unfinished request finishes it',[['a',25,'order_write'],['a',25]]],
  ['recovery','a later refund records the unfinished one with its own amount',
    [['a',25,'order_write'],['b',10],['a',25]]],
  ['interrupted','an amount stays reserved after a stop that follows the provider',
    [['a',25,'stop_after_provider'],['b',80]]],
  ['interrupted','a later refund that fits leaves the stopped one open',
    [['a',25,'stop_after_provider'],['b',10]]],
  ['recovery','retrying a stopped request finishes it without moving money twice',
    [['a',25,'stop_after_provider'],['a',25]]],
  ['recovery','a stopped request can still be finished after a later refund',
    [['a',25,'stop_after_provider'],['b',10],['a',25]]],
  ['concurrent','two refunds that cannot both fit',{together:[['a',60],['b',60]]}],
  ['concurrent','two refunds that both fit keep their own amounts',{together:[['a',30],['b',40]]}],
  ['concurrent','one request submitted twice at once',{together:[['a',25],['a',25]]}]
]

const input = ({key,amount},fault) => fault === undefined ? [key,amount] : [key,amount,fault]
const inputs = ({covers,name,steps,together}) => [covers,name,together ?
  {together:together.map(refund => input(refund))} : steps.map(step => input(step.refund,step.fault))]

function check(doc) {
  fields(doc,'captured scenarios','file')
  assert.equal(doc.captured,CAPTURED)
  assert.deepStrictEqual(doc.scenarios.map(inputs),pinned)
  for (const scenario of doc.scenarios) {
    const {name,together,either,steps} = scenario
    fields(scenario,'covers name '+(together ? 'together either' : 'steps'),name)
    for (const refund of together ?? steps.map(step => step.refund)) fields(refund,'key amount',name)
    if (!together) assert.deepStrictEqual(steps,follow(steps),name)
    else {
      const allowed = race(together)
      assert.equal(either.length,allowed.length,name+': accepted results')
      for (const result of allowed)
        assert.ok(either.some(one => isDeepStrictEqual(one,result)),
          name+': the rules also allow '+JSON.stringify(result))
    }
  }
}

test('the expectations have every required scenario and follow the rules',() => check(expectations))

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

for (const [what,breaks] of Object.entries(broken)) test('the check refuses '+what,() => {
  const copy = structuredClone(expectations)
  breaks(copy)
  assert.throws(() => check(copy),assert.AssertionError)
})

// Rewrites every expected result, so that a changed input stays consistent with
// the rules and only its pin can refuse it.
function derive(doc) {
  for (const scenario of doc.scenarios)
    if (scenario.together) scenario.either = race(scenario.together)
    else scenario.steps = follow(scenario.steps)
  return doc
}
function refuses(breaks) {
  const copy = structuredClone(expectations)
  breaks(copy)
  assert.throws(() => check(derive(copy)),assert.AssertionError)
}

const reported = {
  'a later refund of the same amount as the unfinished one': doc => {
    named(doc,'a later refund records the unfinished one with its own amount').steps[1].refund.amount = 25
  },
  'no replay of a finished refund': doc => {
    doc.scenarios = doc.scenarios.filter(s => !s.name.startsWith('the same request'))
    named(doc,'a later refund records the unfinished one with its own amount').steps.pop()
  },
  'cumulative refusals that are too large alone': doc => {
    for (const name of ['refunds that together exceed the captured amount',
      'money moved by an unfinished refund counts against the captured amount',
      'an amount stays reserved after a stop that follows the provider'])
      named(doc,name).steps[1].refund.amount = 101
  },
  'a refused refund between a stop and its retry': doc => {
    named(doc,'a stopped request can still be finished after a later refund').steps[1].refund.amount = 80
  },
  'one request submitted twice with two amounts': doc => {
    named(doc,'one request submitted twice at once').together[1].amount = 10
  },
  'contention with a refund that never fits': doc => {
    named(doc,'two refunds that cannot both fit').together[1].amount = 101
  },
  'a key that every object has': doc => {
    named(doc,'a refund within the captured amount').steps[0].refund.key = 'constructor'
  }
}
for (const [what,breaks] of Object.entries(reported))
  test('the check refuses '+what,() => refuses(breaks))

// Every input of every scenario, changed one at a time.
const faults = [undefined,'order_write','stop_after_provider']
const requests = scenario => scenario.together ?? scenario.steps.map(step => step.refund)
function* changes() {
  yield ['captured',doc => { doc.captured++ }]
  for (const [i,scenario] of expectations.scenarios.entries()) {
    const at = doc => doc.scenarios[i], where = scenario.name
    yield [where+': removed',doc => { doc.scenarios.splice(i,1) }]
    yield [where+': renamed',doc => { at(doc).name += '.' }]
    yield [where+': relabelled',doc => {
      at(doc).covers = at(doc).covers === 'success' ? 'recovery' : 'success'
    }]
    for (const [j,{key,amount}] of requests(scenario).entries()) {
      const one = doc => requests(at(doc))[j], here = where+', request '+(j+1)
      for (const other of ['a','b','z'].filter(other => other !== key))
        yield [here+': key '+other,doc => { one(doc).key = other }]
      for (const other of new Set([1,amount-1,amount+1,10,25,60,100,101]))
        if (other !== amount && other > 0) yield [here+': amount '+other,doc => { one(doc).amount = other }]
    }
    if (scenario.together) {
      if (!isDeepStrictEqual(...scenario.together))
        yield [where+': swapped',doc => { at(doc).together.reverse() }]
      yield [where+': one after the other',doc => {
        const {covers,name,together} = at(doc)
        doc.scenarios[i] = {covers,name,steps:together.map(refund => ({refund}))}
      }]
      continue
    }
    for (const [j,step] of scenario.steps.entries()) {
      const here = where+', step '+(j+1)
      for (const fault of faults.filter(fault => fault !== step.fault))
        yield [here+': fault '+fault,doc => {
          if (fault) at(doc).steps[j].fault = fault
          else delete at(doc).steps[j].fault
        }]
      yield [here+': removed',doc => { at(doc).steps.splice(j,1) }]
      yield [here+': repeated',doc => { at(doc).steps.splice(j,0,structuredClone(at(doc).steps[j])) }]
      const next = scenario.steps[j+1]
      if (next && !isDeepStrictEqual([step.refund,step.fault],[next.refund,next.fault]))
        yield [here+': swapped with the next',doc => {
          const {steps} = at(doc)
          ;[steps[j],steps[j+1]] = [steps[j+1],steps[j]]
        }]
    }
  }
}

test('the check refuses every single change to an input',() => {
  const accepted = []
  let tried = 0
  for (const [what,breaks] of changes()) {
    tried++
    try { refuses(breaks) } catch { accepted.push(what) }
  }
  assert.ok(tried > 300,'only '+tried+' changes tried')
  assert.deepEqual(accepted,[])
})
