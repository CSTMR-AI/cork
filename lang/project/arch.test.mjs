import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { cli } from '../compiler/cli.mjs'
import { diff, extract, fanIn, fanInWarnings } from './arch.mjs'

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

test('extract parses nested modules, privacy, imports and uses without checking',()=>{
  const snapshot = extract({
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
  uses Billing.Internal
  ready : () -> Bool
  ready() = Billing.Internal.rate > 0
end
`,
  })
  const modules = new Map(snapshot.modules.map(m=>[m.name,m]))
  assert.deepEqual([...modules.keys()].sort(),['Billing','Billing.Internal','Orders'])
  assert.deepEqual(modules.get('Billing').exports,['total'])
  assert.equal(modules.get('Billing').visible,true)
  assert.equal(modules.get('Billing.Internal').visible,false)
  assert.equal(modules.get('Billing.Internal').parent,'Billing')
  assert.deepEqual(modules.get('Orders').dependencies,['Billing.Internal'])
})

test('fanIn counts distinct importers and warns on catch-all names at the lower threshold',()=>{
  const modules = [
    {name:'Shared',dependencies:[]},
    ...Array.from({length:5},(_,i)=>({name:'Consumer'+(i+1),dependencies:['Shared']})),
    {name:'Main',dependencies:['Consumer1','Consumer2','Consumer3','Consumer4','Consumer5']},
  ]
  const counts = fanIn(modules)
  assert.equal(counts.get('Shared').size,5)
  assert.deepEqual(fanInWarnings(modules),['warning: high fan-in module Shared (5 importers)'])
  assert.deepEqual(fanInWarnings([{name:'Solo',dependencies:[]}]),[])
})

test('fanIn warns ordinary modules at eight importers and counts distinct importers once',()=>{
  const consumers = Array.from({length:8},(_,i)=>({name:'C'+(i+1),dependencies:['Ledger']}))
  const modules = [{name:'Ledger',dependencies:[]},...consumers,
    {name:'C1',dependencies:['Ledger']},{name:'C1',dependencies:['Ledger']}]
  assert.deepEqual(fanInWarnings(modules),['warning: high fan-in module Ledger (8 importers)'])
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
