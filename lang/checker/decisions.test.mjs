// What the checker and verifier decide about other declarations, as recorded
// for impact queries. Each case is something no expression in the dependant names.
import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from './check.mjs'
import { textValue } from './source.mjs'

// "dependency -> dependant kind", with a ? when it only may be so.
function recorded(source) {
  const {graph} = check(source,{graph:true,tree:true})
  const named = d=>d.kind === 'impl' ? d.id+'('+d.target+')' :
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

test('an exported constraint whose type the host chooses may take any implementation',()=>{
  const found = has(`module Main export (join, Coin)
type Coin = { n: Int }
implement Semigroup(Coin) do
  concat(a, b) = a
end
join : (a, a) -> a given Semigroup(a)
join(x, y) = x <> y
inner : (a, a) -> a given Semigroup(a)
inner(x, y) = x <> y
`,'Semigroup(Coin) -> join dispatch?')
  assert.ok(!found.some(line=>line.includes('inner')),found.join(', '))
})

test('what verify takes for the values of a law',()=>{
  has(coin+`eq_one : Coin -> Bool
eq_one(c) = true
law "any coin" for c: Coin do
  expect eq_one(c)
end
`,'Generate(Coin) -> any coin dispatch')
})
