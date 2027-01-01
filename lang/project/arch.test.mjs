import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { cli } from '../compiler/cli.mjs'
import { diff, extract, fanIn, fanInWarnings, formatDiff } from './arch.mjs'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'crk-arch-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  const file = name => join(root,name)
  const write = (name,text) => {
    mkdirSync(dirname(file(name)),{recursive:true})
    writeFileSync(file(name),text)
  }
  return {root,file,write}
}

function git(root,args) {
  const result = spawnSync('git',['-C',root,...args],{encoding:'utf8'})
  if (result.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + (result.stderr || result.stdout))
  return result.stdout.trim()
}

async function run(args) {
  const rows = [], errors = []
  const status = await cli(args,{log:s=>rows.push(s),error:s=>errors.push(s)})
  return {status,rows,errors}
}

test('extract links nested modules and respects privacy for uses',()=>{
  const files = {
    'src/Billing.crk': `module Billing export (total)
  module Internal export (rate)
    rate : Int
    rate = 10
  end
  total : () -> Int
  total() = Internal.rate
end
`,
    'src/Orders.crk': `module Orders export (ready)
  uses Billing
  ready : () -> Bool
  ready() = Billing.total() > 0
end
`,
  }
  const snapshot = extract(files)
  const modules = new Map(snapshot.modules.map(m=>[m.name,m]))
  assert.deepEqual([...modules.keys()].sort(),['Billing','Billing.Internal','Orders'])
  assert.deepEqual(modules.get('Billing').exports,['total'])
  assert.equal(modules.get('Billing').visible,true)
  assert.equal(modules.get('Billing.Internal').visible,false)
  assert.equal(modules.get('Billing.Internal').parent,'Billing')
  assert.deepEqual(modules.get('Orders').dependencies,['Billing'])
  assert.deepEqual(modules.get('Billing').dependencies,['Billing.Internal'])
  files['src/Orders.crk'] = 'module Orders export ()\nuses Billing.Internal\n'
  assert.throws(()=>extract(files),/cannot import private module Billing\.Internal/)
})

test('fanIn counts distinct importers and warns on catch-all names at the lower threshold',()=>{
  const modules = [
    {name:'Shared',dependencies:[]},
    ...Array.from({length:5},(_,i)=>({name:'Consumer'+(i+1),dependencies:['Shared']})),
    {name:'Main',dependencies:['Consumer1','Consumer2','Consumer3','Consumer4','Consumer5']},
  ]
  const counts = fanIn(modules)
  assert.equal(counts.get('Shared').size,5)
  assert.deepEqual(fanInWarnings(modules),[{ code: 'CATCHALL_WARNING', message: 'warning: high fan-in module Shared (5 importers)' }])
  assert.deepEqual(fanInWarnings([{name:'Solo',dependencies:[]}]),[])
})

test('fanIn warns ordinary modules at eight importers and counts distinct importers once',()=>{
  const consumers = Array.from({length:8},(_,i)=>({name:'C'+(i+1),dependencies:['Ledger']}))
  const modules = [{name:'Ledger',dependencies:[]},...consumers,
    {name:'C1',dependencies:['Ledger']},{name:'C1',dependencies:['Ledger']}]
  assert.deepEqual(fanInWarnings(modules),[{ code: 'CATCHALL_WARNING', message: 'warning: high fan-in module Ledger (8 importers)' }])
})

test('diff reports added and removed modules, exports and dependencies',()=>{
  const base = extract({
    'src/App.crk':'module App export (answer)\nanswer : Int\nanswer = 2\n',
    'src/Shared.crk':'module Shared export (answer)\nanswer : Int\nanswer = 40\n',
  }).modules
  const current = extract({
    'src/App.crk':'module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n',
    'src/Shared.crk':'module Shared export (answer, bonus)\nanswer : Int\nanswer = 40\nbonus : Int\nbonus = 1\n',
    'src/Extra.crk':'module Extra export ()\n',
  }).modules
  const result = diff(base,current)
  assert.deepEqual(result.modules.added,['Extra'])
  assert.deepEqual(result.modules.removed,[])
  assert.deepEqual(result.modules.changed,['App','Shared'])
  assert.deepEqual(result.exports.added,['Shared.bonus'])
  assert.deepEqual(result.exports.removed,[])
  assert.deepEqual(result.dependencies.added,['App -> Shared'])
  assert.deepEqual(result.dependencies.removed,[])
})

