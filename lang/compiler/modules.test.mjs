import test from 'node:test'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { findImport, load } from '../checker/modules.mjs'
import { build } from './build.mjs'
import { cli } from './cli.mjs'
import { verify } from '../verify/runner.mjs'

function project(t,files = {}) {
  const dir = mkdtempSync(join(tmpdir(),'crk-modules-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const write = (name,text) => {
    const path = join(dir,name+'.crk')
    mkdirSync(dirname(path),{recursive:true})
    writeFileSync(path,text)
    return path
  }
  for (const [name,text] of Object.entries(files)) write(name,text)
  return {dir,write,check:source => check(source,{filename:join(dir,'input.crk'),tree:true}),
    run:async source => (await import(pathToFileURL(build(write('input',source)).path))).main()}
}

test('nested module records preserve source items, declarations and graph order',t => {
  const source = `module Billing export (Refunds)
  module Refunds export (total)
    total : () -> Int
    total() = 42
  end
  total : () -> Int
  total() = 42
end
`
  const p = project(t,{'Billing':source})
  const file = p.write('Billing',source)
  const graph = load(source,{filename:file})
  const billing = graph.order.find(m => m.name === 'Billing')
  const refunds = graph.order.find(m => m.name === 'Billing.Refunds')
  assert.deepEqual(graph.order.map(m => m.name),['Billing','Billing.Refunds'])
  assert.equal(graph.root,billing)
  assert.equal(billing.parent,null)
  assert.equal(refunds.parent,billing)
  assert.equal(refunds.shortName,'Refunds')
  assert.equal(refunds.visible,true)
  assert.deepEqual(billing.items.map(d => d.kind),['module','sig','eq'])
  assert.deepEqual(billing.decls.map(d => d.kind),['sig','eq'])
  assert.deepEqual(refunds.items.map(d => d.kind),['sig','eq'])
  assert.deepEqual(refunds.decls.map(d => d.kind),['sig','eq'])
  assert.deepEqual(graph.items.map(d => d.kind),['module','sig','eq','sig','eq'])
  assert.equal(graph.items[0],billing.header)
  assert.equal(findImport(file,'Billing.Refunds',[],() => true),file)
})

test('a headerless Main file can contain a private nested module',t => {
  const source = `main : () -> Int
main() = Inner.rate()
module Inner export (rate)
  rate : () -> Int
  rate() = 7
end
`
  const p = project(t,{})
  check(source,{filename:join(p.dir,'Main.crk')})
})

test('nested module import cycles report dotted module names',t => {
  const billing = `module Billing export (Refunds)
  module Refunds export (check)
    import Orders
    check : () -> Bool
    check() = Orders.ready()
  end
end
`
  const orders = `module Orders export (ready)
  import Billing.Refunds
  ready : () -> Bool
  ready() = Billing.Refunds.check()
end
`
  const p = project(t,{'Billing':billing,'Orders':orders})
  const file = p.write('Billing',billing)
  assert.throws(() => load(billing,{filename:file,paths:[p.dir]}),
    /import cycle Billing\.Refunds -> Orders -> Billing\.Refunds/)
})

test('flat module loading keeps dependency order and declaration-only graph items',t => {
  const source = 'module A export (x)\nimport B\nx : Int\nx = B.y\n'
  const p = project(t,{'A':source,'B':'module B export (y)\ny : Int\ny = 1\n'})
  const graph = load(source,{filename:p.write('A',source)})
  assert.deepEqual(graph.order.map(m => m.name),['B','A'])
  assert.deepEqual(graph.items.map(d => d.kind),['module','sig','eq','sig','eq'])
  assert.equal(graph.root.items.some(d => d.kind === 'import'),true)
})

test('cross-file header diagnostics keep the declaring module file',t => {
  const a = 'module A export (x)\nimport B\nx : Int\nx = B.y\n'
  const b = 'module B export (y)\nimport Missing\ny : Int\ny = 1\n'
  const p = project(t,{'A':a,'B':b})
  assert.throws(() => check(a,{filename:join(p.dir,'A.crk'),paths:[p.dir]}), e => {
    assert.equal(e.file,join(p.dir,'B.crk'))
    assert.equal(e.source,b)
    assert.match(e.message,/cannot find module Missing/)
    return true
  })
  const consumer = 'module Consumer export (value)\nuses Listed\nimport Unlisted\nvalue : Int\nvalue = Unlisted.answer\n'
  const entry = 'module Entry export (n)\nimport Consumer\nn : Int\nn = Consumer.value\n'
  const q = project(t,{
    'Entry':entry,
    'Consumer':consumer,
    'Listed':'module Listed export (value)\nvalue : Int\nvalue = 1\n',
    'Unlisted':'module Unlisted export (answer)\nanswer : Int\nanswer = 42\n',
  })
  assert.throws(() => check(entry,{filename:join(q.dir,'Entry.crk'),paths:[q.dir]}), e => {
    assert.equal(e.file,join(q.dir,'Consumer.crk'))
    assert.equal(e.source,consumer)
    assert.match(e.message,/undeclared dependency Unlisted \(uses: Listed\)/)
    return true
  })
})

test('private nested modules work inside their parent and siblings but not outside',t => {
  const billing = `module Billing export (Refunds)
  module Internal export (rate)
    rate : Int
    rate = 10
  end
  module Refunds export (total)
    total : () -> Int
    total() = Internal.rate
  end
end
`
  const p = project(t,{'Billing':billing})
  const path = p.write('Billing',billing)
  check(billing,{filename:path,paths:[p.dir]})
  for (const source of [
    'import Billing.Internal\nx : Int\nx = Billing.Internal.rate',
    'uses Billing.Internal\nx : Int\nx = Billing.Internal.rate',
  ]) assert.throws(() => p.check(source),/cannot import private module Billing\.Internal \(owner Billing exports \(Refunds\)\)/)
})

const privateBilling = `module Billing export ()
  module Internal export (rate)
    rate : Int
    rate = 1
  end
end
`
const nestedBilling = `module Billing export (Payments)
  module Payments export (other)
    other : Int
    other = 2
    module Internal export (rate)
      rate : Int
      rate = 1
    end
  end
end
`

for (const [header,source,owner,exports] of [
  ['import Billing (Internal)',privateBilling,'Billing',''],
  ['import Billing (Internal, other)',privateBilling.replace('export ()','export (other)\n  other : Int\n  other = 2'),'Billing','other'],
  ['import Billing.Internal',privateBilling,'Billing',''],
  ['import Billing.Internal (rate)',privateBilling,'Billing',''],
  ['uses Billing.Internal',privateBilling,'Billing',''],
  ['import Billing.Payments (other, Internal)',nestedBilling,'Billing.Payments','other'],
  ['import Billing.Payments.Internal (rate)',nestedBilling,'Billing.Payments','other'],
  ['uses Billing.Payments.Internal',nestedBilling,'Billing.Payments','other'],
  ['import Billing (Missing)',privateBilling],
]) test('module import diagnostics for '+header,async t => {
  const p = project(t,{Billing:source})
  const file = p.write('Client',`module Client export ()\n${header}\n`)
  const message = owner
    ? `cannot import private module ${owner}.Internal (owner ${owner} exports (${exports}))`
    : 'unknown or private name Missing'
  const human = [], json = []
  assert.equal(await cli(['check',file],{log:assert.fail,error:s=>human.push(s)}),1)
  assert.equal(await cli(['check',file,'--suggest','--json'],{log:s=>json.push(s),error:assert.fail}),1)
  const [issue] = JSON.parse(json[0]).diagnostics
  assert.deepEqual([human[0],issue.message],[file+':2:1: '+message,message])
  assert.deepEqual([issue.file,issue.line,issue.column],[file,2,1])
})

test('module import diagnostics allow public children and same-named exported interfaces',t => {
  const p = project(t,{Billing:privateBilling.replace('export ()','export (Internal)')})
  p.check('import Billing (Internal)\nx : Int\nx = Internal.rate\n')
  p.write('Billing',privateBilling.replace('export ()','export (Internal)\n  interface Internal(a) do fee : a -> Int end'))
  p.check('import Billing (Internal)\n')
})

test('uses validates imports, keeps unqualified names import-only and resolves qualified modules',t => {
  const p = project(t,{
    'Listed':'module Listed export (value)\nvalue : Int\nvalue = 1\n',
    'Unlisted':'module Unlisted export (answer)\nanswer : Int\nanswer = 42\n',
    'Billing':`module Billing export (Refunds)
  module Refunds export (check)
    check : () -> Bool
    check() = true
  end
end
`,
    'Nested':`module Nested export (B)
  module B export (x)
    x : Int
    x = 7
  end
end
`,
  })
  const invalid = 'module Consumer export (answer)\n  uses Listed\n  import Unlisted\n  answer : Int\n  answer = Unlisted.answer\nend\n'
  const invalidPath = p.write('Consumer',invalid)
  assert.throws(() => check(invalid,{filename:invalidPath,paths:[p.dir]}),
    /undeclared dependency Unlisted \(uses: Listed\)/)

  const allowed = `module Allowed export (answer)
  uses Listed
  import Listed
  answer : Int
  answer = Listed.value
end
`
  check(allowed,{filename:p.write('Allowed',allowed),paths:[p.dir]})

  const listed = `module ListedImport export (answer)
  uses Listed
  import Listed (value)
  answer : Int
  answer = value
end
`
  assert.throws(() => check(listed,{filename:p.write('ListedImport',listed),paths:[p.dir]}),
    /declared dependency Listed must be imported behind a qualifier/)

  const unqualified = `module Bare export (answer)
  uses Listed
  answer : Int
  answer = value
end
`
  assert.throws(() => check(unqualified,{filename:p.write('Bare',unqualified),paths:[p.dir]}),/unknown name value/)

  const qualified = `module Qualified export (ready, x, ok)
  uses Billing.Refunds
  uses Nested
  import Nested
  ready : () -> Bool
  ready() = Billing.Refunds.check()
  x : Int
  x = Nested.B.x
  ok : Bool
  ok = ready()
end
`
  check(qualified,{filename:p.write('Qualified',qualified),paths:[p.dir]})
})

test('nested module cycles through uses report the dotted cycle',t => {
  const billing = `module Billing export (Refunds)
  module Refunds export (check)
    import Orders
    check : () -> Bool
    check() = Orders.ready()
  end
end
`
  const orders = `module Orders export (ready)
  uses Billing.Refunds
  ready : () -> Bool
  ready() = Billing.Refunds.check()
end
`
  const p = project(t,{'Billing':billing,'Orders':orders})
  const path = p.write('Billing',billing)
  assert.throws(() => check(billing,{filename:path,paths:[p.dir]}),
    /import cycle Billing\.Refunds -> Orders -> Billing\.Refunds/)
})

const charge = `module Charge export (rate)
rate : () -> Int
rate() = 42
`

test('a listed import and a nested module cannot split the Charge qualifier',t => {
  const billing = `module Billing export (pay)
import Charge (rate)
  module Charge export (rate)
    rate : () -> Int
    rate() = 0
  end
pay : () -> Int
pay() = rate() + Charge.rate()
`
  const p = project(t,{Charge:charge})
  const filename = p.write('Billing',billing)
  assert.throws(() => check(billing,{filename}),/ambiguous qualifier Charge/)
  assert.throws(() => build(filename),/ambiguous qualifier Charge/)
})

test('qualifier conflicts with siblings are diagnosed even before use',t => {
  const p = project(t,{Charge:charge,Other:`module Other export (Charge)
  module Charge export ()
  end
`})
  for (const header of ['import Charge','uses Charge','import Other (Charge)']) {
    const billing = `module Billing export ()
  module Payments export ()
    ${header}
  end
  module Charge export ()
  end
`
    assert.throws(() => check(billing,{filename:join(p.dir,'Billing.crk')}),/ambiguous qualifier Charge/)
  }
})

test('a type and a nested module cannot both declare Charge in the same scope',t => {
  const p = project(t)
  const billing = `module Billing export (Charge, pay)
  module Charge export (rate)
    rate : () -> Int
    rate() = 42
  end
  pay : () -> Int
  pay() = Charge.rate()
end
`
  p.write('Billing',billing)
  const consumer = 'import Billing.Charge\nmain : () -> Int\nmain() = Billing.Charge.rate()'
  p.check(consumer)
  for (const entry of ['Charge, pay','Charge(..), pay','pay']) {
    const source = billing.replace('Charge, pay',entry).replace('  pay :','  type Charge do Token end\n  pay :')
    const filename = p.write('Billing',source)
    assert.throws(() => check(source,{filename}),/name collision Charge/)
    assert.throws(() => p.check(consumer),/name collision Charge/)
    assert.throws(() => build(filename),/name collision Charge/)
  }
})

test('listed types and modules collide in either order and with local declarations',t => {
  const p = project(t,{
    Billing:'module Billing export (Charge)\n  module Charge export ()\n  end\n',
    Types:'module Types export (Charge)\ntype Charge do Token end\n',
  })
  for (const source of [
    'import Billing (Charge)\nimport Types (Charge)',
    'import Types (Charge)\nimport Billing (Charge)',
    'import Billing (Charge)\ntype Charge do Token end',
    'import Types (Charge)\nmodule Charge export ()\nend',
  ]) assert.throws(() => p.check(source+'\n'),/name collision Charge/)
})

test('Prelude is reserved in a top-level header and an imported module file',t => {
  const source = 'module Prelude export ()\n'
  const p = project(t)
  const filename = p.write('Prelude',source)
  assert.throws(() => check(source),/reserved module name Prelude/)
  assert.throws(() => check(source,{filename}),/reserved module name Prelude/)
  assert.throws(() => p.check('import Prelude\n'),/reserved module name Prelude/)
})

test('a private nested Prelude is rejected before resolving Prelude.Clock',() => {
  const source = `module Billing export (read)
  module Prelude export ()
  end
  read : () -> Int needs Prelude.Clock
  read() = Prelude.Clock.now()
end
`
  assert.throws(() => check(source),/2:3: reserved module name Prelude/)
  check(source.replace('module Prelude','module Helpers'))
})

test('a listed nested Prelude cannot supply types or values',t => {
  const p = project(t,{Billing:`module Billing export (Prelude)
  module Prelude export (Amount, amount, Int, token)
    type Amount do Price end
    amount : () -> Amount
    amount() = Price
    type Int do Token end
    token : () -> Int
    token() = Token
  end
end
`})
  const source = `import Billing (Prelude)
price : () -> Prelude.Amount
price() = Prelude.amount()
token : () -> Prelude.Int
token() = Prelude.token()
main : () -> Bool
main() = do
  _ = price()
  _ = token()
  Prelude.abs(-1) == 1
end
`
  assert.throws(() => p.check(source),/reserved module name Prelude/)
})

test('Prelude is reserved inside a headerless file',t => {
  const p = project(t)
  assert.throws(() => p.check(`main : () -> Int
main() = Prelude.abs(Prelude.rate())
module Prelude export (rate)
  rate : () -> Int
  rate() = -7
end
`),/reserved module name Prelude/)
})

test('each Charge.rate call emits exactly the symbol resolved in its own scope',async t => {
  const p = project(t,{Charge:charge})
  const built = build(p.write('Billing',`module Billing export (pay, Payments)
import Charge (rate)
  module Payments export (pay)
    module Charge export (rate)
      rate : () -> Int
      rate() = 0
    end
    pay : () -> Int
    pay() = Charge.rate()
  end
pay : () -> Int
pay() = Charge.rate()
`))
  for (const [name,origin,result] of [
    ['Billing','Charge.rate',42n],
    ['Billing.Payments','Billing.Payments.Charge.rate',0n],
  ]) {
    const file = join(dirname(built.path),name+'.js')
    const equation = built.tree.find(d => d.kind === 'eq' && built.display(d.id) === name+'.pay')
    const target = equation.body.callee
    assert.equal(target.ref,origin)
    const calls = [...readFileSync(file,'utf8').matchAll(/R\.call\(\$g\["([^"]+)"\]/g)]
    assert.deepEqual(calls.map(match => match[1]),[target.id])
    assert.equal((await import(pathToFileURL(file))).pay(),result)
  }
})

test('a local service method uses the checked provider even with Charge.crk present',t => {
  const p = project(t,{Charge:charge})
  const built = build(p.write('Billing',`module Billing export (Payments)
  module Payments export (Charge, pay)
    service Charge do
      charge : Int -> Int
    end
    pay : Int -> Int needs Charge
    pay(x) = Charge.charge(x)
  end
`))
  const target = built.tree.find(d => d.kind === 'eq').body.callee
  assert.equal(target.ref,'Billing.Payments.Charge.charge')
  assert.equal(target.providerMethod,true)
  const js = readFileSync(join(dirname(built.path),'Billing.Payments.js'),'utf8')
  assert.ok(js.includes('R.call($env.providers.get("'+target.id+'")'))
})

test('nested module calls retain qualified origins in checked trees',t => {
  const source = `module Billing export (Refunds, run)
  module Refunds export (check)
    check : () -> Bool
    check() = true
  end
  run : () -> Bool
  run() = Refunds.check()
end
`
  const p = project(t,{'Billing':source})
  const report = check(source,{filename:p.write('Billing',source),paths:[p.dir],tree:true,graph:true})
  const refs = []
  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (node.kind === 'ref') refs.push(node)
    for (const value of Object.values(node)) visit(value)
  }
  visit(report.tree)
  const call = refs.find(node => node.id.includes('check'))
  assert.ok(call)
  assert.equal(call.ref,'Billing.Refunds.check')
})

test('nested modules build and run both from their root and through a cross-file import',async t => {
  const billing = `module Billing export (Refunds, main)
  module Refunds export (check)
    check : () -> Bool
    check() = true
  end
  main : () -> Bool
  main() = Refunds.check()
end
`
  const p = project(t,{'Billing':billing})
  const billingPath = p.write('Billing',billing)
  const built = build(billingPath)
  const billingModule = await import(pathToFileURL(built.path).href)
  assert.equal(await billingModule.main(),true)
  assert.match(readFileSync(built.path,'utf8'),/Billing\.Refunds\.js/)
  assert.equal(built.sources.filter(([,text]) => text === billing).length,1)

  const source = `import Billing.Refunds
main : () -> Bool
main() = Billing.Refunds.check()
`
  assert.equal(await p.run(source),true)
})

test('sibling modules are emitted and installed from a parent and through a dotted import',async t => {
  const billing = `module Billing export (Invoices, Refunds, main)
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
`
  const p = project(t,{'Billing':billing})
  const built = build(p.write('Billing',billing))
  const api = await import(pathToFileURL(built.path).href)
  assert.equal(await api.main(),5n)

  const direct = `import Billing.Refunds
main : () -> Int
main() = Billing.Refunds.total()
`
  assert.equal(await p.run(direct),5n)
})

test('a public sibling cannot re-export a private nested module',t => {
  const billing = `module Billing export (Refunds)
  module Internal export (rate)
    rate : Int
    rate = 10
  end
  module Refunds export (Internal)
    check : () -> Int
    check() = Internal.rate
  end
end
`
  const p = project(t,{'Billing':billing})
  assert.throws(() => check(billing,{filename:p.write('Billing',billing),paths:[p.dir]}),
    /cannot re-export private module Billing\.Internal/)
})

test('uses remains available as a flat program identifier',async t => {
  const p = project(t,{})
  const source = `uses : Int
uses = 42
main : () -> Int
main() = uses
`
  assert.equal(await p.run(source),42n)
})

test('a flat module can expose its own type constructors beside a same-named import',async t => {
  const p = project(t,{'T':'module T export (x)\nx : Int\nx = 1\n'})
  const source = `module X export (T(..), main)
import T
type T do A end
main : () -> Int
main() = T.x
`
  const file = p.write('X',source)
  check(source,{filename:file,paths:[p.dir]})
  const api = await import(pathToFileURL(build(file).path).href)
  assert.equal(await api.main(),1n)
})

test('qualified names accept longer uppercase chains for modules, types and constructors',async t => {
  const billing = `module Billing export (Refunds, main)
  module Refunds export (Nested, main)
    module Nested export (Deep, Thing(..), read)
      module Deep export (value)
        value : Int
        value = 9
      end
      type Thing do C(Int) end
      read : Thing -> Int
      read(C(n)) = n
    end
    main : () -> Int
    main() = Nested.read(Nested.C(Nested.Deep.value))
  end
  main : () -> Int
  main() = Refunds.Nested.read(Refunds.Nested.C(Refunds.Nested.Deep.value))
end
`
  const p = project(t,{'Billing':billing})
  const api = await import(pathToFileURL(build(p.write('Billing',billing)).path).href)
  assert.equal(await api.main(),9n)
})

test('an exposed constructor cannot grant access to a same-named nested record',t => {
  const p = project(t,{Billing:`module Billing export (Payments)
  module Payments export (Secret, Tag(..), make, read)
    opaque type Secret = { amount: Int }
    type Tag do Secret end
    make : Int -> Secret
    make(n) = { amount: n }
    read : Secret -> Int
    read(x) = x.amount
  end
end
`})
  const header = 'import Billing.Payments\n'
  p.check(header+`tag : () -> Billing.Payments.Tag
tag() = Billing.Payments.Secret
amount : () -> Int
amount() = Billing.Payments.read(Billing.Payments.make(42))
`)
  for (const body of [
    'forge : () -> Billing.Payments.Secret\nforge() = { amount: 42 }',
    'read : Billing.Payments.Secret -> Int\nread(x) = x.amount',
    'read : Billing.Payments.Secret -> Int\nread({ amount: n }) = n',
    'edit : Billing.Payments.Secret -> Billing.Payments.Secret\nedit(x) = { x | amount: 42 }',
  ]) assert.throws(() => p.check(header+body),/hidden record Billing\.Payments\.Secret/,body)
})

test('listed constructors do not expose fields of a bare record export',t => {
  const p = project(t,{Types:`module Types export (Box, Tag(..))
type Box = { n: Int }
type Tag do Box end
`})
  const header = 'import Types (Box, Tag(..))\n'
  p.check(header+'tag : Tag\ntag = Box')
  assert.throws(() => p.check(header+'x : Box\nx = { n: 1 }'),/hidden record Types\.Box/)
})

test('parents and siblings can read nested record fields exposed with (..)',async t => {
  const billing = `module Billing export (Refunds, main)
  module Internal export (T(..), make)
    type T = { n: Int }
    make : Int -> T
    make(n) = { n: n }
  end
  module Refunds export (read)
    read : () -> Int
    read() = Internal.make(1).n
  end
  main : () -> Int
  main() = Refunds.read()
end
`
  const p = project(t,{'Billing':billing})
  const api = await import(pathToFileURL(build(p.write('Billing',billing)).path).href)
  assert.equal(await api.main(),1n)
})

test('cycle detection is independent of entry point for check and build',t => {
  const falseCycle = project(t,{
    'A':'module A export (x)\nimport B.C\nx : Int\nx = B.C.y\n',
    'B':`module B export (C)
  import A
  module C export (y)
    y : Int
    y = 1
  end
end
`,
  })
  for (const entry of ['A','B']) {
    const file = falseCycle.write(entry,readFileSync(join(falseCycle.dir,entry+'.crk'),'utf8'))
    check(readFileSync(file,'utf8'),{filename:file,paths:[falseCycle.dir]})
    build(file)
  }

  const cycle = project(t,{
    'A2':'module A2 export (x)\nimport B2\nx : Int\nx = B2.C.y\n',
    'B2':`module B2 export (C)
  module C export (y)
    import A2
    y : Int
    y = A2.x
  end
end
`,
  })
  for (const entry of ['A2','B2']) {
    const file = cycle.write(entry,readFileSync(join(cycle.dir,entry+'.crk'),'utf8'))
    assert.throws(() => check(readFileSync(file,'utf8'),{filename:file,paths:[cycle.dir]}),
      /import cycle A2 -> B2 -> B2\.C -> A2/)
    assert.throws(() => build(file),/import cycle A2 -> B2 -> B2\.C -> A2/)
  }
})

test('verify keys checks by declaration and ignores uninstalled parent tests',async t => {
  const billingSource = `module Billing export (Refunds)
  test "parent" do expect 1 == 2 end
  module Refunds export (total)
    test "child" do expect 2 == 2 end
    total : () -> Int
    total() = 2
  end
end
`
  const p = project(t,{'Billing':billingSource})
  const billing = await verify(join(p.dir,'Billing.crk'),{cases:2})
  const named = billing.checks.filter(c => ['parent','child'].includes(c.name))
  assert.deepEqual(named.map(c => [c.name,c.status]),[['parent','Failed'],['child','Passed']])

  p.write('Main',`import Billing.Refunds
main : () -> Int
main() = Billing.Refunds.total()
`)
  const direct = await verify(join(p.dir,'Main.crk'),{cases:2})
  const directNamed = direct.checks.filter(c => ['parent','child'].includes(c.name))
  assert.deepEqual(directNamed.map(c => [c.name,c.status]),[['child','Passed']])
})

test('nested module errors keep their tags and diagnostic details',async t => {
  const source = `module Billing export (Refunds, run)
  module Refunds export (PaymentFailed, check)
    error PaymentFailed(Text)
    check : Int -> Int fails PaymentFailed
    check(n) = if n > 0 then n else fail PaymentFailed("no")
  end
  run : () -> Int fails Refunds.PaymentFailed
  run() = Refunds.check(-1)
end
`
  const p = project(t,{'Billing':source})
  const file = p.write('Billing',source)
  const {path} = build(file)
  const api = await import(pathToFileURL(path))
  assert.deepEqual(await api.run(),{tag:'Err',args:[{tag:'PaymentFailed',args:['no']}]})
  const types = readFileSync(join(p.dir,'out/Billing.d.ts'),'utf8')
  assert.match(types,/readonly tag: "PaymentFailed"/)
  assert.doesNotMatch(types,/readonly tag: "Refunds"/)

  const broken = source.replace('check(n) = if n > 0 then n else fail PaymentFailed("no")',
    'check(n) = if n > 0 then n else fail PaymentFailed("no")\n    broken : () -> Int\n    broken() = fail PaymentFailed("no")')
    .replace('module Refunds export (PaymentFailed, check)','module Refunds export (PaymentFailed, check, broken)')
  assert.throws(() => check(broken,{filename:file,paths:[p.dir]}), e => {
    assert.match(e.message,/omits fails/)
    assert.equal(e.details?.actual,'PaymentFailed')
    return true
  })
})

test('nested module calls report a shadowed prelude name',t => {
  const source = `module Billing export (Refunds)
  module Refunds export (count, use)
    count : Int -> Int
    count(n) = n
    use : () -> Int
    use() = count([1], x -> true)
  end
end
`
  const p = project(t,{'Billing':source})
  assert.throws(() => check(source,{filename:join(p.dir,'Billing.crk'),paths:[p.dir]}),/hides Prelude\.count/)
})

test('interop and explore hide exports of a private child and its descendants',async t => {
  const file = project(t).write('Billing',`module Billing export (Refunds)
  module Internal export (rate, Price(..), Detail)
    rate : Int
    rate = 10
    type Price = { cents: Int }
    module Detail export (amount)
      amount : () -> Int
      amount() = 1
    end
  end
  module Refunds export (total)
    total : () -> Int
    total() = Internal.rate
  end
end
`)
  async function report(command) {
    const lines = []
    assert.equal(await cli([command,file,'--json'],{log:s => lines.push(s),error:assert.fail}),0)
    return JSON.parse(lines.join('\n'))
  }
  const interop = await report('interop')
  const names = interop.modules.flatMap(m =>
    [...m.functions,...m.providers,...m.codecs].map(d => m.name+'.'+d.name))
  assert.deepEqual(names,['Billing.Refunds.total'])

  const explore = await report('explore')
  const exports = explore.modules.flatMap(m =>
    [...m.exports,...m.shapes.filter(s => s.exported)].map(d => d.name))
  assert.deepEqual(exports,['Billing.Refunds.total'])
  assert.equal(explore.counts.exports,1)
})

test('interop selects the root adapter and rejects a private child adapter',async t => {
  const p = project(t,{Ledger:'module Ledger export ()\n'})
  const file = p.write('Billing',`module Billing export (Refunds)
  import Ledger
  foreign "host:billing" do
    lookup : Int -> Int needs Js fails JsError, BadData
  end
  module Refunds export ()
  end
  module Internal export ()
    foreign "host:internal" do
      secret : Int -> Int needs Js fails JsError, BadData
    end
  end
end
`)
  const lines = [], errors = []
  const stub = name => cli(['interop',file,'--stub',name],{log:s => lines.push(s),error:s => errors.push(s)})
  assert.equal(await stub('host:billing'),0)
  assert.deepEqual(errors,[])
  const code = lines.join('\n')
  assert.match(code,/Billing\.js/)
  assert.match(code,/"lookup"\(arg0, signal\)/)
  assert.doesNotMatch(code,/secret/)
  assert.equal(await stub('host:internal'),1)
  assert.match(errors.join('\n'),/no foreign declaration for host:internal/)
})

test('nested data constructors keep their names in interop reports',async t => {
  const source = `module Billing export (Refunds)
  module Refunds export (Status(..), read)
    type Status do
      Paid
      Unpaid(Int)
    end
    read : Status -> Int
    read(Paid) = 0
    read(Unpaid(n)) = n
  end
end
`
  const p = project(t,{'Billing':source})
  let report
  assert.equal(await cli(['interop',p.write('Billing',source),'--json'],{log:s=>{report=JSON.parse(s)},error:assert.fail}),0)
  const refunds = report.modules.find(m => m.name === 'Billing.Refunds')
  assert.deepEqual(refunds.codecs.find(c => c.name === 'Status').constructors,['Paid','Unpaid'])
})

test('nested foreign declarations bind callbacks by method name',async t => {
  const source = `module Billing export (Refunds, main)
  module Refunds export (call)
    foreign "host:api" do
      read : Int -> Int needs Js fails JsError, BadData
      write : Int -> Int needs Js fails JsError, BadData
    end
    call : Int -> Int needs Js fails JsError, BadData
    call(n) = read(n)
  end
  main : Int -> Int needs Js fails JsError, BadData
  main(n) = Refunds.call(n)
end
`
  const p = project(t,{'Billing':source})
  const {path} = build(p.write('Billing',source))
  const runtime = await import(pathToFileURL(join(p.dir,'out/crk_runtime.js')).href)
  const api = await import(pathToFileURL(path))
  const app = await api.start({Js:runtime.real_js})
  t.after(()=>app.stop())
  const view = app.withHost({api:{read:async n=>n+1n,write:async n=>n}})
  assert.equal(runtime.unwrap(await view.main(1n)),2n)
})

test('Samples 2, 3 and 6 form one checked project and Orders runs with its dependency',async () => {
  const programs = [...readFileSync(new URL('../SAMPLES.md',import.meta.url),'utf8')
    .matchAll(/~~~crk\n([\s\S]*?)~~~/g)].map(m => m[1])
  const path = name => fileURLToPath(new URL('../examples/shop/'+name+'.crk',import.meta.url))
  for (const [i,name] of [[2,'Shopping'],[3,'Orders'],[6,'StripeAdapter']]) {
    assert.equal(readFileSync(path(name),'utf8'),programs[i])
    assert.equal(check(programs[i],{filename:path(name)}).tests.length,{2:1,3:5,6:6}[i])
    assert.equal(await cli(['roundtrip',path(name)],{log(){},error:assert.fail}),0)
  }
  const r = await verify(path('Orders'),{cases:10})
  assert.equal(r.ok,true)
  assert.equal(r.checks.filter(c => c.status === 'Passed').length,5)
  assert.throws(() => build(path('StripeAdapter')),/stripe.js.*create_charge/)
})

test('qualified references, named exports, separate modules and ordered paths',async t => {
  const {dir,write} = project(t,{
    'lib/Numbers':`module Numbers export (N(..), unwrap, answer)
type N do N(Int) end
unwrap : N -> Int
unwrap(N(n)) = n
hidden : Int
hidden = 42
answer : N
answer = N(hidden)`,
    'other/Numbers':'module Numbers export ()'
  })
  const file = write('Start',`module Start export (main)
import Numbers
main : () -> Int
main() = Numbers.unwrap(Numbers.answer)`)
  const args = ['--path',join(dir,'lib'),'--path',join(dir,'other'),file]
  const log = []
  assert.equal(await cli(['run',...args],{log:x=>log.push(x),error:assert.fail}),0)
  assert.deepEqual(log,['42'])
  const result = build(file,{paths:[join(dir,'lib')]})
  assert.match(readFileSync(result.path,'utf8'),/from ".\/Numbers.js"/)
  const dep = await import(pathToFileURL(join(dir,'out/Numbers.js')))
  assert.equal(dep.hidden,undefined)
  assert.equal(dep.unwrap({tag:'N',args:[4]}),4n)
  assert.match(readFileSync(join(dir,'out/Numbers.d.ts'),'utf8'),/readonly tag: "N"/)
})

test('explicit lists, private names and hidden representations',t => {
  const p = project(t,{A:`module A export (T, R, make, get)
type T do Secret(Int) end
type R = { n: Int }
make : Int -> T
make(n) = Secret(n)
get : () -> R
get() = { n: 1 }
hidden : Int
hidden = 42`})
  for (const body of [
    'import A (T(..))','import A (hidden)','import A\nx : Int\nx = A.hidden',
    'import A\nx : A.T\nx = make(1)','import A\nx : A.T\nx = A.Secret(1)',
    'import A\nx : Int\nx = A.get().n','import A\nx : A.R\nx = { n: 1 }',
    'import A\nf : A.R -> Int\nf({ n: k }) = k',
    'import A (make)\nf : Int -> Int\nf(make) = make'
  ]) assert.throws(() => p.check(body),SyntaxError,body)
  p.check('import A (make, T)\nx : T\nx = make(1)')
})

test('reject malformed headers, cycles, private signature types and collisions',t => {
  const p = project(t,{A:'module A export (x)\nx : Int\nx = 2',B:'module B export (x)\nx : Int\nx = 3',
    C:'module C export ()\nimport D',D:'module D export ()\nimport C',Wrong:'module Other export ()'})
  for (const s of ['import A (x)\nimport B (x)','import A (x)\nx : Int\nx = 9',
    'import A\nservice A do f : () -> Int end','import Wrong','import C','import Missing',
    'x : Int\nx = 1\nimport A','import A\nmodule Bad export ()'])
    assert.throws(() => p.check(s),SyntaxError,s)
  assert.throws(() => check('module A export (x)\ntype T do T end\nx : T\nx = T'),/private type/)
  assert.throws(() => check('module A export (T(..))\nopaque type T do T end'),/hidden/)
})

test('a diamond shares one module and preserves distinct same-spelling errors',async t => {
  const p = project(t,{Base:'module Base export (k)\nk : Int\nk = 21\ntest "once" do expect k == 21 end',
    A:'module A export (Oops, f)\nimport Base\nerror Oops\nf : () -> Int fails Oops\nf() = Base.k',
    B:'module B export (Oops, f)\nimport Base\nerror Oops\nf : () -> Int fails Oops\nf() = Base.k'})
  const source = `import A
import B
main : () -> Int fails A.Oops, B.Oops
main() = A.f() + B.f()`
  assert.throws(() => p.check(source.replace(', B.Oops','')),/omits fails/)
  assert.equal((await p.run(source)).args[0],42n)
  const r = await verify(p.write('input',source),{cases:3})
  assert.equal(r.checks.filter(c => c.name === 'once').length,1)
})

test('qualified service calls and imported providers use the same identity',async t => {
  const p = project(t,{Api:`module Api export (Reader, fixed)
service Reader do read : () -> Int end
provider fixed : Reader do read() = 42 end`})
  assert.equal(await p.run(`import Api
fetch : () -> Int needs Api.Reader
fetch() = Api.Reader.read()
main : () -> Int
main() = with Api.Reader = Api.fixed do fetch() end`),42n)
})

test('a local can shadow a prelude operation without hiding its qualifier',async t => {
  const p = project(t)
  assert.equal(await p.run(`f : Int -> Int
f(count) = count + Prelude.count([1,2], x -> x > 1)
main : () -> Int
main() = f(41)`),42n)
})

test('interface operations and laws cross module boundaries, orphan implementations do not',async t => {
  const p = project(t,{Ops:`module Ops export (Flip)
interface Flip(a) do
  flip : a -> a
  law "twice" for x: a do expect flip(flip(x)) == x end
end`,Data:`module Data export (Bit(..))
import Ops
type Bit do
  Yes
  No
end
implement Ops.Flip(Bit) do
  flip(Yes) = No
  flip(No) = Yes
end`})
  const source = `import Ops (Flip)
import Data (Bit(..))
main : () -> Bool
main() = flip(Yes) == No`
  assert.equal(await p.run(source),true)
  const report = await verify(p.write('input',source),{cases:4})
  assert.equal(report.checks.find(c => c.name.endsWith('twice')).status,'Exhaustive')
  assert.throws(() => p.check(source+'\nimplement Flip(Bit) do flip(x) = x end'),/must own/)
})

test('short and qualified error tags depend on the declared union at each boundary',async t => {
  const p = project(t,{A:'module A export (Oops)\nerror Oops',B:'module B export (Oops)\nerror Oops'})
  const file = p.write('Entry',`module Entry export (wide, narrow, echo)
import A
import B
wide : () -> Int fails A.Oops, B.Oops
wide() = fail B.Oops
narrow : () -> Int fails B.Oops
narrow() = fail B.Oops
echo : List(Errors(A.Oops, B.Oops)) -> List(Errors(A.Oops, B.Oops))
echo(xs) = xs`)
  const {path} = build(file)
  const api = await import(pathToFileURL(path))
  assert.equal(api.wide().args[0].tag,'B.Oops')
  assert.equal(api.narrow().args[0].tag,'Oops')
  const row = [{tag:'A.Oops',args:[]},{tag:'B.Oops',args:[]}]
  assert.deepEqual(api.echo(row),row)
  assert.throws(() => api.echo([{tag:'Oops',args:[]}]),TypeError)
  assert.match(readFileSync(join(p.dir,'out/Entry.d.ts'),'utf8'),/readonly tag: "A.Oops"/)
})

test('replay tracks dependency edits and mutation preserves the import search path',async t => {
  const p = project(t,{'lib/A':'module A export (n)\nn : Int\nn = 2'})
  const file = p.write('input',`import A
add : Int -> Int
add(x) = x + A.n
test "answer" do expect add(40) == 42 end`)
  const options = {paths:[join(p.dir,'lib')],cases:4}
  const { mutate } = await import('../verify/mutate.mjs')
  const result = await mutate(file,options)
  assert.ok(result.checks.some(c => c.status === 'Killed'))
  p.write('lib/A','module A export (n)\nn : Int\nn = 1')
  const {replay} = (await verify(file,options)).checks[0]
  assert.ok(replay)
  assert.equal((await verify(file,{replay})).checks[0].status,'Failed')
  p.write('lib/A','module A export (n)\nn : Int\nn = 0')
  await assert.rejects(verify(file,{replay}),/revision mismatch/)
})

test('a duplicate physical module name is rejected across import directories',t => {
  const p = project(t,{'a/Left':'module Left export ()\nimport Shared','b/Right':'module Right export ()\nimport Shared',
    'a/Shared':'module Shared export ()','b/Shared':'module Shared export ()'})
  assert.throws(() => check('import Left\nimport Right',{filename:join(p.dir,'input.crk'),
    paths:['a','b'].map(s => join(p.dir,s))}),/duplicate module Shared/)
})

test('a shadowed prelude function has a diagnostic and remains explicitly callable',async t => {
  const p = project(t,{Local:'module Local export (count)\ncount : Int -> Int\ncount(n) = n'})
  const header = 'import Local (count)\nmain : () -> Int\nmain() = '
  assert.throws(() => p.check(header+'count([1], x -> true)'),/hides Prelude.count/)
  assert.equal(await p.run(header+'count(41) + Prelude.count([1], x -> true)'),42n)
})

test('contract laws for one service run against their own provider',async t => {
  const source = `module Contracts export (Counter, bad, good)
service Counter do
  read : () -> Int
  law "reads one" for flag: Bool do
    expect Counter.read() == 1
  end
end
provider bad : Counter do
  read() = 2
end
provider good : Counter do
  read() = 1
end
contract Counter with Counter = bad
contract Counter with Counter = good
`
  const p = project(t,{'Contracts':source})
  const report = await verify(p.write('Contracts',source),{cases:2})
  assert.deepEqual(report.checks.filter(c => c.name.startsWith('Counter[')).map(c => [c.name,c.status]),
    [['Counter[bad] reads one','Failed'],['Counter[good] reads one','Exhaustive']])
})

test('sibling nested module cycles fail check with a source location',t => {
  const billing = `module Billing export (A, B)
module A export (f)
  f : () -> Int
  f() = B.g()
end
module B export (g)
  g : () -> Int
  g() = A.f()
end
`
  const p = project(t,{'Billing':billing})
  assert.throws(() => check(billing,{filename:p.write('Billing',billing),paths:[p.dir]}), e => {
    assert.match(e.message,/^[0-9]+:[0-9]+: import cycle Billing\.A -> Billing\.B -> Billing\.A/)
    assert.ok(Number.isInteger(e.offset))
    return true
  })
})

test('a type export is not a module re-export when it shares an import name',t => {
  const p = project(t,{
    'T':'module T export (x)\nx : Int\nx = 1\n',
  })
  const x = `module X export (T(..), main)
import T
type T do A end
main : () -> Int
main() = T.x
`
  p.write('X',x)
  const y = `module Y export (main)
import T
import X (T(..))
main : () -> Int
main() = T.x
`
  check(y,{filename:p.write('Y',y),paths:[p.dir]})
})

test('with resolves a dotted provider and its service through the same import',async t => {
  const p = project(t,{Billing:`module Billing export (Payments)
  module Payments export (Charge, fixed)
    service Charge do read : () -> Int end
    provider fixed : Charge do read() = 42 end
  end
end
`})
  const source = `uses Billing.Payments
import Billing.Payments
main : () -> Int
main() = with Billing.Payments.Charge = Billing.Payments.fixed do
  Billing.Payments.Charge.read()
end
`
  assert.equal(await p.run(source),42n)
  assert.throws(() => p.check(source.replace('Payments.fixed','Payments.hidden')),/unknown or private value Billing\.Payments\.hidden/)
})

test('nested service paths of any depth resolve behind uses',t => {
  const billing = `module Billing export (Payments)
  module Payments export (Gateway)
    module Gateway export (Charge)
      service Charge do
        read : () -> Int
      end
      provider fixed : Charge do
        read() = 42
      end
    end
  end
end
`
  const consumer = `module Consumer export (main)
uses Billing.Payments
main : () -> Int needs Billing.Payments.Gateway.Charge
main() = Billing.Payments.Gateway.Charge.read()
`
  const p = project(t,{'Billing':billing})
  check(consumer,{filename:p.write('Consumer',consumer),paths:[p.dir]})
})

test('private nested modules keep their public wrappers internal',async t => {
  const billing = `module Billing export (Refunds, main)
  module Internal export (rate)
    rate : Int -> Int
    rate(x) = x + 1
  end
  module Refunds export (total)
    total : () -> Int
    total() = Internal.rate(1)
  end
  main : () -> Int
  main() = Refunds.total()
end
`
  const p = project(t,{'Billing':billing})
  const built = build(p.write('Billing',billing))
  const internalJs = readFileSync(join(p.dir,'out/Billing.Internal.js'),'utf8')
  const internalTypes = readFileSync(join(p.dir,'out/Billing.Internal.d.ts'),'utf8')
  assert.doesNotMatch(internalJs,/export \{ \$export_rate/)
  assert.doesNotMatch(internalTypes,/as rate/)
  const api = await import(pathToFileURL(join(p.dir,'out/Billing.Internal.js')).href)
  assert.equal(api.rate,undefined)
  assert.equal(await (await import(pathToFileURL(built.path).href)).main(),2n)
})

test('exported signatures cannot expose a private nested type',t => {
  const billing = `module Billing export (leak)
  module Internal export (T(..))
    type T do Secret end
  end
  leak : () -> Internal.T
  leak() = Internal.Secret
end
`
  const p = project(t,{'Billing':billing})
  assert.throws(() => check(billing,{filename:p.write('Billing',billing),paths:[p.dir]}),
    /public signature mentions private type Internal\.T/)
})

test('private modules can share private sibling types internally',async t => {
  const billing = `module Billing export (Refunds, main)
  module Money export (T(..), make)
    type T = { amount: Int }
    make : Int -> T
    make(n) = { amount: n }
  end
  module Payments export (apply)
    apply : () -> Money.T
    apply() = Money.make(7)
  end
  module Refunds export (total)
    total : () -> Int
    total() = Payments.apply().amount
  end
  main : () -> Int
  main() = Refunds.total()
end
`
  const p = project(t,{'Billing':billing})
  const file = p.write('Billing',billing)
  check(billing,{filename:file,paths:[p.dir]})
  const api = await import(pathToFileURL(build(file).path).href)
  assert.equal(await api.main(),7n)
})

test('shared check identities are stable across unrelated import graphs',t => {
  const p = project(t,{
    'Shared':`module Shared export (value)
test "shared" do expect true end
value : () -> Int
value() = 1
`,
    'Left':'module Left export ()\nimport Shared\nimport UnusedA\n',
    'Right':'module Right export ()\nimport Shared\nimport UnusedB\n',
    'UnusedA':'module UnusedA export ()',
    'UnusedB':'module UnusedB export ()',
  })
  const left = load(readFileSync(join(p.dir,'Left.crk'),'utf8'),{filename:join(p.dir,'Left.crk'),paths:[p.dir]})
  const right = load(readFileSync(join(p.dir,'Right.crk'),'utf8'),{filename:join(p.dir,'Right.crk'),paths:[p.dir]})
  const shared = graph => graph.order.find(m => m.name === 'Shared').decls.find(d => d.kind === 'test')
  assert.equal(shared(left).checkIndex,shared(right).checkIndex)
})

test('nested record visibility does not depend on sibling declaration order',async t => {
  const billing = `module Billing export (Refunds, Internal, main)
  module Refunds export (read)
    read : () -> Int
    read() = Internal.make(1).n
  end
  module Internal export (T(..), make)
    type T = { n: Int }
    make : Int -> T
    make(n) = { n: n }
  end
  main : () -> Int
  main() = Refunds.read()
end
`
  const p = project(t,{'Billing':billing})
  const file = p.write('Billing',billing)
  check(billing,{filename:file,paths:[p.dir]})
  const api = await import(pathToFileURL(build(file).path).href)
  assert.equal(await api.main(),1n)
})

test('an exported interface keeps a same-named import local',t => {
  const p = project(t,{
    Flip:`module Flip export (value)
value : Int
value = 1
`,
    Ops:`module Ops export (Flip)
import Flip
interface Flip(a) do
  flip : a -> a
end
`,
  })
  const consumer = `module Consumer export (value)
import Flip
import Ops (Flip)
value : Int
value = Flip.value
`
  check(consumer,{filename:p.write('Consumer',consumer)})
})

test('nested service supplies accept full names and only unambiguous short names',async t => {
  const p = project(t)
  build(p.write('Billing',`module Billing export (Payments, Refunds, pay, refund)
  module Payments export (Charge, fixed, pay)
    service Charge do
      charge : Int -> Int
    end
    provider fixed : Charge do
      charge(x) = x
    end
    pay : Int -> Int needs Charge
    pay(x) = Charge.charge(x)
  end
  module Refunds export (Charge, fixed)
    service Charge do
      charge : Int -> Int
    end
    provider fixed : Charge do
      charge(x) = 0 - x
    end
  end
  pay : Int -> Int needs Payments.Charge
  pay(x) = Payments.pay(x)
  refund : Int -> Int needs Refunds.Charge
  refund(x) = Refunds.Charge.charge(x)
end
`))
  const {start,fixed} = await import(pathToFileURL(join(p.dir,'out/Billing.Payments.js')))
  for (const key of ['Charge','Billing.Payments.Charge']) {
    const app = await start({[key]:fixed})
    try { assert.deepEqual(await app.pay(2),{tag:'Ok',args:[2n]}) }
    finally { await app.stop() }
  }
  await assert.rejects(start({'Payments.Charge':fixed}),/missing Billing.Payments.Charge, not needed Payments.Charge/)
  const {start:both} = await import(pathToFileURL(join(p.dir,'out/Billing.js')))
  const {fixed:refunds} = await import(pathToFileURL(join(p.dir,'out/Billing.Refunds.js')))
  const ambiguous = /ambiguous service key Charge.*Billing\.Payments\.Charge.*Billing\.Refunds\.Charge/
  await assert.rejects(both({'Billing.Payments.Charge':fixed,Charge:refunds}),ambiguous)
  await assert.rejects(both({Charge:fixed,'Billing.Refunds.Charge':refunds}),ambiguous)
  await assert.rejects(both({Charge:fixed}),error => {
    assert.match(error.message,ambiguous)
    assert.match(error.message,/missing Billing\.Refunds\.Charge/)
    return true
  })
  const app = await both({'Billing.Payments.Charge':fixed,'Billing.Refunds.Charge':refunds})
  try {
    assert.deepEqual(await app.pay(2),{tag:'Ok',args:[2n]})
    assert.deepEqual(await app.refund(2),{tag:'Ok',args:[-2n]})
  } finally { await app.stop() }
  if (process.env.CRK_TSC) {
    writeFileSync(join(p.dir,'client.mts'),`import { start, fixed } from "./out/Billing.Payments.js"
import { start as both } from "./out/Billing.js"
import { fixed as refunds } from "./out/Billing.Refunds.js"
start({Charge: fixed})
// @ts-expect-error The required service cannot be omitted.
start({})
// @ts-expect-error A partial path is invalid even alongside a valid key.
start({Charge: fixed, "Payments.Charge": fixed})
start({"Billing.Payments.Charge": fixed})
both({"Billing.Payments.Charge": fixed, "Billing.Refunds.Charge": refunds})
// @ts-expect-error A shared short name cannot cover both services.
both({Charge: fixed})
// @ts-expect-error Both full keys are required.
both({"Billing.Payments.Charge": fixed})
// @ts-expect-error A shared short name cannot replace either full key.
both({"Billing.Payments.Charge": fixed, Charge: refunds})
// @ts-expect-error The runtime rejects partial module paths.
start({"Payments.Charge": fixed})
`)
    execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext','client.mts'],
      {cwd:p.dir,stdio:'inherit'})
  }
  const single = readFileSync(join(p.dir,'out/Billing.Payments.d.ts'),'utf8')
  const pair = readFileSync(join(p.dir,'out/Billing.d.ts'),'utf8')
  assert.ok(single.includes('$Supply<"Billing.Payments.Charge" | '))
  assert.ok(pair.includes('$Supply<"Billing.Payments.Charge" | "Billing.Refunds.Charge" | '))
  for (const types of [single,pair]) {
    assert.ok(types.includes('K extends Keys ? K :'))
    assert.ok(types.includes('$ServiceName<K> extends $ServiceName<Exclude<S, K>> ? K : $ServiceName<K>'))
    assert.ok(types.includes('[K in S as $Key<S, K, Keys>]'))
  }
})

test('flat callers use the owner for a hidden record even beside a public constructor',t => {
  const p = project(t,{Billing:`module Billing export (Secret, Tag(..), make)
opaque type Secret = { amount: Int }
type Tag do Secret end
make : Int -> Secret
make(n) = { amount: n }
`})
  const header = 'import Billing\n'
  p.check(header+'value : () -> Billing.Secret\nvalue() = Billing.make(42)')
  for (const body of [
    'value : () -> Billing.Secret\nvalue() = { amount: 42 }',
    'read : Billing.Secret -> Int\nread(x) = x.amount',
  ]) assert.throws(() => p.check(header+body),/hidden record Billing\.Secret/)
})

test('flat services sharing a short key require both qualified keys at startup',async t => {
  const service = name => `module ${name} export (Charge, fixed)
service Charge do
  charge : Int -> Int
end
provider fixed : Charge do
  charge(x) = x
end
`
  const p = project(t,{A:service('A'),B:service('B')})
  const {start} = await import(pathToFileURL(build(p.write('Both',`module Both export (a, b)
import A
import B
a : Int -> Int needs A.Charge
a(x) = A.Charge.charge(x)
b : Int -> Int needs B.Charge
b(x) = B.Charge.charge(x)
`)).path))
  const {fixed:a} = await import(pathToFileURL(join(p.dir,'out/A.js')))
  const {fixed:b} = await import(pathToFileURL(join(p.dir,'out/B.js')))
  await assert.rejects(start({'A.Charge':a,Charge:b}),/ambiguous service key Charge/)
  await assert.rejects(start({Charge:a,'B.Charge':b}),/ambiguous service key Charge/)
  const app = await start({'A.Charge':a,'B.Charge':b})
  try {
    assert.deepEqual(await app.b(42),{tag:'Ok',args:[42n]})
  } finally { await app.stop() }
})
