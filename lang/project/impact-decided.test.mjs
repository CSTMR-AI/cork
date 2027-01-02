// What the checker and the verifier decide from outside a declaration: parents
// of built-in interfaces, derived instances, and the types a law is run over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { load } from './impact-graph.fixture.mjs'

const cork = fileURLToPath(new URL('../cork',import.meta.url))
// What a fresh run of verify reports for the law titled "made".
function outcome(t,source) {
  const dir = mkdtempSync(join(tmpdir(),'cork-picks-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Main.crk'),source)
  const run = spawnSync(process.execPath,[cork,'verify',join(dir,'Main.crk'),'--fresh','--cases','3','--json'],{encoding:'utf8'})
  const {checks} = JSON.parse(run.stdout)
  return checks.find(check=>check.name === 'made').status
}

const head = `opaque type Coin do
  Coin(Int)
end
implement Generate(Coin) do
  generate(size, n) = Coin(n)
end
exact : Bool
exact = true
`
const equality = `implement Eq(Coin) do
  equal(x, y) = exact
end
`
const reflexive = `reflexive : a -> Bool given Eq(a)
reflexive(x) = x == x
`
const held = (parent,body,type,extra = '')=>`interface Held(a) given ${parent}(a) do
  held : a -> Int
  law "itself" for x: a do
    expect ${body}
  end
end
implement Held(${type}) do
  held(c) = 1
end
${extra}`

function reaches(t,source,from,to) {
  const {graph,reach} = load(t,{'Main.crk':source})
  const names = from.filter(name=>!reach(name).has(to))
  assert.deepEqual(names,[],to+' is not reached from these; it is reached from '+
    [...graph.nodes.keys()].filter(name=>reach(name).has(to)).join(', '))
}

const order = `implement Ord(Coin) do
  lte(x, y) = true
end
`
test('a built-in parent reaches a law through a generic helper',t=>{
  reaches(t,head+equality+order+reflexive+held('Ord','reflexive(x)','Coin'),
    ['Main.exact','Main.Eq(Coin)'],'Main.Held itself')
})

test('a derived parent reaches a law through the implementation it is built on',t=>{
  reaches(t,head+equality+reflexive+`type Purse = { coin: Coin }
implement Ord(Purse) do
  lte(x, y) = true
end
`+held('Ord','reflexive(x)','Purse'),['Main.exact','Main.Eq(Coin)'],'Main.Held itself')
})

test('a built-in parent of a requirement reaches the law',t=>{
  reaches(t,head+equality+order+reflexive+`type Box(a) do
  Box(a)
end
coin : Int -> Coin
coin(n) = Coin(n)
used : Box(Coin)
used = Box(coin(1))
`+held('Eq','reflexive(x)','Box(a)','').replace('implement Held(Box(a)) do','implement Held(Box(a)) given Ord(a) do'),['Main.exact','Main.Eq(Coin)','Main.Ord(Coin)'],'Main.Held itself')
})

test('a parent of a built-in interface two levels up reaches the law',t=>{
  reaches(t,`suffix : Text
suffix = ""
opaque type Word do
  Word(Text)
end
implement Generate(Word) do
  generate(size, n) = Word("a")
end
implement Eq(Word) do
  equal(Word(x), Word(y)) = x == y
end
implement Semigroup(Word) do
  concat(Word(x), Word(y)) = Word(x <> y <> suffix)
end
implement Monoid(Word) do
  empty() = Word("")
end
twice : a -> a given Semigroup(a)
twice(x) = concat(x, x)
interface Held(a) given Monoid(a) do
  held : a -> Int
  law "doubles" for x: a do
    y = twice(x)
    expect held(y) > 0
  end
end
implement Held(Word) do
  held(c) = 1
end
`,['Main.suffix','Main.Semigroup(Word)'],'Main.Held doubles')
})

const ranked = `implement Eq(Coin) do
  equal(x, y) = false
end
type Box(a) do
  Box(a)
end
interface Ranked(a) do
  rank : a -> Int
  law "self" for x: a do
    expect x == x
  end
end
implement Ranked(Box(a)) given Eq(a) do
  rank(Box(x)) = 1
end
coin : Int -> Coin
coin(n) = Coin(n)
unwrap : Box(a) -> Int
unwrap(Box(x)) = 1
`
for (const [where,use,name] of [
  ['a constant','held : Int\nheld = unwrap(Box(coin(1)))\n','Main.held'],
  ['an equation','held : Int -> Int\nheld(n) = unwrap(Box(coin(n)))\n','Main.held'],
  ['a test','test "boxed" do\n  expect unwrap(Box(coin(1))) == 1\nend\n','Main.boxed'],
  ['an implementation method','interface Sized(a) do\n  measure : a -> Int\nend\nimplement Sized(Int) do\n  measure(n) = unwrap(Box(coin(n)))\nend\n','Main.Sized(Int)'],
  ['another law','law "boxes" for n: Int do\n  expect unwrap(Box(coin(n))) == 1\nend\n','Main.boxes'],
  ['a provider','service Counter do\n  count : () -> Int\nend\nprovider fixed : Counter do\n  count() = unwrap(Box(coin(1)))\nend\n','Main.fixed']])
  test('the type '+where+' puts into a law reaches that law',t=>{
    reaches(t,head+ranked+use,[name],'Main.Ranked self')
  })