test('diff reports representation exposure changes',()=>{
  const base = extract({
    'src/App.crk':'module App export (T)\ntype T do C(Int) end\n',
  }).modules
  const current = extract({
    'src/App.crk':'module App export (T(..))\ntype T do C(Int) end\n',
  }).modules
  const result = diff(base,current)
  assert.deepEqual(result.exports,{added:[],removed:[]})
  assert.deepEqual(result.exposed,{added:['App.T(..)'],removed:[]})
  assert.deepEqual(result.modules.changed,['App'])
})

test('archCli prints a human diff and one JSON object against a base git ref',async t=>{
  const {root,write} = fixture(t)
  write('crk.json','{"version":1,"source":"src","out":"generated"}\n')
  write('src/Shared.crk','module Shared export (answer)\nanswer : Int\nanswer = 40\n')
  write('src/App.crk','module App export (answer)\nanswer : Int\nanswer = 2\n')
  git(root,['init','-q'])
  git(root,['config','user.name','Cork Tests'])
  git(root,['config','user.email','tests@example.invalid'])
  git(root,['add','-A'])
  git(root,['commit','-q','-m','base'])
  const base = git(root,['rev-parse','HEAD'])
  write('src/App.crk','module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n')

  const human = await run(['arch','diff','--base',base,root])
  assert.equal(human.status,0)
  assert.equal(human.errors.length,0)
  assert.match(human.rows.join('\n'),/Architecture diff/)
  assert.match(human.rows.join('\n'),/\+ dependency App -> Shared/)

  const json = await run(['arch','diff','--base',base,root,'--json'])
  assert.equal(json.status,0)
  assert.equal(json.rows.length,1)
  const report = JSON.parse(json.rows[0])
  assert.equal(report.base,base)
  assert.deepEqual(report.dependencies.added,['App -> Shared'])
})

test('archCli reads a base ref for a project in a git subdirectory',async t=>{
  const {root,write} = fixture(t)
  write('proj/crk.json','{"version":1,"source":"src","out":"generated"}\n')
  write('proj/src/Shared.crk','module Shared export (answer)\nanswer : Int\nanswer = 40\n')
  write('proj/src/App.crk','module App export (answer)\nanswer : Int\nanswer = 2\n')
  git(root,['init','-q'])
  git(root,['config','user.name','Cork Tests'])
  git(root,['config','user.email','tests@example.invalid'])
  git(root,['add','-A'])
  git(root,['commit','-q','-m','base'])
  const base = git(root,['rev-parse','HEAD'])
  write('proj/src/App.crk','module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n')

  const human = await run(['arch','diff','--base',base,join(root,'proj')])
  assert.equal(human.status,0)
  assert.equal(human.errors.length,0)
  assert.match(human.rows.join('\n'),/\+ dependency App -> Shared/)

  const json = await run(['arch','diff','--base',base,join(root,'proj'),'--json'])
  assert.equal(json.status,0)
  const report = JSON.parse(json.rows[0])
  assert.deepEqual(report.dependencies.added,['App -> Shared'])
})

test('archCli rejects a missing base ref as a usage error',async()=>{
  const result = await run(['arch','diff'])
  assert.equal(result.status,2)
  assert.match(result.errors[0],/--base/)
})

test('archCli works when the source directory is the git top level',async t=>{
  const {root,write} = fixture(t)
  write('crk.json','{"version":1,"source":".","out":"generated"}\n')
  write('Shared.crk','module Shared export (answer)\nanswer : Int\nanswer = 40\n')
  write('App.crk','module App export (answer)\nanswer : Int\nanswer = 2\n')
  git(root,['init','-q'])
  git(root,['config','user.name','Cork Tests'])
  git(root,['config','user.email','tests@example.invalid'])
  git(root,['add','-A'])
  git(root,['commit','-q','-m','base'])
  const base = git(root,['rev-parse','HEAD'])
  write('App.crk','module App export (answer)\nimport Shared\nanswer : Int\nanswer = Shared.answer + 2\n')

  const json = await run(['arch','diff','--base',base,root,'--json'])
  assert.equal(json.status,0)
  assert.equal(json.errors.length,0)
  const report = JSON.parse(json.rows[0])
  assert.deepEqual(report.dependencies.added,['App -> Shared'])
})

