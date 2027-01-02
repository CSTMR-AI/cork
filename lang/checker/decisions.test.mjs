// What the checker and verifier decide about other declarations, as recorded
// for impact queries. Each case is something no expression in the dependant names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { check } from './check.mjs'
import { textValue } from './source.mjs'
import { emitChecked } from '../compiler/build.mjs'

// "dependency -> dependant kind", with a ? when it only may be so.
function recorded(source,files = {}) {
  const found = path=>files[path.split('/').at(-1)]
  const modules = Object.keys(files).length ?
    {filename:'/cork/App.crk',hasSource:path=>found(path) !== undefined,readSource:found} : {}
  const {graph} = check(source,{graph:true,decisions:true,tree:true,...modules})
  const named = d=>d.kind === 'impl' ? graph.display(d.id)+'('+graph.display(d.target)+')' :
    d.kind === 'migration' ? d.table+' migration '+d.version :
    ['law','test'].includes(d.kind) ? textValue(d.title) : graph.display(d.id)
  return graph.decisions.map(x=>named(x.dependency)+' -> '+named(x.dependant)+' '+x.kind+(x.conservative ? '?' : '')).sort()
}
const has = (source,...wanted)=>{
  const found = recorded(source)
  for (const line of wanted) assert.ok(found.includes(line),line+' missing from '+found.join(', '))
  return found
}
const coin = `opaque type Coin do Coin(Int) end
type Box do Box(Coin) end
implement Generate(Coin) do
  generate(s, n) = Coin(1)
end
`

test('a closed constraint of a function nothing calls',()=>{
  has(coin+`pay : () -> Int given Generate(Box)
pay() = do
  b: Box = generate(seed: 1, size: 2)
  match b do
    Box(Coin(x)) -> x
  end
end
`,'Generate(Coin) -> pay dispatch')
})

test('a parent implementation the child requires',()=>{
  has(`type Coin = { n: Int }
interface Priced(a) do
  price : a -> Int
end
interface Ranked(a) given Priced(a) do
  rank : a -> Int
end
implement Priced(Coin) do
  price(c) = 1
end
implement Ranked(Coin) do
  rank(c) = 1
end
`,'Priced(Coin) -> Ranked(Coin) prerequisite')
})

test('the table and the earlier version of a migration',()=>{
  has(`owns table counts
migration counts 1 do
  ()
end
migration counts 2 do
  ()
end
`,'Main.counts -> counts migration 1 declaration','Main.counts -> counts migration 2 declaration',
  'counts migration 1 -> counts migration 2 prerequisite')
})

test('a service an export bound names',()=>{
  has(`module Main export (f needs (Gate))
service Gate do permit : Int -> Bool end
f : () -> Int
f() = 1
`,'Main.Gate -> Main.f type')
})

test('the Show implementation cork run takes for the result of main',()=>{
  has(`opaque type Coin do Coin(Int) end
implement Show(Coin) do
  show(c) = "c"
end
main : () -> Coin
main() = Coin(1)
`,'Show(Coin) -> main dispatch')
})

test('what verify draws for the laws of a built-in interface, for its implementation',()=>{
  has(coin+`implement Observe(Coin) do
  same(x, y, seed, size) = true
end
`,'Generate(Coin) -> Observe(Coin) dispatch')
})

test('what verify takes for the values of a law',()=>{
  has(coin+`eq_one : Coin -> Bool
eq_one(c) = true
law "any coin" for c: Coin do
  expect eq_one(c)
end
`,'Generate(Coin) -> any coin dispatch')
})

// The same records, over the other shapes a declaration can take.
const also = (source,files,...wanted)=>{
  const found = recorded(source,files)
  for (const line of wanted) assert.ok(found.includes(line),line+' missing from '+found.join(', '))
  return found
}
const app = (names,body = '')=>'module App export (main needs ())\nimport Wallet ('+names+')\n'+body
const wallet = (names,body)=>({'Wallet.crk':'module Wallet export ('+names+')\n'+coin+body})

test('a re-exported main',()=>{
  also(app('main'),wallet('main, Coin',`implement Show(Coin) do
  show(c) = "c"
end
main : () -> Coin
main() = Coin(1)
`),'Show(Wallet.Coin) -> Wallet.main dispatch')
})

test('an imported export bound, table and parent',()=>{
  also(app('f','main : () -> Int\nmain() = 1\n'),wallet('f needs (Gate), Gate',`service Gate do permit : Int -> Bool end
f : () -> Int
f() = 1
owns table counts
migration counts 1 do
  ()
end
interface Priced(a) do
  price : a -> Int
end
interface Ranked(a) given Priced(a) do
  rank : a -> Int
end
implement Priced(Int) do
  price(c) = 1
end
implement Ranked(Int) do
  rank(c) = 1
end
`),'Wallet.Gate -> Wallet.f type','Wallet.counts -> counts migration 1 declaration',
  'Wallet.Priced(Int) -> Wallet.Ranked(Int) prerequisite')
})

test('a built-in law of a generic implementation, over the types the program uses',()=>{
  also(coin+`opaque type Pot(a) do
  Pot(a)
end
implement Generate(Pot(a)) given Generate(a) do
  generate(s, n) = Pot(generate(seed: s, size: n))
end
implement Eq(Pot(a)) given Eq(a) do
  equal(x, y) = true
end
make : Int -> Coin
make(n) = Coin(n)
used : Pot(Coin)
used = Pot(make(1))
`,{},'used -> Eq(Pot) substitution?')
})

