import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { build } from './build.mjs'

function fixture(t,source) {
  const dir = mkdtempSync(join(tmpdir(),'cork-errors-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'App.crk')
  writeFileSync(file,source)
  return file
}

const payload = /error payload requires transparent data with Eq/

test('JSON cannot change the currency of an opaque amount inside an error',t=>{
  const filename = fixture(t,`module App export (main)
import Wallet
import Money
error Cash(Money.Money(Money.NZD))
main : () -> Int
main() = do
  value: Maybe(Errors(Cash)) = decode(Wallet.cash())
  match value do
    Some(Cash(n)) -> Money.amount(Money.add(n, Money.of(Money.NZD, 1)))
    None -> 0
  end
end`)
  writeFileSync(join(filename,'../Wallet.crk'),`module Wallet export (cash)
import Money
error Cash(Money.Money(Money.AUD))
cash : () -> Text
cash() = encode(Cash(Money.of(Money.AUD, 500)))`)
  assert.throws(()=>build(filename),payload)
})

test('a host cannot forge an opaque rate in an error returned through start',t=>{
  const filename = fixture(t,`module App export (price)
import Money
error Quote(Money.Rate(Money.AUD, Money.NZD))
foreign "host:shop" do
  lookup : () -> Errors(Quote) needs Js fails JsError, BadData
end
price : () -> Int needs Js fails JsError, BadData
price() = match lookup() do
  Quote(rate) -> Money.amount(Money.convert(Money.of(Money.AUD, 100), rate))
end`)
  assert.throws(()=>build(filename),payload)
})

const secret = `opaque type Secret = { x: Int }
implement Eq(Secret) do equal(a, b) = a.x == b.x end
implement Generate(Secret) do generate(seed, size) = { x: seed } end
type Box(a) = { values: List(a) }
type Packet do Wrapped(Box(Secret)) end
`

test('opaque data is invalid at any depth even with owner-provided Eq',()=>{
  for (const field of ['Secret','Box(Secret)','List(Maybe(Packet))','(Int, Secret)'])
    assert.throws(()=>check(secret+'error Bad('+field+')'),payload)
  assert.throws(()=>check(secret+'error Outer(Errors(Bad))\nerror Bad(Secret)'),e=>
    payload.test(e.message) && e.node.name === 'Errors')
})

test('foreign inputs and outputs inspect every union member before its declaration',()=>{
  for (const signature of ['List(Errors(Good, Bad)) -> Int','() -> Maybe(Errors(Good, Bad))'])
    assert.throws(()=>check(secret+`foreign "host:shop" do
  lookup : ${signature} needs Js fails JsError, BadData
end
error Good(Text)
error Bad(Packet)`),/foreign signature requires concrete transparent data/)
})

test('Json derives evidence for nested error payloads and terminates on back edges',()=>{
  const {evidence} = check(`error Detail(Int)
error More(Errors(Detail), List(Errors(More)))
send : Errors(More) -> Text
send(value) = encode(value)
read : Text -> Maybe(Errors(More))
read(text) = decode(text)`)
  assert.equal(evidence.length,2)
  for (const proof of evidence) {
    assert.equal(proof.dependencies[0].dependencies[0].key,'Json/Int')
    assert.ok(proof.dependencies[1].dependencies[0].recursive)
  }
})

test('transparent records in errors round-trip through host and JSON',async t=>{
  const file = fixture(t,`module App export (Info(..), Notice, read)
type Info = { values: List(Int) }
error Notice(Info)
foreign "host:shop" do
  lookup : () -> Errors(Notice) needs Js fails JsError, BadData
end
read : () -> Maybe(Errors(Notice)) needs Js fails JsError, BadData
read() = decode(encode(lookup()))`)
  const url = pathToFileURL(build(file).path)
  const {start} = await import(url)
  const {real_js} = await import(new URL('crk_runtime.js',url))
  const notice = {tag:'Notice',args:[{values:[42n]}]}
  const app = await start({Js:real_js},{host:{shop:{lookup:()=>notice}}})
  t.after(()=>app.stop())
  assert.deepEqual(await app.read(),{tag:'Ok',args:[{tag:'Some',args:[notice]}]})
})

test('Json evidence in constraints only traverses resolved error declarations',()=>{
  const source = `module App export (main)
f : () -> Int given Json(Errors(Int))
f() = 1
main : () -> Int
main() = f()`
  check(source)
  const mixed = source.replace('f :','error Bad(Text)\nf :')
    .replace('Errors(Int)','List(Errors(Int, Bad))')
    .replace('main() = f()','main() = do\n  alias = f\n  alias()\nend')
  const {evidence} = check(mixed)
  assert.deepEqual(evidence[0].dependencies[0].dependencies.map(p=>p.key),['Json/Text'])
  assert.throws(()=>check('type Box = { value: Errors(Int) }'),/expected a concrete error/)
})
