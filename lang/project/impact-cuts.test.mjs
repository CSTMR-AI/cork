// Where a walk stops early or keeps one path, nothing behind it may be lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from './impact-graph.fixture.mjs'

const main = (t,source,files = {})=>load(t,{'Main.crk':source,...files}).reach
function has(reached,...names) {
  for (const name of names) assert.ok(reached.has(name),name+' missing from '+[...reached.keys()].join(', '))
}
const token = `opaque type Token do
  Token(Int)
end
seed : Int
seed = 1
implement Generate(Token) do
  generate(size, n) = Token(seed)
end
type Box(a) do
  Box(a)
  Empty
end
`
const law = (title,type)=>`law "${title}" for x: ${type} do
  expect holds(x)
end
holds : a -> Bool
holds(x) = true
`

for (const [shape,type] of [['nested','Box(Box(Token))'],['three deep','Box(Box(Box(Token)))'],
  ['in a list','List(Box(List(Box(Token))))'],['in a pair','(Box(Int), Box(Box(Token)))']])
  test('a law finds the generator of a type argument '+shape,t=>{
    const reach = main(t,token+law('deep',type))
    has(reach('Main.seed'),'Main.Generate(Token)','Main.deep')
    has(reach('Main.Generate(Token)'),'Main.deep')
  })

test('a law over a type that recurses ends and keeps its generator',t=>{
  const reach = main(t,token+`type Tree(a) do
  Leaf(a)
  Node(List(Tree(a)))
end
`+law('tree','Tree(Box(Tree(Token)))'))
  assert.equal(reach('Main.seed').get('Main.tree').conservative,false)
})

test('a law over a type that grows on each step ends and keeps its generator',t=>{
  const reach = main(t,token+`type Nest(a) do
  Hold(a)
  Deeper(Nest(Box(a)))
  Wider(Nest((a, a)))
end
`+law('grows','Nest(Token)'))
  has(reach('Main.seed'),'Main.grows')
})

// Past the depth the walk follows, every implementation the type could name
// is reported, marked conservative. Others are not.
test('where type collection is cut short, each possible target is conservative',t=>{
  let type = 'Token'
  for (let i=0;i<300;i++) type = 'Box('+type+')'
  const reach = main(t,token+`opaque type Other do
  Other(Int)
end
elsewhere : Int
elsewhere = 2
implement Generate(Other) do
  generate(size, n) = Other(elsewhere)
end
`+law('far',type))
  assert.equal(reach('Main.seed').get('Main.far').conservative,true)
  assert.ok(!reach('Main.elsewhere').has('Main.far'))
})

// A thousand distinct small types stop the walk as one deep type does. The
// walk takes the last one first, so the token is still unread when it stops.
test('where type collection meets a thousand types, each possible target is conservative',t=>{
  const count = 1100
  const types = Array.from({length:count},(_,i)=>'type W'+i+' = { n: Int }\n').join('')
  const params = ['last: Token',...Array.from({length:count},(_,i)=>'n'+i+': W'+i)].join(', ')
  const reach = main(t,token+types+'law "wide" for '+params+' do\n  expect true\nend\n')
  assert.equal(reach('Main.seed').get('Main.wide').conservative,true)
})

test('a generator that needs another implementation carries the law to it',t=>{
  const reach = main(t,`opaque type Box(a) do
  Box(a)
end
opaque type Token do
  Token(Int)
end
prefix : Text
prefix = "t"
seed : Int
seed = 1
implement Show(Token) do
  show(t) = prefix
end
implement Generate(Token) do
  generate(size, n) = Token(seed)
end
implement Generate(Box(a)) given Show(a), Generate(a) do
  generate(from, size) = Box(generate(seed: from, size: size))
end
`+law('needs','Box(Token)'))
  has(reach('Main.seed'),'Main.needs')
  has(reach('Main.prefix'),'Main.needs')
})

test('an equality inside nested arguments reaches its law and its caller',t=>{
  const reach = main(t,`opaque type Token do
  Token(Int)
end
offset : Int
offset = 0
implement Eq(Token) do
  equal(a, b) = match (a, b) do
    (Token(x), Token(y)) -> x - y == offset
  end
end
implement Generate(Token) do
  generate(size, n) = Token(n)
end
type Box(a) do
  Box(a)
end
same : (Box(Box(Token)), Box(Box(Token))) -> Bool
same(a, b) = a == b
law "equal" for x: Box(Box(Token)) do
  expect x == x
end
`)
  has(reach('Main.offset'),'Main.same','Main.equal')
})