test('a type the fixed suite already has brings no declaration with it',t=>{
  const {reach} = load(t,{'Main.crk':head+ranked+'held : Int\nheld = unwrap(Box(1))\n'})
  assert.ok(!reach('Main.held').has('Main.Ranked self'))
})

// The suite runs a law over any type in use when a requirement is one the
// checker can usually derive, whether or not it can for this type.
test('a substitution the checker has no dictionary for does not stop the query',t=>{
  const {reach} = load(t,{'Main.crk':`opaque type Coin do
  Coin(Int)
end
implement Generate(Coin) do
  generate(size, n) = Coin(n)
end
fee : Int
fee = 1
type Box(a) do
  Box(a)
end
interface Ranked(a) do
  rank : a -> Int
  law "positive" for x: a do
    expect rank(x) > 0
  end
end
implement Ranked(Box(a)) given Eq(a) do
  rank(Box(x)) = fee
end
coin : Int -> Coin
coin(n) = Coin(n)
unwrap : Box(a) -> Int
unwrap(Box(x)) = 1
held : Int
held = unwrap(Box(coin(1)))
`})
  assert.ok(reach('Main.fee').has('Main.Ranked positive'))
  assert.equal(reach('Main.held').get('Main.Ranked positive').conservative,true)
})

test('a type used in one module reaches a law written in another',t=>{
  const {reach} = load(t,{
    'Lib.crk':`module Lib export (Box(..), Ranked, unwrap)
  type Box(a) do
    Box(a)
  end
  interface Ranked(a) do
    rank : a -> Int
    law "self" for x: a do
      expect x == x
    end
  end
  implement Ranked(Box(a)) given Eq(a) do
    rank(Box(x)) = 1
  end
  unwrap : Box(a) -> Int
  unwrap(Box(x)) = 1
end
`,
    'Main.crk':'import Lib\n'+head+`implement Eq(Coin) do
  equal(x, y) = false
end
held : Int
held = Lib.unwrap(Lib.Box(Coin(1)))
`})
  assert.ok(reach('Main.held').has('Lib.Ranked self'))
})

test('a parent of a constructor interface reaches a law through a generic helper',t=>{
  reaches(t,`step : Int
step = 1
type Box(a) do
  Box(a)
end
implement Functor(Box) do
  map(Box(x), f) = Box(f(x))
end
bump : f(Int) -> f(Int) given Functor(f)
bump(x) = map(x, n -> n + step)
interface Lifted(f) given Functor(f) do
  lift : f(a) -> f(a)
  law "same" for n: Int do
    x = lift(Box(n))
    expect match bump(x) do
      Box(y) -> y > n
    end
  end
end
implement Lifted(Box) do
  lift(x) = x
end
`,['Main.step','Main.Functor(Box)'],'Main.Lifted same')
})

// A generator or comparison a law's values use rests on the parents of what it
// requires, as its dictionary does.
for (const [what,impl] of [
  ['generator',`keep : a -> a given Eq(a)
keep(x) = if x == x then x else x
implement Generate(Box(a)) given Generate(a), Ord(a) do
  generate(seed, size) = Box(keep(generate(seed: seed, size: size)))
end
law "made" for x: Box(Coin) do
  expect true
end
`],
  ['comparison',`implement Generate(Box(a)) given Generate(a) do
  generate(seed, size) = Box(generate(seed: seed, size: size))
end
implement Observe(Box(a)) given Ord(a) do
  same(Box(x), Box(y), seed, size) = reflexive(x)
end
law "made" for x: Box(Coin) do
  expect x == x
end
`]])
  test('a built-in parent of what a '+what+' requires reaches the law',t=>{
    reaches(t,head+equality+order+reflexive+'opaque type Box(a) do\n  Box(a)\nend\n'+impl,
      ['Main.exact','Main.Eq(Coin)'],'Main.made')
  })

// The graph names an implementation for a law's values exactly when changing it
// changes what verify finds.
for (const [pick,extra,moved] of [
  ['Eq over Observe',equalTo=>`implement Eq(Coin) do
  equal(x, y) = ${equalTo}
end
implement Observe(Coin) do
  same(x, y, seed, size) = true
end
`,'Main.Eq(Coin)'],
  ['Observe without Eq',equalTo=>`implement Observe(Coin) do
  same(x, y, seed, size) = ${equalTo}
end
`,'Main.Observe(Coin)']])
  test('verify and the graph pick '+pick,t=>{
    const source = equalTo=>head+extra(equalTo)+'law "made" for x: Coin do\n  expect x == x\nend\n'
    assert.equal(outcome(t,source(true)),'Sampled')
    assert.equal(outcome(t,source(false)),'Failed')
    const {reach} = load(t,{'Main.crk':source(true)})
    assert.equal(reach(moved).get('Main.made').conservative,false)
    assert.ok(moved === 'Main.Observe(Coin)' || !reach('Main.Observe(Coin)').has('Main.made'))
  })

test('verify and the graph pick a written generator',t=>{
  const source = made=>head.replace('Coin(n)','Coin('+made+')')+
    'law "made" for x: Coin do\n  expect match x do\n    Coin(n) -> n > 0\n  end\nend\n'
  assert.equal(outcome(t,source('1')),'Sampled')
  assert.equal(outcome(t,source('0')),'Failed')
  const {reach} = load(t,{'Main.crk':source('1')})
  assert.equal(reach('Main.Generate(Coin)').get('Main.made').conservative,false)
})