test('diff reports resolved qualified sibling dependencies',()=>{
  const base = extract({
    'src/Billing.crk':`module Billing export (Refunds, Invoices, main)
  module Invoices export (amount)
    amount : Int
    amount = 5
  end
  module Refunds export (total)
    total : () -> Int
    total() = 5
  end
  main : () -> Int
  main() = Refunds.total()
end
`,
  }).modules
  const current = extract({
    'src/Billing.crk':`module Billing export (Refunds, Invoices, main)
  module Invoices export (amount)
    amount : Int
    amount = 5
  end
  module Refunds export (total)
    total : () -> Int
    total() = Invoices.amount
  end
  main : () -> Int
  main() = Refunds.total()
end
`,
  }).modules
  const result = diff(base,current)
  assert.deepEqual(result.dependencies.added,['Billing.Refunds -> Billing.Invoices'])
})

test('diff includes export, representation and dependency changes for added and removed modules',()=>{
  const base = extract({'src/App.crk':'module App export (answer)\nanswer : Int\nanswer = 2\n'}).modules
  const current = extract({
    'src/App.crk':'module App export (answer)\nanswer : Int\nanswer = 2\n',
    'src/Extra.crk':`module Extra export (T(..), answer)
import App
type T do C(Int) end
answer : Int
answer = App.answer
`,
  }).modules
  const added = diff(base,current)
  assert.deepEqual(added.modules.added,['Extra'])
  assert.deepEqual(added.exports.added,['Extra.T','Extra.answer'])
  assert.deepEqual(added.exposed.added,['Extra.T(..)'])
  assert.deepEqual(added.dependencies.added,['Extra -> App'])

  const removed = diff(current,base)
  assert.deepEqual(removed.modules.removed,['Extra'])
  assert.deepEqual(removed.exports.removed,['Extra.T','Extra.answer'])
  assert.deepEqual(removed.exposed.removed,['Extra.T(..)'])
  assert.deepEqual(removed.dependencies.removed,['Extra -> App'])
})

test('changing only a nested signature adds its sibling type or service dependency',()=>{
  const snapshot = signature => extract({
    'Billing.crk':`module Billing export (Invoices, Payments, Refunds)
  module Invoices export (T(..))
    type T = { cents: Int }
  end
  module Payments export (S)
    service S do
      charge : Int -> Int
    end
  end
  module Refunds export (refund)
    refund : ${signature}
    refund(x) = x
  end
end
`,
  }).modules
  const base = snapshot('Int -> Int')
  for (const [signature,owner] of [['Invoices.T -> Invoices.T','Invoices'],['Int -> Int needs Payments.S','Payments']]) {
    const result = diff(base,snapshot(signature))
    assert.deepEqual(result.exports.changed,['Billing.Refunds.refund'])
    assert.deepEqual(result.dependencies,{added:['Billing.Refunds -> Billing.'+owner],removed:[]})
  }
})

test('signature dependencies resolve beyond a dotted import and stay with the declaring module',()=>{
  const snapshot = signature => extract({
    'Billing.crk':`module Billing export (Payments)
  module Payments export (Gateway, Errors)
    module Gateway export (S)
      service S do
        charge : Int -> Int
      end
    end
    module Errors export (Declined)
      error Declined
    end
  end
end
`,
    'Shop.crk':`module Shop export (Orders)
  module Orders export (order)
    import Billing.Payments
    order : Int -> Int${signature}
    order(x) = x
  end
end
`,
  }).modules
  const before = snapshot('')
  const after = snapshot(' needs Billing.Payments.Gateway.S fails Billing.Payments.Errors.Declined')
  const edges = ['Shop.Orders -> Billing.Payments.Errors','Shop.Orders -> Billing.Payments.Gateway']
  assert.deepEqual(diff(before,after).dependencies,{added:edges,removed:[]})
  assert.deepEqual(diff(after,before).dependencies,{added:[],removed:edges})
})

test('qualified field types and provider services count once and literal text creates no edge',()=>{
  const {modules} = extract({
    'Billing.crk':`module Billing export ()
  module Invoices export (T)
    type T = { amount: Int }
  end
  module Payments export (S)
    service S do
      charge : Int -> Int
    end
  end
  module Refunds export ()
    type Batch = { first: Invoices.T, rest: List(Invoices.T) }
    provider fixed : Payments.S do
      charge(x) = x
    end
  end
  note : Text
  note = "Invoices.T and Payments.S"
end
`,
  })
  assert.deepEqual(modules.find(m=>m.name === 'Billing.Refunds').dependencies,['Billing.Invoices','Billing.Payments'])
  assert.deepEqual(modules.find(m=>m.name === 'Billing').dependencies,[])
})

