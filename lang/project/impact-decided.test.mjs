// What the checker and the verifier decide from outside a declaration: parents
// of built-in interfaces, derived instances, and the types a law is run over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './impact-graph.fixture.mjs'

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
