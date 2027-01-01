import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from '../checker/check.mjs'

function same(left,right,argument = 'a') {
  return `type Nest(a) do
  End
  More(Nest(List(a)))
end
same : Pair(${left}, ${right}) -> Bool given Eq(Nest(List(List(${argument}))))
same(x) = x == x`
}

for (const [left,right] of [['Nest(List(a))','Nest(a)'],['Nest(a)','Nest(List(a))']]) {
  test('Pair('+left+', '+right+') still requires Eq(a) on the growing path',()=>{
    assert.throws(()=>check(same(left,right)),/no evidence for Eq\(a\)/)
  })
}

test('concrete siblings retain separate ordinary and growing Nest proofs',()=>{
  const {evidence:[pair]} = check(same('Nest(List(Int))','Nest(Int)','Int'))
  const [ordinary,outer] = pair.dependencies
  assert.equal(ordinary.dependencies[0].given,true)
  const [growing] = outer.dependencies
  assert.equal(growing.recursive,true)
  assert.equal(growing.dependencies.at(-1).dependencies[0].key,'Eq/Int')
})

test('a memoized container cannot hide growth in its substituted child',()=>{
  const source = same('Maybe(Nest(List(a)))','Nest(a)').replace('More(Nest(List(a)))','More(Maybe(Nest(List(a))))')
  assert.throws(()=>check(source),/no evidence for Eq\(a\)/)
})

test('separate type nodes share a proof only when every substituted argument matches',()=>{
  const source = arg=>`type Box(a) = { value: a }
same : Pair(Box(List(Int)), Box(List(${arg}))) -> Bool
same(x) = x == x`
  const {evidence:[pair]} = check(source('Int'))
  assert.equal(pair.dependencies[0],pair.dependencies[1])
  assert.throws(()=>check(source('a')),/no evidence for Eq\(a\)/)
})

test('a completed Eq proof cannot satisfy Ord for the same type',()=>{
  assert.throws(()=>check(`interface Both(a) do
  both : a -> Bool
end
type Box(a) = { value: a }
implement Both(Box(a)) given Eq(a), Ord(a) do
  both(box) = true
end
use : Box(List(Int)) -> Bool
use(x) = both(x)`),/no evidence for Ord\(List\(Int\)\)/)
})

test('a completed sibling never supplies a recursive assumption on another path',()=>{
  const {evidence:[pair]} = check(`type Tree do
  End
  More(List(Tree))
end
same : Pair(Tree, List(Tree)) -> Bool
same(x) = x == x`)
  const [tree,list] = pair.dependencies
  assert.deepEqual(tree.dependencies[0].dependencies[0],{key:'Eq/Tree',recursive:true})
  assert.deepEqual(list.dependencies[0].dependencies[0],{key:'Eq/List',recursive:true})
})

test('a cached Wrap proof cannot bypass an active Nest through an explicit implementation',()=>{
  const source = `opaque type Box(a) do Box(a) end
implement Generate(Box(a)) given Generate(a) do generate(s, n) = Box(generate(seed: s, size: n)) end
implement Eq(Box(a)) given Eq(a) do equal(Box(x), Box(y)) = x == y end
type Nest(a, b) do
  End
  More(Nest(List(a), b))
end
type Wrap = { inner: Nest(List(Int), Box(Wrap)) }
same : Pair(Wrap, Nest(Int, Box(Wrap))) -> Bool given Eq(Nest(List(List(Int)), Box(Wrap)))
same(x) = x == x`
  assert.throws(()=>check(source),/cyclic evidence for Eq\(Nest\(List\(Int\), Box\(Wrap\)\)\)/)
})