test('selective imports resolve nested type and service dependencies only when referenced',()=>{
  const snapshot = signature => extract({
    'Billing.crk':`module Billing export (Invoices, Payments)
  module Invoices export (T)
    type T do
      T(Int)
    end
  end
  module Payments export (S)
    service S do
      charge : Int -> Unit
    end
  end
end
`,
    'Shop.crk':`module Shop export (Refunds)
  module Refunds export (identity)
    import Billing (Invoices, Payments)
    identity : ${signature}
    identity(x) = x
  end
end
`,
  }).modules
  const base = snapshot('Int -> Int')
  for (const [signature,owner] of [['Invoices.T -> Invoices.T','Invoices'],['Int -> Int needs Payments.S','Payments']]) {
    const current = snapshot(signature)
    const edge = 'Shop.Refunds -> Billing.'+owner
    assert.deepEqual(diff(base,current).dependencies,{added:[edge],removed:[]})
    assert.deepEqual(diff(current,base).dependencies,{added:[],removed:[edge]})
  }
})

test('selective imports through a sibling re-export track the declaring module',()=>{
  const snapshot = type => extract({
    'Shop.crk':`module Shop export (identity)
import Billing.Public (Invoices)
identity : ${type} -> ${type}
identity(x) = x
`,
    'Billing.crk':`module Billing export (Invoices, Public)
  module Public export (Invoices)
  end
  module Invoices export (T)
    type T do T(Int) end
  end
end
`,
  }).modules
  assert.deepEqual(diff(snapshot('Int'),snapshot('Invoices.T')).dependencies.added,['Shop -> Billing.Invoices'])
})

test('selective qualifiers follow sibling re-exports for nested types and services',async t=>{
  const files = (signature,body='1') => ({
    'Consumer.crk':`module Consumer export (A)
  module A export (other, existing)
    import Billing (B)
    existing : () -> Int
    existing() = B.value()
    other : () -> ${signature}
    other() = ${body}
  end
end
`,
    'Billing.crk':`module Billing export (B, C)
  module B export (C, value)
    value : () -> Int
    value() = 1
  end
  module C export (T, Charge, make)
    type T do Box(Int) end
    service Charge do
      read : () -> Int
    end
    make : () -> T
    make() = Box(1)
  end
end
`,
  })
  const snapshot = (...args) => extract(files(...args)).modules
  const base = snapshot('Int')
  for (const current of [snapshot('B.C.T','B.C.make()'),snapshot('Int needs B.C.Charge')]) {
    assert.deepEqual(diff(base,current).dependencies,{added:['Consumer.A -> Billing.C'],removed:[]})
  }

  const {root,write} = fixture(t)
  write('crk.json','{"version":1,"source":"src","out":"generated"}\n')
  for (const [name,text] of Object.entries(files('Int'))) write('src/'+name,text)
  git(root,['init','-q'])
  git(root,['add','-A'])
  git(root,['-c','user.name=Cork Tests','-c','user.email=tests@example.invalid','commit','-qm','base'])
  write('src/Consumer.crk',files('B.C.T needs B.C.Charge','B.C.make()')['Consumer.crk'])
  const checked = await run(['check',root,'--suggest','--json'])
  assert.equal(checked.status,0,checked.rows.join('\n'))
  const result = await run(['arch','diff','--base','HEAD',root])
  assert.equal(result.status,0)
  assert.match(result.rows.join('\n'),/\+ dependency Consumer\.A -> Billing\.C/)
})

async function checkedArchDiff(t,before,after,extra = {}) {
  const {root,write} = fixture(t)
  write('crk.json','{"version":1,"source":"src","out":"generated"}\n')
  for (const [name,text] of Object.entries(extra)) write('src/'+name,text)
  write('src/Billing.crk',before)
  git(root,['init','-q'])
  git(root,['add','-A'])
  git(root,['-c','user.name=Cork Tests','-c','user.email=tests@example.invalid','commit','-qm','base'])
  write('src/Billing.crk',after)
  const checked = await run(['check',root,'--suggest','--json'])
  assert.equal(checked.status,0,checked.rows.concat(checked.errors).join('\n'))
  const result = await run(['arch','diff','--base','HEAD',root,'--json'])
  assert.equal(result.status,0,result.errors.join('\n'))
  return JSON.parse(result.rows[0])
}

