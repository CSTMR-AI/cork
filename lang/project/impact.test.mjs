import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cork = fileURLToPath(new URL('../cork',import.meta.url))

// Direct calls, interface dispatch, a callback, a provider, an imported view
// and nested modules, all reachable from Refunds.Policy.limit.
const refunds = `module Refunds export (Policy, Ledger, Ticket(..), Gate, allowed, every, record, refunds_view, fixed)
  module Policy export (limit)
    limit : Int
    limit = 500
  end

  module Ledger export (entry)
    entry : Int -> Int
    entry(cents) = if cents > Policy.limit then Policy.limit else cents
  end

  owns table refunds
  publishes view refunds_view

  type Ticket = { cents: Int }

  service Gate do
    permit : Int -> Bool
    law "nothing is free" for cents: Int when cents == 0 do
      expect Gate.permit(cents)
    end
  end

  provider fixed : Gate do
    permit(cents) = allowed(cents)
  end

  contract Gate with Gate = fixed

  interface Priced(a) do
    price : a -> Int
  end

  implement Priced(Ticket) do
    price(ticket) = Ledger.entry(ticket.cents)
  end

  allowed : Int -> Bool
  allowed(cents) = cents <= Policy.limit

  every : List(Int) -> Bool
  every(amounts) = all(amounts, allowed)

  record : Int -> Unit needs Database, Gate
  record(cents) = if Gate.permit(cents) then refunds.write(0, price({ cents: cents })) else ()
end
`
const reports = `module Reports export (total, quote, untouched)
  uses Refunds

  total : () -> Maybe(Int) needs Database
  total() = Refunds.refunds_view.read(0)

  quote : Int -> Bool needs Refunds.Gate
  quote(cents) = Refunds.Gate.permit(cents)

  untouched : Int -> Int
  untouched(x) = x

  test "small refunds pass" do
    expect Refunds.allowed(1)
    expect Refunds.every([1, 2])
  end

  test "recorded refunds are reported" with Refunds.Gate = Refunds.fixed do
    Refunds.record(10)
    expect total() == Some(10)
  end

  test "unrelated" do
    expect untouched(1) == 1
  end
end
`

function fixture(t,files = {'Refunds.crk':refunds,'Reports.crk':reports}) {
  const root = mkdtempSync(join(tmpdir(),'cork-impact-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'src'))
  writeFileSync(join(root,'crk.json'),'{"version":1,"source":"src"}')
  const write = (name,text)=>writeFileSync(join(root,'src',name),text)
  for (const [name,text] of Object.entries(files)) write(name,text)
  const spawn = (command,args)=>spawnSync(command,args,{cwd:root,encoding:'utf8'})
  const run = (...args)=>spawn(process.execPath,[cork,...args])
  function impact(...args) {
    const {stdout,stderr,status} = run('impact',...args,'--json')
    assert.equal(stderr,'')
    assert.equal(status,0,stdout)
    return JSON.parse(stdout)
  }
  return {root,write,run,impact}
}

const names = items=>items.map(i=>i.name).sort()
const find = (items,name)=>items.find(i=>i.name === name) ?? assert.fail('missing '+name+' in '+names(items))
const path = item=>item.path.map(step=>step.name)
const all = report=>[...report.facts.callers.direct,...report.facts.callers.transitive]

test('a declaration reports every affected declaration with one path',t=>{
  const report = fixture(t).impact('Refunds.Policy.limit')
  assert.deepEqual(names(report.facts.callers.direct),['Refunds.Ledger.entry','Refunds.allowed'])
  assert.deepEqual(names(report.facts.callers.transitive),['Refunds.Gate.permit','Refunds.Priced(Ticket)',
    'Refunds.every','Refunds.fixed','Refunds.record','Reports.quote','Reports.total'])
  assert.deepEqual(path(find(report.facts.callers.transitive,'Refunds.every')),
    ['Refunds.Policy.limit','Refunds.allowed','Refunds.every'])
  for (const item of all(report)) {
    assert.equal(item.path[0].name,'Refunds.Policy.limit')
    assert.equal(item.path.at(-1).name,item.name)
  }
})

test('tables, views, capabilities, laws, tests and contracts are listed',t=>{
  const report = fixture(t).impact('Refunds.Policy.limit')
  assert.deepEqual(report.facts.tables.map(x=>[x.name,x.owner]),[['Refunds.refunds','Refunds']])
  assert.deepEqual(names(report.facts.views),['Refunds.refunds_view'])
  assert.deepEqual(names(report.facts.capabilities),['Database','Refunds.Gate'])
  assert.deepEqual(names(report.checks.tests),['Reports.recorded refunds are reported','Reports.small refunds pass'])
  assert.deepEqual(names(report.checks.laws),['Refunds.Gate nothing is free'])
  assert.deepEqual(names(report.checks.contracts),['Refunds.Gate[Refunds.fixed]'])
})

test('dispatch and data edges are conservative, plain calls are not',t=>{
  const report = fixture(t).impact('Refunds.Policy.limit')
  assert.equal(find(all(report),'Refunds.every').conservative,false)
  // The implementation of price is selected statically. A service call is not.
  assert.deepEqual(path(find(all(report),'Refunds.record')),
    ['Refunds.Policy.limit','Refunds.Ledger.entry','Refunds.Priced(Ticket)','Refunds.record'])
  assert.equal(find(all(report),'Refunds.record').conservative,false)
  assert.equal(find(all(report),'Reports.quote').conservative,true)
  assert.equal(find(all(report),'Reports.total').conservative,true)
})

test('JSON is deterministic and text names the same items',t=>{
  const f = fixture(t)
  const first = f.run('impact','Refunds.Policy.limit','--json'), second = f.run('impact','Refunds.Policy.limit','--json')
  assert.equal(first.stdout,second.stdout)
  const {stdout,status} = f.run('impact','Refunds.Policy.limit')
  assert.equal(status,0)
  for (const name of ['Refunds.Ledger.entry','Reports.total','Refunds.refunds_view','small refunds pass'])
    assert.ok(stdout.includes(name),name)
})

test('a foreign call is conservative',t=>{
  const report = fixture(t,{'Main.crk':`foreign "./host.mjs" do
  stamp : Int -> Int needs Js fails JsError, BadData
end

receipt : Int -> Int needs Js fails JsError, BadData
receipt(x) = stamp(x)
`}).impact('Main.stamp')
  assert.equal(find(report.facts.callers.direct,'Main.receipt').conservative,true)
})

test('a type that shares its name with a service keeps its own users',t=>{
  const report = fixture(t,{'Main.crk':`type Gate = { n: Int }
service Gate do
  permit : Int -> Bool
end
number : Gate -> Int
number(gate) = gate.n
`}).impact('Main.Gate')
  assert.deepEqual(names(report.facts.callers.direct),['Main.number'])
})
