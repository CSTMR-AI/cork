// What a declaration gets from elsewhere without naming it: a parent
// implementation, a write made on its behalf, a comparison the verifier picks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './impact-graph.fixture.mjs'

const main = (t,source)=>load(t,{'Main.crk':source}).reach
function has(reached,...names) {
  for (const name of names) assert.ok(reached.has(name),name+' missing from '+[...reached.keys()].join(', '))
}

const ranked = `type Coin = { n: Int }
fee : Int
fee = 1
interface Priced(a) do
  price : a -> Int
end
interface Ranked(a) given Priced(a) do
  rank : a -> Int
  law "positive" for x: a do
    expect price(x) > 0
  end
end
implement Priced(Coin) do
  price(c) = fee
end
implement Ranked(Coin) do
  rank(c) = 1
end
`

test('a parent implementation reaches the laws of a child interface',t=>{
  const reach = main(t,ranked)
  has(reach('Main.fee'),'Main.Priced(Coin)','Main.Ranked positive')
  has(reach('Main.Priced(Coin)'),'Main.Ranked positive')
})

test('a grandparent implementation reaches the laws of a grandchild',t=>{
  const reach = main(t,ranked+`interface Sorted(a) given Ranked(a) do
  place : a -> Int
  law "paid" for x: a do
    expect price(x) > 0
  end
end
implement Sorted(Coin) do
  place(c) = 1
end
`)
  has(reach('Main.fee'),'Main.Sorted paid')
})

test('an implementation of a built-in parent reaches the laws of a child',t=>{
  const reach = main(t,`opaque type Coin do
  Coin(Int)
end
implement Generate(Coin) do
  generate(size, n) = Coin(n)
end
exact : Bool
exact = true
interface Held(a) given Ord(a) do
  held : a -> Int
  law "itself" for x: a do
    expect x == x
  end
end
implement Eq(Coin) do
  equal(x, y) = exact
end
implement Ord(Coin) do
  lte(x, y) = true
end
implement Held(Coin) do
  held(c) = 1
end
`)
  has(reach('Main.exact'),'Main.Held itself')
})

test('a parent implementation reaches callers that hold only the child',t=>{
  const reach = main(t,ranked+`cost : a -> Int given Ranked(a)
cost(x) = price(x)
total : Int
total = cost({ n: 1 })
`)
  has(reach('Main.fee'),'Main.total')
})

test('an implementation a law is instantiated over reaches that law',t=>{
  const reach = main(t,`type Coin = { n: Int }
fee : Int
fee = 1
type Box(a) do
  Box(a)
end
interface Priced(a) do
  price : a -> Int
end
interface Ranked(a) do
  rank : a -> Int
  law "positive" for x: a do
    expect rank(x) > 0
  end
end
implement Priced(Coin) do
  price(c) = fee
end
implement Ranked(Box(a)) given Priced(a) do
  rank(Box(x)) = price(x)
end
coin : Int -> Coin
coin(n) = { n: n }
held : Int
held = rank(Box(coin(1)))
`)
  has(reach('Main.fee'),'Main.Ranked positive')
})

const counts = `owns table counts
rate : Int
rate = 3
save : Int -> Unit needs Database
save(n) = counts.write(0, n)
current : () -> Maybe(Int) needs Database
current() = counts.read(0)
`
function reachesReader(reach,writer) {
  has(reach('Main.rate'),'Main.counts','Main.current')
  has(reach(writer),'Main.counts','Main.current')
  assert.equal(reach('Main.rate').get('Main.current').conservative,true)
}

for (const [how,source] of [
  ['a helper',`refresh : Int -> Unit needs Database
refresh(n) = save(n * rate)
`],
  ['two helpers',`keep : Int -> Unit needs Database
keep(n) = save(n)
refresh : Int -> Unit needs Database
refresh(n) = keep(n * rate)
`],
  ['a block argument',`apply : (do Int -> Unit, Int) -> Unit
apply(f, n) = f(n)
refresh : Int -> Unit needs Database
refresh(n) = apply(save, n * rate)
`],
  ['a traversal',`refresh : Int -> Unit needs Database
refresh(n) = do
  done = each([n * rate], x -> save(x))
  ()
end
`],
  ['a service provider',`service Sink do
  put : Int -> Unit
end
provider table_sink : Sink needs Database do
  put(n) = save(n)
end
refresh : Int -> Unit needs Sink
refresh(n) = Sink.put(n * rate)
`]])
  test('a value written through '+how+' reaches the table readers',t=>{
    reachesReader(main(t,counts+source),'Main.refresh')
  })

test('writes made by a test stay in its simulated database',t=>{
  const reach = main(t,counts+`test "saves" do
  save(rate)
  expect current() == Some(3)
end
`)
  assert.ok(!reach('Main.rate').has('Main.current'))
})

const reading = (implementations,type = 'Reading')=>`opaque type Reading do
  Reading(Int)
end
exact : Bool
exact = true
seen : Bool
seen = true
implement Generate(Reading) do
  generate(s, n) = Reading(n)
end
${implementations}law "self" for x: ${type} do
  expect x == x
end
`
const observe = `implement Observe(Reading) do
  same(Reading(x), Reading(y), _, _) = seen
end
`
const equal = `implement Eq(Reading) do
  equal(Reading(x), Reading(y)) = exact
end
`
for (const type of ['Reading','List(Reading)'])
  test('a comparison of '+type+' uses Eq and not Observe when both exist',t=>{
    const reach = main(t,reading(observe+equal,type))
    assert.equal(reach('Main.exact').get('Main.self').conservative,false)
    assert.ok(!reach('Main.seen').has('Main.self'))
    assert.ok(!reach('Main.Observe(Reading)').has('Main.self'))
  })

test('a comparison uses Observe when there is no Eq',t=>{
  const reach = main(t,reading(observe))
  assert.equal(reach('Main.seen').get('Main.self').conservative,false)
})
