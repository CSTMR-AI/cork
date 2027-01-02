import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { checkedFormat } from '../checker/format.mjs'
import { printChecked } from '../checker/print.mjs'
import { verify } from '../verify/runner.mjs'
import { build } from './build.mjs'
import { cli } from './cli.mjs'

function fixture(t,files) {
  const dir = mkdtempSync(join(tmpdir(),'cork-capabilities-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for (const [name,source] of Object.entries(files)) writeFileSync(join(dir,name+'.crk'),source)
  return join(dir,'Payments.crk')
}

function exceeded(source,message,filename) {
  assert.throws(()=>check(source,{filename}),e=>{
    assert.equal(e.details?.code,'CAPABILITY_EXCEEDED',e.message)
    assert.match(e.message,message)
    return true
  })
}

const approval = `module Approval export (ApprovedRefund, approve, amount)
import Money
opaque type ApprovedRefund(c) = { id: Int, value: Money.Money(c) }
approve : (Int, Money.Money(c)) -> ApprovedRefund(c)
approve(id, value) = { id: id, value: value }
amount : ApprovedRefund(c) -> Int
amount(refund) = Money.amount(refund.value)
`
const payments = `module Payments export (pay needs PaymentGateway, PaymentGateway, fake_gateway, run needs PaymentGateway)
import Approval
import Money
service PaymentGateway do send : Int -> Int end
provider fake_gateway : PaymentGateway do send(n) = n end
pay : Approval.ApprovedRefund(c) -> Int needs PaymentGateway
pay(refund) = PaymentGateway.send(Approval.amount(refund))
run : () -> Int needs PaymentGateway fails Money.InvalidRate
run() = do
  fx = Money.rate(Money.AUD, Money.NZD, 108, 100)
  approved = Approval.approve(1, Money.convert(Money.of(Money.AUD, 500), fx))
  pay(approved)
end

test "pay approved NZD only" with PaymentGateway = fake_gateway do
  expect run() == 540
end
`

test('approved refunds cross a narrow gateway with a Cork fake and a JS application supply',async t=>{
  const filename = fixture(t,{Approval:approval,Payments:payments})
  const result = await verify(filename,{cases:10})
  assert.ok(result.ok)
  assert.ok(result.checks.some(c=>c.status === 'Passed' && c.name === 'pay approved NZD only'))
  const {start,fake_gateway} = await import(pathToFileURL(build(filename).path))
  const app = await start({PaymentGateway:fake_gateway})
  t.after(()=>app.stop())
  assert.deepEqual(await app.run(),{tag:'Ok',args:[540n]})
  assert.throws(()=>check(payments.replace('pay(approved)','pay(500)'),{filename}),/ApprovedRefund.*Int/)
})

test('export bounds reject declared, inferred, transitive, transaction and view Database access',t=>{
  const filename = fixture(t,{Store:`module Store export (history)
owns table refunds
publishes view history from refunds`})
  const header = `module Payments export (pay needs PaymentGateway, PaymentGateway)
import Store
service PaymentGateway do send : Int -> Unit end
owns table refunds
transaction record(refunds)
`
  for (const [needs,body] of [
    ['needs Database','()'],
    ['','refunds.write(1, 2)'],
    ['needs Database','transaction record do () end'],
    ['','do _ = Store.history.read(1)\n  () end'],
    ['needs Database','helper()'],
    ['','helper()'],
  ]) exceeded(header+`helper : () -> Unit needs Database
helper() = refunds.write(1, 2)
pay : () -> Unit ${needs}
pay() = ${body}`,/Export pay requires Database, .*\(PaymentGateway\)/,filename)
})

test('empty and multiple bounds check each service and preserve ordinary signature checking',()=>{
  const source = `module Payments export (pay needs (A, B, A), other needs (), A, B, C)
service A do send : () -> Unit end
service B do send : () -> Unit end
service C do send : () -> Unit end
pay : () -> Unit needs A, B
pay() = do
  A.send()
  B.send()
end
other : () -> Unit
other() = ()
`
  check(source)
  exceeded(source.replace('B.send()', 'C.send()'),/pay requires C, .*\(A, B\)/)
  exceeded(source.replace('other() = ()','other() = A.send()'),/other requires A, .*\(none\)/)
  assert.throws(()=>check(source.replace('Unit needs A, B','Unit needs A')),/omits needs .*B/)
  check(source.replace('(A, B, A)','(Database, Clock, Random, B, A)'))
  for (const name of ['Int','Unknown','Card'])
    assert.throws(()=>check(source.replace('(A, B, A)',name)+'type Card do Card end'),/service/)
  assert.throws(()=>check(source.replace('A, B, C)','A needs B, B, C)')),/needs.*value/)
})

test('qualified grants resolve in the exporting scope and survive both printers and tools',async t=>{
  const source = `module Payments export (pay needs Billing.Writer, other needs ())
import Billing (Writer)
pay : Int -> Int needs Writer
pay(n) = Billing.Writer.send(n)
other : Int
other = 1
`
  const filename = fixture(t,{Payments:source,Billing:'module Billing export (Writer)\nservice Writer do send : Int -> Int end'})
  const result = check(source,{filename,tree:true})
  for (const printed of [checkedFormat(source),printChecked(result.tree)]) {
    assert.match(printed,/pay needs Billing\.Writer, other needs \(\)/)
    check(printed,{filename})
  }
  for (const command of ['explore','interop']) {
    let report
    assert.equal(await cli([command,filename,'--json'],{log:s=>report=JSON.parse(s),error:assert.fail}),0)
    const mod = report.modules.find(m=>m.name === 'Payments')
    const sig = command === 'explore' ? mod.exports.find(e=>e.name === 'Payments.pay') :
      mod.functions.find(f=>f.name === 'pay').signature
    assert.deepEqual(sig.capabilities,['Billing.Writer'])
    assert.deepEqual(sig.needs,['Billing.Writer'])
  }
})

test('a narrower re-export of a nested function checks its resolved signature',t=>{
  const filename = fixture(t,{Billing:`module Billing export (Inner)
  module Inner export (pay)
    pay : () -> Unit needs Clock
    pay() = Clock.wait(seconds(1))
  end
end`})
  const source = `module Payments export (pay needs ())
import Billing.Inner (pay)
`
  exceeded(source,/pay requires Clock, .*\(none\)/,filename)
  check(source.replace('needs ()','needs Clock'),{filename})
})

test('a parent re-exports a bounded child function through its own JS wrapper',async t=>{
  const source = `module Payments export (pay needs ())
  import Payments.Inner (pay)
  module Inner export (pay)
    pay : Int -> Int
    pay(n) = n + 1
  end
end`
  const filename = fixture(t,{Payments:source})
  const mod = await import(pathToFileURL(build(filename).path))
  assert.equal(mod.pay(4),5n)
  exceeded(source.replace('Int -> Int','Int -> Int needs Clock'),/pay requires Clock/,filename)
})

test('an omitted effect in a private helper still identifies the bounded export',()=>{
  const source = `module Payments export (pay needs ())
owns table refunds
lookup : Int -> Maybe(Int)
lookup(id) = refunds.read(id)
forward : Int -> Maybe(Int)
forward(id) = lookup(id)
pay : Int -> Maybe(Int)
pay(id) = forward(id)`
  exceeded(source,/pay requires Database, .*\(none\)/)
  assert.throws(()=>check(source.replace('needs ()','needs Database')),/lookup omits needs Database/)
})

test('local supplies discharge service needs and retain provider dependencies',()=>{
  const source = `module Payments export (pay needs ())
service Writer do write : () -> Unit end
provider fake : Writer do write() = () end
send : () -> Unit needs Writer
send() = Writer.write()
pay : () -> Unit
pay() = with Writer = fake do send() end`
  check(source)
  exceeded(source.replace('fake : Writer','fake : Writer needs Clock'),/pay requires Clock/)
})

test('a service named Database cannot grant access to built-in table storage',()=>{
  const source = `module Payments export (pay needs Database)
service Database do write : () -> Unit end
owns table refunds
pay : () -> Unit needs Database
pay() = refunds.write(1, 2)`
  exceeded(source,/pay requires Prelude.Database, .*\(Database\)/)
})

test('a bound cannot publish a private nested service through a signature',()=>{
  assert.throws(()=>check(`module Payments export (pay needs Internal.Gateway)
  module Internal export (Gateway)
    service Gateway do write : () -> Unit end
  end
  pay : () -> Unit needs Internal.Gateway
  pay() = Internal.Gateway.write()
end`),/public signature mentions private service Internal.Gateway/)
})

const nested = (grant,signature,body,declarations,member) => `module Payments export (pay${grant})
  import Payments.Inner (pay)
  module Inner export (${member}, pay)
    ${declarations}
    pay : ${signature}
    pay${body}
  end
end`

test('a private service cannot appear on an export grant even when unused',t=>{
  const filename = fixture(t,{Payments:''})
  const source = nested(' needs Inner.Gateway','() -> Unit','() = ()',
    'service Gateway do send : () -> Unit end','Gateway')
  assert.throws(()=>check(source,{filename}),/public signature mentions private service Inner.Gateway/)
  check(source.replace('(pay needs','(Inner, pay needs'),{filename})
})

for (const [space,member,signature,body,declaration] of [
  ['service','Gateway','() -> Unit needs Gateway','() = Gateway.send()','service Gateway do send : () -> Unit end'],
  ['type','Receipt','Receipt -> Receipt','(x) = x','type Receipt = { value: Int }'],
  ['type','Denied','() -> Unit fails Denied','() = fail Denied','error Denied'],
  ['interface','Label','a -> Text given Label(a)','(x) = label(x)','interface Label(a) do label : a -> Text end']
]) test('re-exports check private '+member+' against the exporting module',t=>{
  const filename = fixture(t,{Payments:''})
  const grant = space === 'service' ? ' needs Inner.Gateway' : ' needs ()'
  const source = nested(grant,signature,body,declaration,member)
  check(source.replace('(pay needs','(Inner, pay needs'),{filename})
  assert.throws(()=>check(source,{filename}),new RegExp('public signature mentions private '+space+' Inner[.]'+member))
  // Unbounded listed imports already fail during header binding on develop.
  assert.throws(()=>check(source.replace(grant,''),{filename}),/unknown or private name pay/)
  if (space === 'service')
    assert.throws(()=>check(source.replace(grant,' needs ()'),{filename}),/public signature mentions private service/)
})

const supplied = `module App export (pay needs ())
owns table refunds
service Gateway do send : () -> Unit end
provider fake : Gateway do
  send() = refunds.write(1, 2)
end
pay : () -> Unit
pay() = with Gateway = fake do Gateway.send() end`

test('omitted provider needs reach the bound and remain errors when granted or unbounded',()=>{
  for (const grant of ['', ' needs Database'])
    assert.throws(()=>check(supplied.replace(' needs ()',grant)),e=>
      e.details?.code === 'MISSING_EFFECT' && /send omits needs Database/.test(e.message))
  exceeded(supplied,/pay requires Database, .*\(none\)/)
  exceeded(supplied.replace('fake : Gateway','fake : Gateway needs Database'),/pay requires Database/)
})

test('a private helper called by a provider contributes its inferred needs to callers',()=>{
  const source = supplied.replace('refunds.write(1, 2)','record()')+`
record : () -> Unit
record() = refunds.write(1, 2)`
  exceeded(source,/pay requires Database, .*\(none\)/)
})

test('provider dependencies propagate through local chains and aggregate all methods',()=>{
  const source = supplied.replace('provider fake : Gateway do',`service Store do
  write : () -> Unit
  clear : () -> Unit
end
provider disk : Store do
  write() = ()
  clear() = refunds.write(1, 2)
end
provider fake : Gateway needs Store do`).replace('send() = refunds.write(1, 2)','send() = Store.write()')
    .replace('Gateway = fake','Gateway = fake, Store = disk')
  exceeded(source,/pay requires Database, .*\(none\)/)
  exceeded(source.replace('needs Store',''),/pay requires Database, .*\(none\)/)
  check(source.replace('refunds.write(1, 2)','()'))
})

test('provider state initializer calls contribute omitted needs to bounded callers',()=>{
  const source = supplied.replace('send() = refunds.write(1, 2)',`state : Unit = record()
  send() = ()`)+`
record : () -> Unit
record() = refunds.write(1, 2)`
  for (const grant of ['', ' needs Database'])
    assert.throws(()=>check(source.replace(' needs ()',grant)),e=>
      e.details?.code === 'MISSING_EFFECT' && /record omits needs Database/.test(e.message))
  exceeded(source,/pay requires Database, .*\(none\)/)
  // Initializers run even if the supplied body never calls the service.
  exceeded(source.replace('do Gateway.send() end','do () end'),/pay requires Database, .*\(none\)/)
  check(source.replace('refunds.write(1, 2)','()'))
})

test('run requires Show on the resolved main through bounded re-exports',async t=>{
  const nestedMain = `module Payments export (main needs ())
  import Payments.Inner (main)
  module Inner export (main)
    import Money
    main : () -> Money.Money(Money.AUD)
    main() = Money.of(Money.AUD, 42)
  end
end`
  assert.throws(()=>check(nestedMain,{filename:fixture(t,{Payments:nestedMain}),runnable:true}),
    /no evidence for Show\(Money\.Money/)
  const wallet = `module Wallet export (main)
import Money
main : () -> Money.Rate(Money.AUD, Money.NZD) fails Money.InvalidRate
main() = Money.rate(Money.AUD, Money.NZD, 5, 2)`
  const forward = (name,from)=>`module ${name} export (main needs ())
import ${from} (main)`
  const filename = fixture(t,{Wallet:wallet,App:forward('App','Wallet'),Payments:forward('Payments','App')})
  for (const name of ['Wallet','App','Payments']) {
    const file = join(filename,'..',name+'.crk')
    build(file)
    const output = [], errors = []
    const status = await cli(['run',file],{log:s=>output.push(s),error:s=>errors.push(s)})
    assert.equal(status,2)
    assert.match(errors.join('\n'),/no evidence for Show\(Money\.Rate/)
    assert.deepEqual(output,[])
  }
  writeFileSync(join(filename,'../Wallet.crk'),'module Wallet export (main)\nmain : () -> Int\nmain() = 42')
  const output = []
  assert.equal(await cli(['run',filename],{log:s=>output.push(s),error:assert.fail}),0)
  assert.deepEqual(output,['42'])
})

const viaInterface = `module App export (pay needs ())
owns table refunds
interface Lookup(a) do
  find : a -> Maybe(Int)
end
implement Lookup(Int) do
  find(id) = lookup(id)
end
lookup : Int -> Maybe(Int)
lookup(id) = refunds.read(id)
pay : Int -> Maybe(Int)
pay(id) = find(id)`

function omittedLookup(source) {
  for (const grant of ['', ' needs Database'])
    assert.throws(()=>check(source.replace(' needs ()',grant)),e=>
      e.details?.code === 'MISSING_EFFECT' && /lookup omits needs Database/.test(e.message))
  exceeded(source,/pay requires Database, .*\(none\)/)
  check(source.replace('refunds.read(id)','Some(id)'))
}

test('selected interface implementations propagate direct and transitive needs',()=>{
  omittedLookup(viaInterface)
  const direct = viaInterface.replace('find(id) = lookup(id)','find(id) = refunds.read(id)')
    .replace('lookup(id) = refunds.read(id)','lookup(id) = Some(id)')
  exceeded(direct,/pay requires Database, .*\(none\)/)
  const other = viaInterface.replace('pay(id) = find(id)','pay(id) = find("ok")')+`
implement Lookup(Text) do
  find(text) = None
end`
  assert.throws(()=>check(other),e=>e.details?.code === 'MISSING_EFFECT')
})

test('provider equations propagate through helpers and selected interface methods',()=>{
  const provider = viaInterface.replace('pay(id) = find(id)',`pay(id) = with Store = disk do Store.read(id) end
service Store do read : Int -> Maybe(Int) end
provider disk : Store do read(id) = find(id) end`)
  omittedLookup(provider.replace('read(id) = find(id)','read(id) = lookup(id)'))
  omittedLookup(provider)
})

test('interface dispatch follows inferred types through aliases and constraints',()=>{
  omittedLookup(viaInterface.replace('pay(id) = find(id)',`pay(id) = do
  alias: Int -> Maybe(Int) = find
  alias(id)
end`))
  omittedLookup(viaInterface.replace('pay(id) = find(id)',`pay(id) = fetch(id)
fetch : a -> Maybe(Int) given Lookup(a)
fetch(id) = find(id)`))
})

test('a different operation on the same implementation does not use the omitted service',()=>{
  const source = viaInterface.replace('find :','empty_result : a -> Maybe(Int)\n  find :')
    .replace('find(id) =','empty_result(id) = None\n  find(id) =')
    .replace('pay(id) = find(id)','pay(id) = empty_result(id)')
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
})

test('an unused constraint does not call an implementation',()=>{
  const source = viaInterface.replace('pay(id) = find(id)',`pay(id) = fetch(id)
fetch : a -> Maybe(Int) given Lookup(a)
fetch(id) = None`)
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
})

test('local supplies discharge inferred implementation needs inside a generic helper',()=>{
  const source = viaInterface.replace('owns table refunds',`service Store do read : Int -> Maybe(Int) end
provider disk : Store do read(id) = Some(id) end`)
    .replace('refunds.read(id)','Store.read(id)')
    .replace('pay(id) = find(id)',`pay(id) = fetch(id)
fetch : a -> Maybe(Int) given Lookup(a)
fetch(id) = with Store = disk do find(id) end`)
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
  exceeded(source.replace('with Store = disk do find(id) end','find(id)'),/pay requires Store, .*\(none\)/)
})

test('an implementation can forward a constraint on its type argument',()=>{
  const source = viaInterface.replace('pay(id) = find(id)',`pay(id) = find(Wrapped(id))
type Wrapper(a) do Wrapped(a) end
implement Lookup(Wrapper(a)) given Lookup(a) do
  find(Wrapped(id)) = find(id)
end`)
  omittedLookup(source)
})

const lookup = `interface Lookup(a) do find : a -> Maybe(Int) end
implement Lookup(Int) do
  find(id) = refunds.read(id)
end`
const wrapped = `${lookup}
implement Lookup(Maybe(a)) given Lookup(a) do
  find(None) = None
  find(Some(id)) = find(id)
end
fetch : a -> Maybe(Int) given Lookup(a)
fetch(id) = find(Some(id))`
const ordering = `type Key do Key(Int) end
implement Ord(Key) do
  lte(Key(x), Key(y)) = refunds.read(x) == refunds.read(y)
end`

const routes = `interface Lookup(a) do fetch : a -> Maybe(Int) end
implement Lookup(Int) do fetch(id) = refunds.read(id) end
interface Route(k) do
  route : (k, b) -> Maybe(Int) given Lookup(b)
end
implement Route(Text) do
  route(label, x) = fetch(x)
end
implement Route(Maybe(a)) given Route(a) do
  route(None, x) = None
  route(Some(label), x) = route(label, x)
end`
const applied = `${lookup}
implement Lookup(Text) do find(x) = None end
implement Lookup(Result(a,b)) given Lookup(a) do
  find(Err(_)) = None
  find(Ok(id)) = find(id)
end
fetch : f(a) -> Maybe(Int) given Lookup(f(a)), Lookup(a)
fetch(x) = find(x)`
const resultCall = `do
  x: Result(Int, Text) = Ok(id)
  fetch(x)
end`

for (const [path,definitions,expression,outcome = 'denied',signature = 'Int -> Maybe(Int)',args = 'id'] of [
  ['direct','','refunds.read(id)'],
  ['interface',lookup,'find(id)'],
  ['provider',`service Store do read : Int -> Maybe(Int) end
provider disk : Store do read(id) = refunds.read(id) end`,
    'with Store = disk do Store.read(id) end'],
  ['generic wrapper',wrapped,'fetch(id)'],
  ['higher-kinded pure dispatch',`${routes.replace('refunds.read(id)','Some(id)')}
send : (f(a), b) -> Maybe(Int) given Route(f(a)), Lookup(b), Route(a)
send(key, value) = route(key, value)`, 'send(Some("ok"), id)', 'accepted'],
  ['applied Result constructor',applied,resultCall],
  ['unrelated fixed Result argument',applied.replace('refunds.read(id)','Some(id)')
    .replace('find(x) = None','find(x) = refunds.read(0)'),resultCall,'missing'],
  ['nested method constraints',`${routes}
send : (k, b) -> Maybe(Int) given Route(k), Lookup(b)
send(key, value) = route(key, value)`, 'send(Some("ok"), id)'],
  ['derived Generate',`opaque type Key = { id: Int }
implement Generate(Key) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
type Box = { item: Key }`,`do
  x: Box = generate(seed: 1, size: 1)
  x.item.id
end`,'denied','() -> Int',''],
  ['provider calling a generic helper',`${wrapped}
service Store do read : Int -> Maybe(Int) end
provider disk : Store do read(id) = fetch(id) end`,
    'with Store = disk do Store.read(id) end'],
  ['prelude min',ordering,'match min(Key(id), Key(2)) do Key(n) -> Some(n) end'],
  ['prelude sort',ordering,'Some(length(sort([Key(id), Key(2)])))'],
  ['closure',wrapped,'default_to(first(each([id], x -> fetch(x))), None)'],
  ['higher-order argument',wrapped,'default_to(first(map([id], fetch)), None)'],
  ['nested re-export','','refunds.read(id)']
]) test('export diagnostics follow the inferred service through '+path,t=>{
  const filename = fixture(t,{Payments:''})
  const body = `owns table refunds
${definitions}
pay : ${signature}
pay(${args}) = ${expression}`
  const source = `module Payments export (pay needs ())
` + (path === 'nested re-export' ? `import Payments.Inner (pay)
module Inner export (pay)
${body}
end
end` : body)
  if (outcome === 'accepted') {
    check(source,{filename})
    return
  }
  if (outcome === 'missing')
    assert.throws(()=>check(source,{filename}),e=>e.details?.code === 'MISSING_EFFECT' && /find omits needs Database/.test(e.message))
  else exceeded(source,/Export pay requires Database, .*\(none\)/,filename)
  const granted = source.replace('needs ()','needs Database')
  assert.throws(()=>check(granted,{filename}),e=>{
    assert.equal(e.details?.code,'MISSING_EFFECT',e.message)
    assert.match(e.message,/omits needs Database/)
    return true
  })
  check(source.replaceAll('refunds.read','Some'),{filename})
  if (!definitions) check(granted.replace('Int -> Maybe(Int)','Int -> Maybe(Int) needs Database'),{filename})
})

test('recursive generic calls keep distinct instantiations and ignore unused constraints',()=>{
  const source = `module App export (pay needs ())
owns table refunds
${wrapped}
implement Lookup(Text) do find(text) = None end
loop : (a, Int) -> Maybe(Int) given Lookup(a)
loop(x, n) = if n == 0 then fetch(x) else loop(x, n - 1)
ignore : a -> Maybe(Int) given Lookup(a)
ignore(x) = None
other : Int -> Maybe(Int)
other(id) = loop(id, 1)
pay : Int -> Maybe(Int)
pay(id) = if id == 0 then ignore(id) else loop("ok", 1)`
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
  exceeded(source.replace('loop("ok", 1)','loop(id, 1)'),/Export pay requires Database, .*\(none\)/)
})

test('the full bound includes direct and instantiated effects regardless of omission order',()=>{
  const source = `module App export (pay needs Random)
owns table refunds
${wrapped}
pay : Int -> Maybe(Int)
pay(id) = fetch(Clock.now())`
  exceeded(source,/Export pay requires Clock, Database, .*\(Random\)/)
  exceeded(source.replace('needs Random','needs Database'),/Export pay requires Clock, .*\(Database\)/)
})

test('polymorphic recursion can grow a wrapper without hiding a selected method',()=>{
  const source = `module App export (pay needs ())
owns table refunds
${wrapped.replace('find(None) = None','find(None) = refunds.read(0)').replace('refunds.read(id)','Some(id)')}
loop : (a, Int) -> Maybe(Int) given Lookup(a)
loop(x, n) = if n == 0 then find(x) else loop(Some(x), n - 1)
pay : Int -> Maybe(Int)
pay(id) = loop(id, 2)`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  check(source.replace('refunds.read(0)','None'))
})

test('local supplies inside a wrapper discharge only the supplied operation needs',()=>{
  const source = `module App export (pay needs ())
service Store do read : Int -> Maybe(Int) end
provider disk : Store do read(id) = Some(id) end
${wrapped.replace('refunds.read(id)','Store.read(id)').replace('= find(Some(id))','= with Store = disk do find(Some(id)) end')}
pay : Int -> Maybe(Int)
pay(id) = fetch(id)`
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
  exceeded(source.replace('with Store = disk do find(Some(id)) end','find(Some(id))'),/Export pay requires Store, .*\(none\)/)
})

test('method type parameters are instantiated only for the selected implementation',()=>{
  const source = `module App export (pay needs ())
owns table refunds
${wrapped}
interface Route(k) do
  route : (k, b) -> Maybe(Int) given Lookup(b)
end
implement Route(Text) do route(label, x) = find(x) end
implement Route(Int) do route(n, x) = None end
send : (k, v) -> Maybe(Int) given Route(k), Lookup(v)
send(key, value) = route(key, Some(value))
pay : Int -> Maybe(Int)
pay(id) = send("ok", id)`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  assert.throws(()=>check(source.replace('send("ok", id)','send(0, id)')),e=>e.details?.code === 'MISSING_EFFECT')
  check(source.replace('refunds.read(id)','Some(id)'))
})

test('generic service calls use the supplied provider and the called method’s type arguments',()=>{
  const source = `module App export (pay needs ())
owns table refunds
${wrapped}
implement Lookup(Text) do find(text) = None end
service Store do read : a -> Maybe(Int) given Lookup(a) end
provider disk : Store do read(x) = fetch(x) end
provider fake : Store do read(x) = None end
load : a -> Maybe(Int) given Lookup(a) needs Store
load(x) = Store.read(x)
pay : Int -> Maybe(Int)
pay(id) = with Store = disk do load(id) end`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  for (const pure of [source.replace('Store = disk','Store = fake'),source.replace('load(id)','load("ok")')])
    assert.throws(()=>check(pure),e=>e.details?.code === 'MISSING_EFFECT')
  check(source.replace('refunds.read(id)','Some(id)'))
})

test('a parent operation follows its own prerequisites through a child dictionary',()=>{
  const source = `module App export (pay needs ())
owns table refunds
${wrapped}
interface Child(a) given Lookup(a) do skip : a -> Bool end
implement Child(Maybe(a)) given Lookup(a) do skip(x) = true end
forward : a -> Maybe(Int) given Child(a)
forward(x) = find(x)
pay : Int -> Maybe(Int)
pay(id) = forward(Some(id))`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  check(source.replace('refunds.read(id)','Some(id)'))
})

test('recursive wrappers can forward a different operation at every level',()=>{
  const source = `module App export (pay needs ())
owns table refunds
interface Lookup(a) do
  find : a -> Maybe(Int)
  second : a -> Maybe(Int)
  third : a -> Maybe(Int)
  fourth : a -> Maybe(Int)
end
implement Lookup(Int) do
  find(x) = None
  second(x) = None
  third(x) = None
  fourth(x) = None
end
implement Lookup(Maybe(a)) given Lookup(a) do
  find(None) = None
  find(Some(x)) = second(x)
  second(None) = None
  second(Some(x)) = third(x)
  third(None) = None
  third(Some(x)) = fourth(x)
  fourth(x) = refunds.read(0)
end
loop : (a, Int) -> Maybe(Int) given Lookup(a)
loop(x, n) = if n == 0 then find(x) else loop(Some(x), n - 1)
pay : Int -> Maybe(Int)
pay(id) = loop(id, 4)`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  check(source.replace('refunds.read(0)','None'))
})

test('recursive derived generation follows field evidence and terminates',()=>{
  const source = `module App export (pay needs ())
owns table refunds
opaque type Key = { id: Int }
implement Generate(Key) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
type Box(a) = { item: a }
loop : (a, Int) -> Int given Generate(a)
loop(x, n) = if n == 0 then do
  y: a = generate(seed: 1, size: 1)
  1
end else loop({ item: x }, n - 1)
pay : Int -> Int
pay(id) = loop({ id: id }, 3)`
  exceeded(source,/Export pay requires Database, .*\(none\)/)
  check(source.replace('refunds.read(s)','Some(s)'))
})

const concrete = `module App export (pay needs (), go, Lookup)
owns table refunds
interface Lookup(a) do find : a -> Maybe(Int) end
implement Lookup(Int) do find(x) = refunds.read(x) end
pay : Int -> Maybe(Int) given Lookup(Int)
pay(x) = find(x)
go : () -> Maybe(Int)
go() = pay(3)`

const steps = `module App export (pay needs ())
owns table refunds
type Box(a) do Box(a) end
interface Step(a) do
  push : (a, b) -> Maybe(Int) given Step(b)
  left : a -> Maybe(Int)
  right : a -> Maybe(Int)
end
implement Step(Int) do
  push(k,x) = left(x)
  left(x) = refunds.read(x)
  right(x) = Some(x)
end
implement Step(Box(a)) given Step(a) do
  push(Box(k),x) = push(k,Box(x))
  left(Box(x)) = right(x)
  right(Box(x)) = left(x)
end
pay : Int -> Maybe(Int)
pay(n) = push(Box(Box(Box(0))), n)`

const separate = steps.replaceAll('Step','Lookup')
  .replace('interface Lookup(a) do','interface Route(a) do')
  .replace('  left :','end\ninterface Lookup(a) do\n  left :')
  .replace('  push(k,x) = left(x)\n','')
  .replace('  push(Box(k),x) = push(k,Box(x))\n','') + `
implement Route(Int) do push(k,x) = left(x) end
implement Route(Box(a)) given Route(a) do
  push(Box(k),x) = push(k,Box(x))
end`

const nest = `module App export (pay needs ())
owns table refunds
opaque type Key = { id: Int }
implement Generate(Key) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
type Nest(a) do
  Leaf(Int)
  Next(Nest(List(a)))
end
pay : Int -> Int
pay(seed) = do
  x: Nest(Key) = generate(seed: seed, size: 2)
  match x do
    Leaf(n) -> n
    Next(_) -> 0
  end
end`

const readRight = source=>source.replace('refunds.read(x)','Some(x)').replace('right(x) = Some(x)','right(x) = refunds.read(x)')
for (const [name,source,unused] of [
  ['concrete given',concrete],
  ['concrete given without a caller',concrete.replace(', go','').split('\ngo :')[0]],
  ['three wrappers',steps,'left'],
  ['inlined wrappers',steps.replace('Box(Box(Box(0))), n','0, Box(Box(Box(n)))'),'left'],
  ['four wrappers',steps.replace('Box(0)','Box(Box(0))')],
  ['selected right',readRight(steps)],
  ['separate interfaces',separate,'left'],
  ['separate interfaces with selected right',readRight(separate)],
  ['recursive phantom argument',nest,'generate'],
  ['regular phantom argument',nest.replace('Nest(List(a))','Nest(a)'),'generate'],
  ['recursive field',nest.replace('Leaf(Int)','Leaf(Key)').replace('Leaf(n) -> n','Leaf(n) -> n.id')]
]) test('resolved export dictionaries follow '+name,()=>{
  if (unused) assert.throws(()=>check(source),e=>
    e.details?.code === 'MISSING_EFFECT' && e.message.includes(unused+' omits needs Database'))
  else exceeded(source,/Export pay requires Database, .*\(none\)/)
  assert.throws(()=>check(source.replace('needs ()','needs Database')),e=>
    e.details?.code === 'MISSING_EFFECT' && /omits needs Database/.test(e.message))
  check(source.replaceAll('refunds.read','Some'))
})

test('recursive generation uses a changing argument only when a field demands it',()=>{
  const source = nest.replace('type Nest(a)',`opaque type Wrapper(a) = { value: a }
implement Generate(Wrapper(a)) given Generate(a) do
  generate(s, n) = { value: generate(seed: s, size: n) }
end
type Nest(a)`).replace('List(a)','Wrapper(a)')
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
  exceeded(source.replace('Leaf(Int)','Leaf(a)').replace('Leaf(n) -> n','Leaf(n) -> 0'),
    /Export pay requires Database/)
})

test('unresolved and unused export givens do not invoke operations or impose new obligations',()=>{
  check(`module App export (pay needs (), Key)
opaque type Key = { id: Int }
pay : () -> Int given Json(Key)
pay() = 1`)
  assert.throws(()=>check(concrete.replace('pay(x) = find(x)','pay(x) = None')),
    e=>e.details?.code === 'MISSING_EFFECT')
})

test('overlapping recursive constraints grow together without a dictionary back edge in every slot',()=>{
  check(`module App export (pay needs ())
loop : (a, Int) -> Int given Generate(a), Generate(List(a))
loop(x, n) = if n == 0 then 0 else loop(Some(x), n - 1)
pay : Int -> Int
pay(id) = loop(id, 1)`)
})

test('a recursive field can demand a generator only after its argument changes',()=>{
  const source = nest.replace('type Nest(a)',`opaque type Wrapper(a) = { id: Int }
implement Generate(Wrapper(a)) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
type Nest(a)`).replace('List(a)','Wrapper(a)').replace('Nest(Key)','Nest(Int)')
    .replace('Leaf(n) -> n','Leaf(n) -> 0').replace('refunds.read(s)','Some(s)')
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT')
  exceeded(source.replace('Leaf(Int)','Leaf(a)'),/Export pay requires Database/)
})

const errorGiven = `module App export (pay needs (), Lookup, Bad, go)
owns table refunds
error Bad
interface Lookup(a) do find : a -> Maybe(Int) end
implement Lookup(Maybe(a)) do find(x) = refunds.read(0) end
pay : Maybe(Errors(Bad)) -> Maybe(Int) given Lookup(Maybe(Errors(Bad)))
pay(x) = find(x)
go : () -> Maybe(Int)
go() = pay(Some(Bad))`

test('a demanded export constraint can contain concrete error unions (#49)',()=>{
  for (const source of [errorGiven,errorGiven.replace(', go','').split('\ngo :')[0]
    .replace('error Bad','error Bad\nerror Other').replace('Lookup, Bad','Lookup, Bad, Other')
    .replaceAll('Errors(Bad)','Errors(Bad, Other)')]) {
    exceeded(source,/Export pay requires Database, .*\(none\)/)
    assert.throws(()=>check(source.replace('needs ()','needs Database')),e=>e.details?.code === 'MISSING_EFFECT')
    check(source.replace('refunds.read(0)','Some(0)'))
  }
})

const correlated = steps.split('pay :')[0]+`loop : (a, Int) -> Maybe(Int) given Step(a)
loop(x,n) = if n == 0 then push(x,Box(x)) else loop(Box(x),n - 1)
pay : Int -> Maybe(Int)
pay(n) = loop(0,n)`

test('polymorphic recursion preserves correlated receiver and method arguments (#49)',()=>{
  for (const source of [correlated,correlated.replace('loop(0,n)','loop(Box(0),n)')]) {
    assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT' && /left omits needs Database/.test(e.message))
    exceeded(source.replace('push(x,Box(x))','push(x,x)'),/Export pay requires Database/)
    exceeded(readRight(source),/Export pay requires Database/)
    check(source.replace('refunds.read(x)','Some(x)'))
  }
})

test('recursive dispatch retains a three-operation cycle and repeated argument wrapping',()=>{
  const source = correlated.replace('right :','third : a -> Maybe(Int)\n  right :')
    .replace('right(x) = Some(x)','third(x) = None\n  right(x) = Some(x)')
    .replace('push(k,Box(x))','push(k,Box(Box(x)))')
    .replace('right(Box(x)) = left(x)','right(Box(x)) = third(x)\n  third(Box(x)) = left(x)')
  assert.throws(()=>check(source),e=>e.details?.code === 'MISSING_EFFECT' && /left omits/.test(e.message))
  exceeded(source.replace('push(x,Box(x))','push(x,x)'),/Export pay requires Database/)
  exceeded(readRight(source),/Export pay requires Database/)
})

// A provider for a built-in service was accepted and then ignored: calls still
// reached the host, although `needs` no longer listed the service.
const replaced = {
  Clock:`provider fake : Clock do
  wait(d) = ()
  hold(d) = ()
  now() = 42
end
main : () -> Int
main() = with Clock = fake do
  Clock.now()
end
`,
  Console:`provider fake : Console do
  print(s) = ()
end
main : () -> Unit
main() = with Console = fake do
  Console.print("hello")
end
`
}

test('a program cannot provide Clock or Console',t => {
  for (const [service,source] of Object.entries(replaced)) {
    const message = new RegExp(service+' is built in and the host supplies it')
    assert.throws(() => check('module Payments export (main needs ())\n'+source),message,service)
    assert.throws(() => check(source),message,service+' in a flat file')
    // The provider is refused where it is declared, even when nothing uses it.
    const unused = source.slice(0,source.indexOf('main :'))
    assert.throws(() => check(unused),message,service+' unused')
    const filename = fixture(t,{Fakes:'module Fakes export (fake)\n'+unused,
      Payments:'module Payments export ()\nimport Fakes\n'})
    assert.throws(() => check('module Payments export ()\nimport Fakes\n',{filename}),message,service+' imported')
  }
})

test('a program can still provide a service of its own',() => {
  check(`module Payments export (main needs ())
service Console do print : Text -> Unit end
provider quiet : Console do print(s) = () end
main : () -> Unit
main() = with Console = quiet do
  Console.print("hello")
end
`)
})