const gate = (first,second)=>`service Gate do
  permit : Int -> Bool
  close : () -> Bool
  law "closed gate" for n: Int do
    expect Gate.close()
  end
end
provider ${first} : Gate do
  permit(n) = n > 1
  close() = true
end
asks : Int -> Bool needs Gate
asks(n) = Gate.permit(n)
provider ${second} : Gate do
  permit(n) = false
  close() = with Gate = ${first} do
    asks(1)
  end
end
closes : () -> Bool needs Gate
closes() = Gate.close()
contract Gate with Gate = ${second}
`
// A short path by signature must not hide the longer path by dependency,
// whichever the names put first.
for (const [first,second] of [['fixed','wrapped'],['wrapped','fixed'],['alpha','zulu'],['zulu','alpha']])
  test(`a signature path does not hide dispatch (${first} inside ${second})`,t=>{
    const reached = main(t,gate(first,second))('Main.Gate.permit')
    has(reached,'Main.asks','Main.'+first,'Main.'+second,'Main.Gate.close','Main.closes','Main.Gate closed gate',
      `Main.Gate[Main.${second}]`)
    for (const [name,{path}] of reached) assert.equal(path.at(-1).name,name)
  })

test('resolved paths stay exact',t=>{
  const {reach} = load(t,{'Refunds.crk':`module Refunds export (Policy, Ledger, allowed, every, untouched)
  module Policy export (limit)
    limit : Int
    limit = 500
  end
  module Ledger export (entry)
    entry : Int -> Int
    entry(cents) = if cents > Policy.limit then Policy.limit else cents
  end
  allowed : Int -> Bool
  allowed(cents) = cents <= Policy.limit
  every : List(Int) -> Bool
  every(amounts) = all(amounts, allowed)
  untouched : Int -> Int
  untouched(x) = x
end
`})
  assert.deepEqual([...reach('Refunds.Policy.limit')].map(([name,{conservative}])=>[name,conservative]).sort(),
    [['Refunds.Ledger.entry',false],['Refunds.allowed',false],['Refunds.every',false]])
})

test('comments and layout change no edge',t=>{
  const plain = 'limit : Int\nlimit = 5\nover : Int -> Bool\nover(x) = x > limit\n'
  const noted = '# limit over\nlimit : Int\n\nlimit = 5 # over\n\n# uses over and limit\nover : Int -> Bool\nover(x) = x > limit\n'
  const edges = source=>JSON.stringify([...load(t,{'Main.crk':source}).graph.edges]
    .map(([from,to])=>[from,[...to].map(([name,kinds])=>[name,[...kinds]])]))
  assert.equal(edges(noted),edges(plain))
})

test('a provider that only writes a changed table passes the change to its callers',t=>{
  const reach = main(t,`owns table counts
service Log do
  note : () -> Unit
end
provider stored : Log needs Database do
  note() = counts.write(0, 1)
end
use : () -> Unit needs Log
use() = Log.note()
`)
  has(reach('Main.counts'),'Main.stored','Main.Log.note','Main.use')
})

test('a type that only a signature names reaches the implementations',t=>{
  const reach = main(t,`type Ticket = { n: Int }
service Gate do
  permit : Ticket -> Bool
end
provider open : Gate do
  permit(ticket) = true
end
interface Priced(a) do
  price : (a, Ticket) -> Int
end
implement Priced(Int) do
  price(n, ticket) = n
end
`)
  has(reach('Main.Ticket'),'Main.Gate.permit','Main.open','Main.price','Main.Priced(Int)')
})

test('an equality over a type that grows on each step keeps its implementation',t=>{
  const reach = main(t,`opaque type Token do
  Token(Int)
end
offset : Int
offset = 0
implement Generate(Token) do
  generate(size, n) = Token(n)
end
implement Eq(Token) do
  equal(a, b) = match (a, b) do
    (Token(x), Token(y)) -> x - y == offset
  end
end
type Box(a) do
  Box(a)
end
type Nest(a) do
  Hold(a)
  Deeper(Nest(Box(a)))
end
same : (Nest(Token), Nest(Token)) -> Bool
same(a, b) = a == b
used : (Box(Box(Box(Token))), Box(Box(Box(Token)))) -> Bool
used(a, b) = a == b
`)
  has(reach('Main.offset'),'Main.same','Main.used')
})