test('arch diff records a sibling re-export even without a body reference',async t=>{
  const billing = exports => `module Billing export (B, C)
  module B export (${exports})
  end
  module C export ()
  end
end
`
  const report = await checkedArchDiff(t,billing(''),billing('C'))
  assert.deepEqual(report.exports,{added:['Billing.B.C'],removed:[]})
  assert.deepEqual(report.dependencies,{added:['Billing.B -> Billing.C'],removed:[]})
})

test('arch diff keeps a local service call independent of an unrelated module',async t=>{
  const billing = body => `module Billing export (Payments)
  module Payments export (Charge, pay)
    service Charge do
      charge : Int -> Int
    end
    pay : Int -> Int needs Charge
    pay(x) = ${body}
  end
end
`
  const report = await checkedArchDiff(t,billing('x'),billing('Charge.charge(x)'),{
    'Charge.crk':'module Charge export ()\n',
  })
  assert.deepEqual(report.dependencies,{added:[],removed:[]})
  assert.deepEqual(report.modules.changed,[])
})

test('only module exports add edges to children',()=>{
  const snapshot = (entry,declaration = 'module Internal export ()\n  end') => extract({
    'Billing.crk':`module Billing export (${entry})
  ${declaration}
end
`,
  }).modules
  const published = diff(snapshot(''),snapshot('Internal'))
  assert.deepEqual(published.exports.added,['Billing.Internal'])
  assert.deepEqual(published.dependencies.added,['Billing -> Billing.Internal'])
  assert.deepEqual(published.exposed.added,[])

  const type = 'type Internal do Box(Int) end'
  const exposed = diff(snapshot('',type),snapshot('Internal(..)',type))
  assert.deepEqual(exposed.exports.added,['Billing.Internal'])
  assert.deepEqual(exposed.exposed.added,['Billing.Internal(..)'])
  assert.deepEqual(exposed.dependencies.added,[])
})

test('arch diff reports visibility through every level even when the dependency remains',async t=>{
  const billing = `module Billing export (Charge, pay)
  module Charge export (Rate, rate)
    module Rate export ()
    end
    rate : () -> Int
    rate() = 42
  end
  pay : () -> Int
  pay() = Charge.rate()
end
`
  const hidden = billing.replace('Charge, pay','pay')
  const report = await checkedArchDiff(t,billing,hidden)
  const children = ['Billing.Charge','Billing.Charge.Rate']
  assert.deepEqual(report.modules.changed,['Billing',...children])
  assert.deepEqual(report.visibility,{public:[],private:children})
  assert.deepEqual(report.exports.removed,['Billing.Charge'])
  assert.deepEqual(report.dependencies.removed,[])
  assert.match(formatDiff(report),/module Billing\.Charge\.Rate \(now private\)/)
  const snapshot = source => extract({'Billing.crk':source}).modules
  assert.deepEqual(diff(snapshot(hidden),snapshot(billing)).visibility,{public:children,private:[]})
  assert.throws(()=>snapshot(billing.replace('  pay :','  type Charge do Token end\n  pay :')),/name collision Charge/)
})

test('arch diff follows a resolved interface export even with an unchanged header and call',async t=>{
  const before = `module Billing export (Charge, pay)
  module Charge export (rate)
    rate : () -> Int
    rate() = 42
  end
  pay : () -> Int
  pay() = Charge.rate()
end
`
  const after = before.replace('  pay :',`  interface Charge(a) do
    charge : a -> a
  end
  pay :`)
  const report = await checkedArchDiff(t,before,after)
  assert.deepEqual(report.exports.changed,['Billing.Charge'])
  assert.deepEqual(report.visibility.private,['Billing.Charge'])
  assert.deepEqual(report.modules.changed,['Billing','Billing.Charge'])
  assert.deepEqual(report.dependencies,{added:[],removed:[]})
})

test('arch diff detects changes behind the same export spelling',()=>{
  const snapshot = body => extract({'Billing.crk':'module Billing export (Charge)\n'+body+'\n'}).modules
  const report = diff(snapshot('type Charge do Token end'),snapshot('service Charge do rate : () -> Int end'))
  assert.deepEqual(report.modules.changed,['Billing'])
  assert.deepEqual(report.exports.changed,['Billing.Charge'])
  assert.match(formatDiff(report),/~ export Billing\.Charge/)
})

