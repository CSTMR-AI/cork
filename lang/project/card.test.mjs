import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cork = fileURLToPath(new URL('../cork',import.meta.url))
function fixture(t,files) {
  const root = mkdtempSync(join(tmpdir(),'cork-card-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'src'))
  writeFileSync(join(root,'crk.json'),'{"version":1,"source":"src"}')
  const write = (name,text)=>writeFileSync(join(root,'src',name),text)
  for (const [name,text] of Object.entries(files)) write(name,text)
  function run(...args) {
    const {stdout,stderr,status} = spawnSync(process.execPath,[cork,...args],{cwd:root,encoding:'utf8'})
    if (!args.includes('--json')) return {stdout,stderr,status}
    assert.equal(stderr,'')
    const report = JSON.parse(stdout)
    assert.equal(report.status,status)
    return report
  }
  const card = (...args)=>run('card',...args,'--json')
  const checked = run('check','--json')
  assert.equal(checked.ok,true,JSON.stringify(checked.diagnostics))
  return {root,write,run,card,revision:checked.revision}
}

const billing = `# Charges in whole cents.
module Billing export (Money, Line(..), Receipt(..), Bad, Pay, Gateway, price needs (Gateway, Clock), Store)
  opaque type Money = { hiddenCents: Int }
  type Line = { amount: Money }
  type Receipt do Accepted(Line) end
  error Bad(Int)
  interface Pay(a) do amount : a -> Int end
  service Gateway do
    charge : Int -> Int fails Bad
    law "zero" for x: Int when x == 0 do
      expect Gateway.charge(x) == 0
    end
  end
  provider secretSupply : Gateway do charge(n) = n end
  contract Gateway with Gateway = secretSupply
  # Internal notes
  helper : Int
  helper = 41
  # Charge once.
  # Keep the label.
  price : (a, fee: Int) -> Int given Pay(a) needs Gateway fails Bad
  price(x,f) = Gateway.charge(amount(x) + f)
  module Store export (orders_view)
    owns table orders
    publishes view orders_view
  end
  module Secret export (hidden)
    hidden : Int
    hidden = 42
  end
  law "identity" for x: Int do expect x == x end
  test "example" do expect helper == 41 end
end`

test('checked cards use resolved public declarations and separate claims and comments',t=>{
  const {root,run,card,revision} = fixture(t,{
    'Billing.crk':billing,
    'App.crk':`module App export (cost needs Billing.Gateway)
uses Billing, Billing.Store
import Billing
cost : (a, fee: Int) -> Int given Billing.Pay(a) needs Billing.Gateway fails Billing.Bad
cost(x,f) = Billing.price(x, fee: f)
foreign "./adapter.mjs" do send : Int -> Int needs Js fails JsError, BadData end`,
    'adapter.mjs':'throw Error("adapter loaded")'
  })
  const listing = card()
  assert.equal(listing.ok,true,JSON.stringify(listing.diagnostics))
  assert.deepEqual(listing,card(root))
  assert.equal(listing.revision,revision)
  assert.deepEqual(listing.cards.map(c=>c.module),['App','Billing','Billing.Store'])
  const [app,b,store] = listing.cards
  assert.deepEqual(card('Billing.Store').cards,[store])
  assert.deepEqual(app.facts.dependencies,{imports:['Billing'],uses:['Billing','Billing.Store'],nested:[]})
  assert.deepEqual(app.facts.interface,[{name:'cost',kind:'function',type:'(a, fee: Int) -> Int',
    given:['Billing.Pay(a)'],needs:['Billing.Gateway'],fails:['Billing.Bad'],bound:['Billing.Gateway']}])
  assert.deepEqual(b.facts.capabilities,{required:['Billing.Gateway'],granted:['Billing.Gateway','Clock']})
  assert.deepEqual(b.facts.dependencies.nested,['Billing.Store'])
  assert.deepEqual(b.facts.data.types.find(d=>d.name==='Money'),{name:'Money',visibility:'opaque'})
  assert.deepEqual(b.facts.data.types.find(d=>d.name==='Line').fields,[{name:'amount',type:'Billing.Money'}])
  assert.deepEqual(b.facts.data.types.find(d=>d.name==='Receipt').constructors,[{name:'Accepted',args:['Billing.Line']}])
  assert.deepEqual(b.facts.interface.find(d=>d.name==='Gateway').methods[0].fails,['Billing.Bad'])
  assert.deepEqual(store.facts.data.tables,[{name:'orders',row:'Int'}])
  assert.deepEqual(store.facts.data.views,[{name:'orders_view',table:'orders',row:'Int'}])
  assert.deepEqual(store.facts.capabilities.required,['Database'])
  assert.deepEqual(b.contracts.map(c=>[c.kind,c.name,c.status]),[
    ['law','zero','not run'],['contract','Billing.Gateway','not run'],['law','identity','not run'],['test','example','not run']])
  assert.deepEqual(b.commentary,[{name:'Billing',text:'Charges in whole cents.'},{name:'price',text:'Charge once.\nKeep the label.'}])
  assert.doesNotMatch(JSON.stringify(b.facts),/Charge once|identity|zero/)
  assert.ok(b.omitted.length)
  const human = run('card','Billing')
  assert.equal(human.status,0)
  for (const phrase of ['Checked facts','Billing.Gateway','given Billing.Pay(a)','fails Billing.Bad',
    'Contracts','not run','Commentary','Charge once','Omitted']) assert.ok(human.stdout.includes(phrase),human.stdout)
  assert.doesNotMatch(human.stdout+JSON.stringify(listing),/Secret|hidden|secretSupply|helper|Internal notes|adapter.mjs|__/)
  assert.deepEqual(readdirSync(root).sort(),['crk.json','src'])
  assert.deepEqual(readdirSync(join(root,'src')).sort(),['App.crk','Billing.crk','adapter.mjs'])
  assert.equal(readFileSync(join(root,'src/Billing.crk'),'utf8'),billing)
})

test('a bad project, missing module or private child yields only diagnostics and a repair',t=>{
  const {write,run,card} = fixture(t,{'Billing.crk':billing})
  for (const name of ['Missing','Billing.Secret']) {
    const error = card(name)
    assert.equal(error.ok,false)
    assert.equal(error.cards,undefined)
    assert.match(error.diagnostics[0].suggestion,/export|public|module/i)
  }
  for (const [text,repair] of [
    ['import Billing.Secret',/export/i],
    ['uses Billing\nimport Billing.Store',/uses/],
    ['import Billing.Store\nx : () -> Maybe(Int) needs Database\nx() = Billing.Store.orders.read(1)',/orders_view/],
    ['import Billing.Store\nx : () -> Unit needs Database\nx() = Billing.Store.orders_view.write(1,2)',/owner/i],
    ['x : Int\nx = true',/Int/]
  ]) {
    write('Other.crk','module Other export ()\n'+text)
    const report = card('Billing')
    assert.equal(report.ok,false)
    assert.equal(report.cards,undefined)
    assert.match(report.diagnostics[0].suggestion,repair)
    const human = run('card')
    assert.notEqual(human.status,0)
    assert.match(human.stderr,repair)
    assert.equal(human.stdout,'')
  }
})

test('fan-in is a warning and an unused grant differs from an empty bound',t=>{
  const files = {'Core.crk':'module Core export (x needs (), y needs Clock)\nx : Int\nx = 1\ny : Int\ny = 2'}
  for (let i=0;i<5;i++) files['App'+i+'.crk']='module App'+i+' export ()\nimport Core'
  const {card,run} = fixture(t,files)
  const result = card('Core')
  assert.equal(result.status,0)
  assert.deepEqual(result.warnings.map(w=>w.code),['CATCHALL_WARNING'])
  const {facts} = result.cards[0]
  assert.deepEqual(facts.interface.map(e=>e.bound),[[],['Clock']])
  assert.deepEqual(facts.capabilities,{required:[],granted:['Clock']})
  assert.match(run('card').stderr,/high fan-in module Core/)
})

test('private sibling contracts stay private and view reads have a resolved signature',t=>{
  const {card} = fixture(t,{'Example.crk':`module Example export (Public)
  module Internal export (Secret, supply)
    service Secret do read : Int -> Int end
    provider supply : Secret do read(x) = x end
  end
  module Public export (items_view)
    owns table items : Text
    publishes view items_view
    contract Internal.Secret with Internal.Secret = Internal.supply
  end
end`})
  const report = card()
  assert.doesNotMatch(JSON.stringify(report),/Internal|Secret|supply/)
  const view = report.cards[1].facts.interface[0]
  assert.deepEqual(view.methods,[{name:'read',type:'Int -> Maybe(Text)',needs:['Database'],given:[],fails:[]}])
})

test('a bounded re-export reports the original resolved types and its own grant',t=>{
  const {card,root,write} = fixture(t,{
    'Api.crk':'module Api export (send needs Clock)\nimport Service (send)',
    'Service.crk':`module Service export (Value, send needs (Clock, Console))
type Value = { hidden: Int }
send : (Value, do () -> Int) -> Int needs Clock
send(v, work) = work()`
  })
  const result = card('Api','--project',root)
  assert.deepEqual(result.cards[0].facts.interface,[{
    name:'send',kind:'function',type:'(Service.Value, do () -> Int) -> Int',
    needs:['Clock'],given:[],fails:[],bound:['Clock']
  }])
  write('Api.crk','module Api export (send needs ())\nimport Service (send)')
  const issue = card('Service').diagnostics[0]
  assert.equal(issue.code,'CAPABILITY_EXCEEDED')
  assert.match(issue.suggestion,/bound/)
})

test('high fan-in retains the warning without publishing a private child name',t=>{
  const clients = Array.from({length:5},(_,i)=>`  module Client${i} export ()
    uses Hidden.Core
  end`).join('\n')
  const {card,run} = fixture(t,{'Hidden.crk':`module Hidden export ()
  module Core export ()
  end
${clients}
end`})
  const result = card()
  assert.equal(result.status,0)
  assert.deepEqual(result.warnings.map(w=>w.code),['CATCHALL_WARNING'])
  assert.doesNotMatch(JSON.stringify(result)+run('card').stderr,/Hidden\.Core|Client/)
  assert.match(run('check').stderr,/Hidden\.Core/)
})

test('a dependency from outside the source directory can be read by its resolved name',t=>{
  const {card} = fixture(t,{'App.crk':'module App export ()\nimport Money'})
  const result = card('Money')
  assert.equal(result.status,0)
  assert.equal(result.cards[0].module,'Money')
  assert.deepEqual(result.cards[0].facts.data.types.find(t=>t.name==='Money'),{name:'Money',visibility:'opaque'})
  assert.doesNotMatch(JSON.stringify(result.cards[0].facts),/minor/)
})

test('a headerless Main is private, as are descendants of a private child',t=>{
  const {run,card,write} = fixture(t,{'Scratch.crk':`owns table hidden
test "internal check" do expect true end`})
  assert.deepEqual(card().cards,[])
  assert.doesNotMatch(run('card').stdout,/Main|hidden|internal check/)
  write('Public.crk',`module Public export ()
  module Internal export (Child)
    module Child export ()
      test "internal check" do expect true end
    end
  end
end`)
  assert.deepEqual(card().cards.map(c=>c.module),['Public'])
  for (const name of ['Main','Public.Internal','Public.Internal.Child']) {
    const result = card(name)
    assert.equal(result.status,1)
    assert.equal(result.diagnostics[0].code,'MODULE_NOT_FOUND')
    assert.equal(result.cards,undefined)
    assert.doesNotMatch(JSON.stringify(result),/hidden|internal check/)
  }
})

test('an explicitly named Main is public',t=>{
  const {card} = fixture(t,{'Main.crk':'module Main export ()'})
  assert.deepEqual(card('Main').cards.map(c=>c.module),['Main'])
})

test('required capabilities cover public signatures including methods and providers',t=>{
  const {card,run} = fixture(t,{'App.crk':`module App export (Wire, Send, supply, items_view)
service Wire do
  go : Int -> Int
  next : () -> Int
end
interface Send(a) do send : a -> Int end
provider supply : Wire needs Clock do
  go(x) = x
  next() = Clock.now()
end
owns table items
publishes view items_view
service Private do other : Int -> Int end`})
  const {facts} = card('App').cards[0]
  assert.deepEqual(facts.interface.find(e=>e.name==='Wire').methods.map(m=>m.needs),[['App.Wire'],['App.Wire']])
  assert.deepEqual(facts.interface.find(e=>e.name==='Send').methods[0].needs,[])
  assert.deepEqual(facts.interface.find(e=>e.name==='supply').needs,['Clock'])
  assert.deepEqual(facts.capabilities,{required:['App.Wire','Clock','Database'],granted:[]})
  assert.match(run('card').stdout,/required App\.Wire, Clock, Database/)
})

test('cards include resolved qualifiers and owners while masking private dependencies',t=>{
  const {card,run} = fixture(t,{'App.crk':`module App export (A, B)
  module B export (y, Inner)
    y : Int
    y = 42
    module Inner export (z)
      z : Int
      z = 0
    end
  end
  module Secret export (value)
    value : Int
    value = 1
  end
  module A export (x)
    x : Int
    x = B.y + B.Inner.z + Secret.value
  end
end`})
  const result = card('App.A'), human = run('card','App.A')
  assert.deepEqual(result.cards[0].facts.dependencies,
    {imports:[],uses:[],nested:[],implicit:['(private)','App.B','App.B.Inner']})
  assert.match(human.stdout,/implicit \(private\), App\.B, App\.B\.Inner/)
  assert.doesNotMatch(JSON.stringify(result)+human.stdout,/Secret/)
})

test('a nested reference records its parent qualifier and private imports stay anonymous',t=>{
  const {card} = fixture(t,{'App.crk':`module App export (Client, Parent)
  module Parent export (Child)
    module Child export (T)
      type T = { value: Int }
    end
  end
  module Internal export ()
  end
  module Client export (identity)
    uses App.Internal
    import App.Internal
    identity : Parent.Child.T -> Parent.Child.T
    identity(x) = x
  end
end`})
  assert.deepEqual(card('App.Client').cards[0].facts.dependencies,{
    imports:['(private)'],uses:['(private)'],nested:[],implicit:['App.Parent','App.Parent.Child']
  })
})

test('card repairs distinguish representation exports from imports and check the repaired source',t=>{
  const bare = 'module App export (V)\nopaque type V = { hidden: Int }'
  const {write,card,run} = fixture(t,{'App.crk':bare})
  for (const [file,source,repair] of [
    ['App.crk',bare,/export (?:the bare type )?V\b/i],
    ['Client.crk','module Client export ()\nimport App (V)',/import (?:the bare type )?V\b/i]
  ]) {
    write(file,source.replace('(V)','(V(..))'))
    const result = card()
    assert.equal(result.status,1)
    assert.match(result.diagnostics[0].suggestion,repair)
    assert.match(run('card').stderr,repair)
    write(file,source)
    assert.equal(card().status,0)
  }
})

test('card boundary repairs match the failing declaration',t=>{
  const {write,card} = fixture(t,{'App.crk':'module App export ()'})
  for (const [source,repair] of [
    ['module App export ()\nowns table items\npublishes view items_view',/items_view.*export|export.*items_view/i],
    ['module App export (v)\npublishes view v from missing',/local table.*missing/i],
    ['module App export (Wire needs Clock)\nservice Wire do go : Int -> Int end',/needs.*value|remove.*needs/i],
    ['module App export (Missing)',/declare.*Missing|remove.*Missing/i],
    ['module Review export ()',/file.*header|rename.*file/i]
  ]) {
    write('App.crk',source)
    assert.match(card().diagnostics[0].suggestion,repair)
  }
})

const unknown = [
  ['x : Int\nx = veryDistantName',/Declare veryDistantName .*qualified name/,'x : Int','veryDistantName : Int\nveryDistantName = 1\nx : Int'],
  ['x : Int\nx = Nope.value',/qualifier.*exported value.*Nope\.value\./,'Nope.value','1'],
  ['service Counter do get : () -> Int end\nx : () -> Int needs Counter\nx() = Counter.farAwayThing()',
    /declared method.*Counter\.farAwayThing\./,'farAwayThing','get'],
  ['type R = { x: Int }\nf : R -> Int\nf(r) = r.distant',/Replace distant with a declared field of this record or remove it\.$/m,'distant','x'],
  ['type R = { x: Int }\nf : () -> R\nf() = { distant: 1 }',/Replace distant with a declared field of this record or remove it\.$/m,'distant','x']
]

test('card names the repair for an unknown name or field',t=>{
  const {write,card,run} = fixture(t,{'App.crk':'module App export ()'})
  for (const [body,repair,before,after] of unknown) {
    const source = 'module App export ()\n'+body
    write('App.crk',source)
    const result = card()
    assert.equal(result.status,1)
    assert.match(result.diagnostics[0].code,/^UNKNOWN_(NAME|FIELD)$/)
    assert.match(result.diagnostics[0].suggestion,repair)
    assert.match(run('card').stderr,repair)
    write('App.crk',source.replace(before,after))
    assert.equal(card().status,0,body)
  }
})

test('card keeps nearby spellings ahead of its own repairs',t=>{
  const {write,card} = fixture(t,{'App.crk':'module App export ()'})
  for (const body of ['total : Int\ntotal = 1\nx : Int\nx = totl','type R = { total: Int }\nf : R -> Int\nf(r) = r.totl']) {
    write('App.crk','module App export ()\n'+body)
    assert.equal(card().diagnostics[0].suggestion,'Check the spelling. Nearby names include total.')
  }
})

test('only card adds repairs for unknown names and fields',t=>{
  const {root,write} = fixture(t,{'App.crk':'module App export ()'})
  for (const [body] of unknown) {
    write('App.crk','module App export ()\n'+body)
    const result = spawnSync(process.execPath,[cork,'check',join(root,'src/App.crk'),'--suggest','--json'],{cwd:root,encoding:'utf8'})
    assert.equal(JSON.parse(result.stdout).diagnostics[0].suggestion,undefined)
  }
})

test('a field repair does not list the fields of a hidden record',t=>{
  const {write,card,run} = fixture(t,{'App.crk':'module App export ()\nimport Lib','Lib.crk':'module Lib export ()'})
  for (const [entry,type] of [['Token','opaque type'],['Token','type'],['','type']]) {
    write('Lib.crk','module Lib export ('+entry+')\n'+type+' Token = { privateNonce: Int }\n'+
      'create : () -> Token\ncreate() = { missingAmount: 1 }')
    const result = card('App')
    assert.equal(result.diagnostics[0].code,'UNKNOWN_FIELD')
    assert.match(result.diagnostics[0].suggestion,/Replace missingAmount with a declared field/)
    assert.doesNotMatch(result.diagnostics[0].suggestion+run('card','App').stderr,/privateNonce/)
  }
})

test('repairs survive a note about a hidden Prelude name and name an extra field',t=>{
  const {write,card} = fixture(t,{'App.crk':'module App export ()'})
  const shadow = value=>'type R = { count: Int }\ntotal : Int\ntotal = 1\n'+
    'f : (Int -> Int, R) -> Int\nf(count,r) = '+value
  for (const [body,code,repair] of [
    [shadow('count(totl)'),'UNKNOWN_NAME',/^Check the spelling\. Nearby names include total\.$/],
    [shadow('count(veryDistantName)'),'UNKNOWN_NAME',/^Declare veryDistantName in scope /],
    [shadow('count(count(veryDistantName))'),'UNKNOWN_NAME',/^Declare veryDistantName in scope /],
    [shadow('count(Distant.method(1))'),'UNKNOWN_NAME',/ in place of Distant\.method\.$/],
    [shadow('count(r.absentAmount)'),'UNKNOWN_FIELD',/^Replace absentAmount with .* or remove it\.$/],
    ['type R = { count: Int }\nf : R -> R\nf(r) = { r | count: 1, distant: 2 }','UNKNOWN_FIELD',
      /^Replace distant with .* or remove it\.$/]
  ]) {
    write('App.crk','module App export ()\n'+body)
    const [issue] = card('App').diagnostics
    assert.equal(issue.code,code,body)
    assert.match(issue.suggestion,repair)
  }
  write('App.crk','module App export ()\ntype R = { count: Int }\nf : R -> R\nf(r) = { r | count: 1 }')
  assert.deepEqual(card('App').diagnostics ?? [],[])
})
