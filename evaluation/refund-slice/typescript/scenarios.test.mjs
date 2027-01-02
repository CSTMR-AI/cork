// Runs the shared expectations against the TypeScript refund slice.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { memoryOrders } from './src/memory/orders.ts'
import { memoryProvider } from './src/memory/provider.ts'
import { memoryRefunds } from './src/memory/refunds.ts'
import { refundOperation } from './src/refund.ts'
import { InvalidRequest, parseAmount } from './src/values.ts'

const { captured, scenarios } = JSON.parse(
  readFileSync(new URL('../expectations.json',import.meta.url),'utf8'))

function open() {
  const provider = memoryProvider(() => new Promise(done => setImmediate(done)))
  const refunds = memoryRefunds(), orders = memoryOrders()
  const refund = refundOperation({captured:parseAmount(captured),provider,refunds,orders})
  const state = () => ({moved:provider.snapshot(),refunds:refunds.snapshot(),
    transactions:orders.snapshot()})
  return {provider,orders,refund,state}
}

for (const {name,steps} of scenarios.filter(s => s.steps)) test(name,async () => {
  const {provider,orders,refund,state} = open()
  for (const [index,step] of steps.entries()) {
    const where = 'step '+(index+1)
    if (step.fault === 'order_write') orders.failNextWrite()
    else if (step.fault === 'stop_after_provider') provider.stopAfterNextMove()
    else assert.equal(step.fault,undefined,where+': unknown fault')
    const before = provider.calls.length
    assert.equal(await refund(step.refund),step.outcome,where)
    const calls = provider.calls.slice(before)
    const allowed = {one:[1],none:[0],optional:[0,1]}[step.call]
    assert.ok(allowed.includes(calls.length),where+': '+calls.length+' provider calls')
    for (const call of calls) assert.deepEqual(call,step.refund,where)
    assert.deepEqual(state(),step.after,where)
  }
})

for (const {name,together,either} of scenarios.filter(s => s.together)) test(name,async () => {
  const {provider,refund,state} = open()
  const outcomes = await Promise.all(together.map(refund))
  const result = {outcomes,after:state()}
  const accepted = either.find(({calls,...one}) => isDeepStrictEqual(result,one))
  assert.ok(accepted,JSON.stringify(result))
  for (const call of provider.calls)
    assert.ok(together.some(r => r.key === call.key && r.amount === call.amount))
  for (const [key,[least,most]] of Object.entries(accepted.calls)) {
    const count = provider.calls.filter(call => call.key === key).length
    assert.ok(count >= least && count <= most,key+': '+count+' provider calls')
  }
})

test('input that is not a request is refused before anything happens',async () => {
  const {provider,refund,state} = open()
  for (const input of [null,{},{key:'a'},{key:'',amount:1},{key:'a',amount:0},
    {key:'a',amount:1.5},{key:'a',amount:-1},{key:'a',amount:'25'},{key:1,amount:25}])
    await assert.rejects(refund(input),InvalidRequest,JSON.stringify(input))
  assert.deepEqual(provider.calls,[])
  assert.deepEqual(state(),{moved:{},refunds:{},transactions:{}})
})