test('the generators and comparisons of a built-in law with no comparison of its own',()=>{
  also(`opaque type Box do Box(Int) end
implement Generate(Box) do
  generate(s, n) = Box(n)
end
implement Eq(Box) do
  equal(x, y) = true
end
implement Semigroup(Box) do
  concat(x, y) = x
end
implement Monoid(Box) do
  empty() = Box(0)
end
`,{},'Generate(Box) -> Monoid(Box) dispatch','Eq(Box) -> Monoid(Box) dispatch')
})

test('a contract law',()=>{
  also(coin+`service Till do
  charge : Coin -> Int
  law "taken" for c: Coin do
    expect Till.charge(c) > 0
  end
end
provider till : Till do
  charge(c) = 1
end
contract Till with Till = till
`,{},'Generate(Coin) -> taken dispatch')
})

test('the types inside an error payload, where collection is cut short',()=>{
  const chain = Array.from({length:7},(_,i)=>'type V'+i+'(a) = { next: '+(i < 6 ? 'V'+(i+1) : 'W')+'(Pair(a, a)) }\n').join('')
  also(`type Coin = { n: Int }
implement Observe(Coin) do
  same(a, b, s, n) = true
end
error Bad(Coin)
type W(a) = { err: Errors(Bad) }
${chain}law "same" for x: V0(Int) do
  expect x == x
end
`,{},'Observe(Coin) -> same dispatch?')
})

test('one record for each pair, and the certain one where there is a choice',()=>{
  const found = recorded(coin+`interface Held(a) do
  held : a -> Int
  law "held" for x: a do
    expect held(x) > 0
  end
end
implement Held(Coin) do
  held(c) = 1
end
`)
  assert.equal(new Set(found.map(line=>line.replace(/\?$/,''))).size,found.length,found.join(', '))
  // The binder draws it for certain, and the implementation's dictionary only may.
  assert.ok(found.includes('Generate(Coin) -> held dispatch'),found.join(', '))
  // Here the possible reason is met first, and the certain one still wins.
  also(coin+`opaque type Bag(a) do
  Empty
end
implement Generate(Bag(a)) given Generate(a) do
  generate(s, n) = Empty
end
law "both" for x: Coin, y: Bag(Coin) do
  expect true
end
`,{},'Generate(Coin) -> both dispatch')
})

// Every build, editor and project command asks for a graph, so a graph alone
// must record nothing.
test('a check records only when impact queries ask',()=>{
  assert.equal(check(coin,{graph:true,tree:true}).graph.decisions,undefined)
})

test('a check with records reports, refuses and builds the same as one without',()=>{
  const source = coin+`implement Eq(Coin) do
  equal(x, y) = true
end
main : () -> Bool
main() = Coin(1) == Coin(2)
law "same" for c: Coin do
  expect c == c
end
`
  const both = text=>[false,true].map(decisions=>{
    try {
      const {graph,tree,...report} = check(text,{graph:true,tree:true,decisions})
      return JSON.stringify([report,tree,emitChecked({graph,tree},'/cork/Main.crk',{}).js])
    } catch (e) { return e.message }
  })
  for (const text of [source,source+'wrong : Int\nwrong = true\n']) {
    const [plain,recorded] = both(text)
    assert.equal(recorded,plain)
  }
})

test('records over shared type arguments take no more than the check itself',()=>{
  const types = Array.from({length:44},(_,i)=>'type T'+i+'(a) = { x: T'+(i+1)+'(Pair(a, a)) }\n')
  const source = types.join('')+'type T44(a) = { n: Int }\nlaw "ok" for x: T0(Int) do expect true end'
  const script = "import {check} from "+JSON.stringify(new URL('./check.mjs',import.meta.url).href)+
    "; check("+JSON.stringify(source)+",{graph:true,decisions:true,tree:true})"
  const run = spawnSync(process.execPath,['--max-old-space-size=96','--input-type=module','-e',script],
    {encoding:'utf8',timeout:20000})
  assert.ifError(run.error)
  assert.equal(run.status,0,run.stderr)
})

test('what a written generator requires is only possibly drawn',()=>{
  const found = also(coin+`opaque type Bag(a) do
  Empty
  Full(a)
end
implement Generate(Bag(a)) given Generate(a) do
  generate(s, n) = Empty
end
law "bag" for x: Bag(Coin) do
  expect true
end
`,{},'Generate(Bag) -> bag dispatch','Generate(Coin) -> bag dispatch?')
  assert.ok(!found.includes('Generate(Coin) -> bag dispatch'),found.join(', '))
})

test('a type verify chooses without a dictionary may take any implementation',()=>{
  also(coin+`opaque type Pot(a) do Pot(Int) end
implement Generate(Pot(a)) given Generate(a) do
  generate(s, n) = Pot(1)
end
implement Eq(Coin) do
  equal(x, y) = true
end
law "pot" for x: Pot((Int) -> Int) do
  expect true
end
`,{},'Eq(Coin) -> pot dispatch?')
})