test('arch diff compares exported members and ignores private constructors',()=>{
  const snapshot = (entry,body) => extract({'Billing.crk':`module Billing export (${entry})
type Charge do ${body} end
`}).modules
  const compare = entry => diff(snapshot(entry,'Token'),snapshot(entry,'Receipt'))
  assert.deepEqual(compare('Charge(..)').exports.changed,['Billing.Charge'])
  assert.deepEqual(compare('Charge').modules.changed,[])
})

test('architecture snapshots reject a nested Prelude even when only a type refers to it',()=>{
  const snapshot = type => extract({
    'Billing.crk':`module Billing export (Prelude)
  module Prelude export (Amount, Int)
    type Amount do Price end
    type Int do Token end
  end
end
`,
    'Consumer.crk':`module Consumer export (identity)
import Billing (Prelude)
identity : ${type} -> ${type}
identity(x) = x
`,
  }).modules
  for (const name of ['Int','Prelude.Amount','Prelude.Int','Billing.Prelude.Amount','Prelude.Text']) {
    assert.throws(()=>snapshot(name),/reserved module name Prelude/)
  }
})

test('arch diff reports a nested function replaced by a constant under the same name',async t=>{
  const before = `module Billing export (Payments)
  module Payments export (fee)
    fee : () -> Int
    fee() = 42
  end
end
`
  const after = before.replace('fee : () -> Int','fee : Int').replace('fee() =','fee =')
  const report = await checkedArchDiff(t,before,after)
  assert.deepEqual(report.modules.changed,['Billing.Payments'])
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.Payments.fee']})
  assert.match(formatDiff(report),/~ export Billing\.Payments\.fee/)
})

test('arch diff compares equation kind, parameter types and results independently',()=>{
  const snapshot = (type,equation) => extract({'Billing.crk':`module Billing export (fee)
fee : ${type}
${equation}
`}).modules
  const base = snapshot('Int -> Int','fee(x) = x')
  for (const current of [
    snapshot('Int -> Int','fee = x -> x'),
    snapshot('Text -> Int','fee(x) = 42'),
    snapshot('Int -> Bool','fee(x) = true'),
  ]) assert.deepEqual(diff(base,current).exports.changed,['Billing.fee'])
  assert.deepEqual(diff(base,snapshot('Prelude.Int -> Int','fee(n) = n + 1')).modules.changed,[])
})

function pairFee(input) {
  return `module Billing export (Pair, fee)
type Pair(a, b) do Token(a, b) end
fee : ${input} -> Int
fee(x) = 42
`
}

for (const [before,after] of [
  ['((Int, Int))','Pair(Int, Int)'],
  ['Pair(Int, Int)','((Int, Int))'],
]) test(`resolved export types from ${before} to ${after}`,async t=>{
  const report = await checkedArchDiff(t,pairFee(before),pairFee(after))
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.fee']})
  assert.deepEqual(report.modules.changed,['Billing'])
  assert.match(formatDiff(report),/~ export Billing\.fee/)
})

for (const [name,vars,args] of [
  ['List','a','Int'],['Maybe','a','Int'],['Result','a, b','Int, Text'],
]) test('resolved export types distinguish a shadowed '+name,async t=>{
  const source = prefix => `module Billing export (${name}, fee)
type ${name}(${vars}) do Token(${vars}) end
fee : ${prefix}${name}(${args}) -> Int
fee(x) = 42
`
  const report = await checkedArchDiff(t,source('Prelude.'),source(''))
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.fee']})
})

test('resolved export types in a nested module distinguish built-in and local names',async t=>{
  const source = input => payments(`type Pair(a, b) do Token(a, b) end
    fee : List(${input}) -> Int
    fee(x) = 42`,'Pair, fee')
  const report = await checkedArchDiff(t,source('(Int, Int)'),source('Pair(Int, Int)'))
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.Payments.fee']})
})

test('resolved export types ignore equivalent spellings under shadowing',async t=>{
  const report = await checkedArchDiff(t,pairFee('((Int, Int))'),pairFee('Prelude.Pair(Int, Int)'))
  assert.deepEqual(report.modules.changed,[])
})

