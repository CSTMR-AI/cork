// One regression for each way the first impact graph lost or broke an edge.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './impact-graph.fixture.mjs'

// What one declaration reaches, sorted into the lists the cases below read.
function project(t,source,files = {}) {
  const {graph,reach} = load(t,{'Main.crk':source,...files})
  return name=>{
    const reached = [...reach(name).keys()].sort()
    const of = (...kinds)=>reached.filter(id=>kinds.includes(graph.nodes.get(id).kind))
    return {callers:reached.filter(id=>!['table','view','law','test','contract'].includes(graph.nodes.get(id).kind)),
      tables:[...of('table'),...(graph.nodes.get(name).kind === 'table' ? [name] : [])],
      laws:of('law'),tests:of('test'),needs:graph.nodes.get(name).needs}
  }
}
const includes = (list,...names)=>{
  for (const name of names) assert.ok(list.includes(name),name+' missing from '+list.join(', '))
}
const excludes = (list,name)=>assert.ok(!list.includes(name),name+' should not be in '+list.join(', '))

test('an interface and a provider of a built-in service can be selected',t=>{
  const impact = project(t,`interface Priced(a) do
  price : a -> Int
end
implement Priced(Int) do
  price(n) = n
end
use_price : Int -> Int
use_price(n) = price(n)
`)
  includes(impact('Main.Priced').callers,'Main.price','Main.use_price','Main.Priced(Int)')
  includes(impact('Main.price').callers,'Main.use_price')
  // The host supplies the built-in Console and Clock. A program provides only its
  // own service, which may share a built-in name.
  const quiet = project(t,`service Console do print : Text -> Unit end
provider silent : Console do
  print(text) = ()
end
stamp : () -> Int needs Clock
stamp() = Clock.now()

test "quiet" with Console = silent do
  Console.print("x")
  expect true
end
`)
  includes(quiet('Main.silent').tests,'Main.quiet')
  assert.deepEqual(quiet('Main.stamp').needs,['Clock'])
})

test('a table that is both written and read keeps both meanings',t=>{
  const impact = project(t,`owns table counts
source : Int
source = 10
reset : () -> Unit needs Database
reset() = counts.write(0, source)
increment : () -> Int needs Database
increment() = do
  n = match counts.read(0) do
    None -> 0
    Some(last) -> last + 1
  end
  counts.write(0, n)
  n
end
shown : () -> Int needs Database
shown() = increment()
`)
  includes(impact('Main.source').callers,'Main.reset','Main.increment','Main.shown')
  includes(impact('Main.counts').tables,'Main.counts')
})

test('a record update depends on its base',t=>{
  const impact = project(t,`type Pair = { n: Int, m: Int }
defaults : Pair
defaults = { n: 1, m: 2 }
tweak : Int -> Pair
tweak(x) = { defaults | n: x }

test "uses defaults" do
  expect tweak(3).m == 2
end
`)
  const report = impact('Main.defaults')
  includes(report.callers,'Main.tweak')
  includes(report.tests,'Main.uses defaults')
})

test('a law depends on the generator and equality picked for its values',t=>{
  const impact = project(t,`opaque type Token do
  Token(Int)
end
seed : Int
seed = 1
same : Int
same = 0
implement Generate(Token) do
  generate(size, n) = Token(seed)
end
implement Eq(Token) do
  equal(a, b) = match (a, b) do
    (Token(x), Token(y)) -> x - y == same
  end
end

law "identity" for x: Token do
  expect x == x
end
`)
  includes(impact('Main.seed').laws,'Main.identity')
  includes(impact('Main.same').laws,'Main.identity')
})

test('types with the same short name keep separate implementations',t=>{
  const impact = project(t,`module Main export (first, second, fee)
  import A
  import B
  interface Priced(a) do
    price : a -> Int
  end
  fee : Int
  fee = 1
  implement Priced(A.Ticket) do
    price(t) = t.n
  end
  implement Priced(B.Ticket) do
    price(t) = t.n + fee
  end
  first : A.Ticket -> Int
  first(t) = price(t)
  second : B.Ticket -> Int
  second(t) = price(t)
end
`,{'A.crk':'module A export (Ticket(..))\n  type Ticket = { n: Int }\nend\n',
    'B.crk':'module B export (Ticket(..))\n  type Ticket = { n: Int }\nend\n'})
  const fee = impact('Main.fee').callers
  includes(fee,'Main.second','Main.Priced(B.Ticket)')
  excludes(fee,'Main.first')
  const ticket = impact('A.Ticket').callers
  includes(ticket,'Main.first')
  excludes(ticket,'Main.second')
})

test('a test title cannot take the identity of a declaration',t=>{
  const impact = project(t,`test "inc" do
  expect inc(1) == 2
end
step : Int
step = 1
inc : Int -> Int
inc(x) = x + step
twice : Int -> Int
twice(x) = inc(inc(x))
`)
  const report = impact('Main.step')
  includes(report.callers,'Main.inc','Main.twice')
  includes(report.tests,'Main.inc (test)')
  includes(impact('Main.inc').callers,'Main.twice')
})

test('a transaction declaration can be selected and leads to its users',t=>{
  const impact = project(t,`owns table counts
owns table issued
transaction assign(counts, issued)
next : () -> Unit needs Database
next() = transaction assign do
  counts.write(0, 1)
  issued.write(0, 1)
end
`)
  includes(impact('Main.assign').callers,'Main.next')
  includes(impact('Main.issued').callers,'Main.next')
})

test('declarations that share a name are named the same way in either order',t=>{
  const type = 'type Gate = { n: Int }\nnumber : Gate -> Int\nnumber(gate) = gate.n\n'
  const service = 'service Gate do\n  permit : Int -> Bool\nend\n'
  for (const source of [type+service,service+type]) {
    const impact = project(t,source)
    includes(impact('Main.Gate').callers,'Main.number')
    impact('Main.Gate (service)')
  }
})

test('a required service that shares its name with a type is named as the service',t=>{
  const impact = project(t,`type Gate = { n: Int }
service Gate do
  permit : Int -> Bool
end
allowed : Int -> Bool needs Gate
allowed(n) = Gate.permit(n)
`)
  assert.deepEqual(impact('Main.allowed').needs,['Main.Gate (service)'])
})

test('claims that share a title are told apart by their kind, in either order',t=>{
  const claim = kind=>kind === 'test' ? 'test "same" do\n  expect step == 1\nend\n'
    : 'law "same" for x: Int do\n  expect x + step > x\nend\n'
  for (const kinds of [['test','law'],['law','test']]) {
    const impact = project(t,'step : Int\nstep = 1\n'+kinds.map(claim).join(''))
    const report = impact('Main.step')
    assert.deepEqual(report.laws,['Main.same'])
    assert.deepEqual(report.tests,['Main.same (test)'])
  }
})