test('resolved export types ignore qualification of a listed user type',async t=>{
  const source = input => `module Billing export (fee)
import Rates (List)
fee : ${input}(Int) -> Int
fee(x) = 42
`
  const rates = 'module Rates export (List)\ntype List(a) do Token(a) end\n'
  const qualified = await checkedArchDiff(t,source('List'),source('Rates.List'),{'Rates.crk':rates})
  assert.deepEqual(qualified.modules.changed,[])
})

test('resolved export types ignore a private constructor named like a built-in type',async t=>{
  const source = ctor => `module Billing export (fee)
type Token do ${ctor} end
fee : List(Int) -> Int
fee(x) = 42
`
  const report = await checkedArchDiff(t,source('Ticket'),source('List'))
  assert.deepEqual(report.modules.changed,[])
})

test('resolved export types in public payloads follow the same bindings as functions',()=>{
  const snapshot = input => extract({'Billing.crk':`module Billing export (Pair, Fee(..), Charge, Refused)
type Pair(a, b) do Token(a, b) end
type Fee = { value: ${input} }
service Charge do
  pay : List(${input}) -> Int
end
error Refused(${input})
`}).modules
  const report = diff(snapshot('(Int, Int)'),snapshot('Pair(Int, Int)'))
  assert.deepEqual(report.exports.changed,['Billing.Charge','Billing.Fee','Billing.Refused'])
})

test('arch diff compares resolved member signatures independently of linker keys',()=>{
  const snapshot = (type,comment='') => extract({'Billing.crk':`module Billing export (Payments)
  module Payments export (Fee, Charge, read)
    type Fee do Token end
    service Charge do
      pay : ${type} -> Int
    end
    read : List(${type}) -> Int
    read(xs) = 42 ${comment}
  end
end
`}).modules
  const base = snapshot('Fee')
  assert.deepEqual(diff(base,snapshot('Fee','# __')).modules.changed,[])
  assert.deepEqual(diff(base,snapshot('Int')).exports.changed,['Billing.Payments.Charge','Billing.Payments.read'])
})

test('arch diff compares public payload types and keeps hidden representations private',()=>{
  const snapshot = (entry,body) => extract({'Billing.crk':`module Billing export (${entry})
${body}
`}).modules
  for (const [entry,body] of [
    ['Fee(..)','type Fee do Token(Int) end'],
    ['Fee(..)','type Fee = { amount: Int }'],
    ['Fee','error Fee(Int)'],
  ]) {
    const compare = name => diff(snapshot(name,body),snapshot(name,body.replace('Int','Text')))
    assert.deepEqual(compare(entry).exports.changed,['Billing.Fee'])
    if (entry === 'Fee(..)') assert.deepEqual(compare('Fee').modules.changed,[])
  }
})

test('a private constant cannot change the kind of a same-named service method',()=>{
  const snapshot = body => extract({'Billing.crk':`module Billing export (Charge)
service Charge do
  fee : () -> Int
end
${body}
`}).modules
  assert.deepEqual(diff(snapshot(''),snapshot('fee : Int\nfee = 42')).modules.changed,[])
})

function payments(declaration,entry = 'Fee') {
  return `module Billing export (Payments)
  module Payments export (${entry})
    ${declaration}
  end
end
`
}

test('arch diff reports a type parameter even when no constructor uses it',async t=>{
  const before = payments('type Fee do Charge(Int) end')
  const after = payments('type Fee(a) do Charge(Int) end')
  const report = await checkedArchDiff(t,before,after)
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.Payments.Fee']})
  assert.deepEqual(report.modules.changed,['Billing.Payments'])
  assert.match(formatDiff(report),/~ export Billing\.Payments\.Fee/)
})

test('arch diff reports a new interface requirement with unchanged operations',async t=>{
  const before = payments('interface Fee(a) do fee : a -> Int end')
  const after = payments('interface Fee(a) given Ord(a) do fee : a -> Int end')
  const report = await checkedArchDiff(t,before,after)
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.Payments.Fee']})
  assert.deepEqual(report.modules.changed,['Billing.Payments'])
  assert.match(formatDiff(report),/~ export Billing\.Payments\.Fee/)
})

test('arch diff compares public type parameters independently of field exposure',()=>{
  const snapshot = (entry,vars) => extract({'Billing.crk':payments(`type Fee${vars} = { n: Int }`,entry)}).modules
  for (const entry of ['Fee','Fee(..)']) {
    const base = snapshot(entry,'(a)')
    assert.deepEqual(diff(base,snapshot(entry,'(a, b)')).exports.changed,['Billing.Payments.Fee'])
  }
  const both = diff(snapshot('Fee',''),snapshot('Fee(..)','(a)'))
  assert.deepEqual(both.exposed.added,['Billing.Payments.Fee(..)'])
  assert.deepEqual(both.exports.changed,['Billing.Payments.Fee'])
})

test('arch diff distinguishes opacity from edits to a hidden representation',()=>{
  const snapshot = declaration => extract({'Billing.crk':payments(declaration)}).modules
  const base = snapshot('opaque type Fee = { n: Int }')
  assert.deepEqual(diff(base,snapshot('opaque type Fee = { n: Text }')).modules.changed,[])
  assert.deepEqual(diff(base,snapshot('type Fee = { n: Int }')).exports.changed,['Billing.Payments.Fee'])
})

test('interface parents use resolved names across imports and linker keys',()=>{
  const snapshot = (parent,comment = '') => extract({
    'Rules.crk':'module Rules export (Rate)\ninterface Rate(a) do rate : a -> Int end\n',
    'Billing.crk':payments(`import Rules (Rate)
    interface Fee(a) given ${parent}(a) do fee : a -> Int end ${comment}`),
  }).modules
  const base = snapshot('Rate')
  assert.deepEqual(diff(base,snapshot('Rules.Rate','# __')).modules.changed,[])
  assert.deepEqual(diff(base,snapshot('Ord')).exports.changed,['Billing.Payments.Fee'])
})

test('arch diff compares the resolved table and row type of a published view',async t=>{
  const before = `module Billing export (Refunds)
  module Refunds export (refunds_view)
    owns table refunds
    owns table audit
    publishes view refunds_view
  end
end
`
  const after = before.replace('table refunds','table refunds : Text')
  const report = await checkedArchDiff(t,before,after)
  assert.deepEqual(report.modules.changed,['Billing.Refunds'])
  assert.deepEqual(report.exports,{added:[],removed:[],changed:['Billing.Refunds.refunds_view']})
  assert.match(formatDiff(report),/~ export Billing\.Refunds\.refunds_view/)

  const snapshot = source => extract({'Billing.crk':source}).modules
  const compare = source => diff(snapshot(before),snapshot(source))
  const view = 'publishes view refunds_view'
  for (const replacement of [view+' from audit','refunds_view : Int\n    refunds_view = 0'])
    assert.deepEqual(compare(before.replace(view,replacement)).exports.changed,['Billing.Refunds.refunds_view'])
  assert.deepEqual(compare(before.replace(view,view+' from refunds')
    .replace('table refunds','table refunds : Int').replace('table audit','table audit : Bool')).modules.changed,[])
})

test('arch diff distinguishes adding, widening, narrowing and removing export bounds',async t=>{
  const source = bound => payments('fee : Int -> Int\n    fee(n) = n','fee'+bound)
  const stages = ['', ' needs ()', ' needs Clock', ' needs (Clock, Random)', ' needs Random', '']
  for (let i=1;i<stages.length;i++) {
    const report = await checkedArchDiff(t,source(stages[i-1]),source(stages[i]))
    assert.deepEqual(report.exports.changed,['Billing.Payments.fee'])
  }
})

test('export bounds compare resolved service sets independently of aliases and order',()=>{
  const snapshot = bound => extract({
    'Ledger.crk':'module Ledger export (Writer)\nservice Writer do write : () -> Unit end',
    'Billing.crk':`module Billing export (fee needs (${bound}))
import Ledger (Writer)
fee : Int
fee = 0
`,
  }).modules
  const base = snapshot('Writer, Clock')
  assert.deepEqual(diff(base,snapshot('Prelude.Clock, Ledger.Writer, Writer')).modules.changed,[])
  assert.deepEqual(diff(base,snapshot('Random, Clock')).exports.changed,['Billing.fee'])
})

test('bounded re-exports compare the equation kind of the target',()=>{
  const snapshot = equation => extract({
    'Billing.crk': 'module Billing export (fee needs ())\nimport Rates (fee)',
    'Rates.crk': 'module Rates export (fee)\nfee : Int -> Int\n'+equation,
  }).modules
  const report = diff(snapshot('fee(n) = n'),snapshot('fee = n -> n'))
  assert.deepEqual(report.exports.changed,['Billing.fee','Rates.fee'])
})
