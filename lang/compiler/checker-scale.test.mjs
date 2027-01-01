import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sameTree } from '../checker/resolved.mjs'
import { check } from '../checker/check.mjs'

// Same inputs as the generator in #48. Keep generated files out of the checkout.
function records(last = 'Int',depth = 2200,shared = false) {
  return Array.from({length:depth},(_,i)=>{
    const next = i+1 === depth ? last : 'T'+(i+1)
    return 'type T'+i+' = { x: '+next+(shared ? ', y: '+next : '')+' }\n'
  }).join('')
}
const law = 'pay : () -> Int given Eq(T0)\npay() = 1\nlaw "ok" for x: T0 do expect true end\n'
const generate = 'pay : () -> T0\npay() = generate(seed: 0, size: 1)\n'
const leaf = 'type Leaf do\n  End\n  More(Leaf)\nend\n'
const branching = depth=>'module Branching export (pay, T0)\n'+records('Leaf',depth,true)+leaf+generate
const cli = fileURLToPath(new URL('../cork',import.meta.url))

function run(args,input,flags = []) {
  const result = spawnSync(process.execPath,[...flags,cli,...args],{input,encoding:'utf8',timeout:60000})
  assert.ifError(result.error)
  assert.equal(result.status,0,result.stderr || result.stdout.slice(0,400))
  assert.equal(result.stderr,'')
  return result.stdout
}

function stdin(file,source,flags) {
  const report = JSON.parse(run(['check','--stdin',file,'--suggest','--json'],source,flags))
  assert.equal(report.ok,true)
  assert.deepEqual(report.diagnostics,[])
  return report
}

test('m6-scale-law',()=>{
  const input = 'module Law export (pay, T0)\n'+records('Int',4000)+law
  const report = stdin('Law.crk',input)
  assert.equal(report.definitions[0].name,'pay')
  assert.throws(()=>check(input.replace('x: Int }','x: Secret }')+'opaque type Secret = { n: Int }\n'),
    /ok requires Generate for Secret/)
})

test('m6-scale-roundtrip',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-roundtrip-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Roundtrip.crk')
  const input = 'module Roundtrip export (pay, T0)\n'+records()+generate
  function roundtrip(source) {
    writeFileSync(file,source)
    return run(['roundtrip',file])
  }
  const printed = roundtrip(input)
  assert.equal(roundtrip(printed),printed)
  // Flatten only the unary proof chain so Node's independent deep equality
  // can compare the whole program, including every node's remaining fields.
  function meaning(source) {
    const {tree,definitions,tests} = check(source,{tree:true})
    const call = tree.find(d=>d.kind === 'eq').body.callee
    let [proof] = call.proofs
    const chain = []
    for (let i=0;i<2200;i++) {
      assert.equal(proof.key,'Generate/T'+i)
      assert.deepEqual(proof.arguments,[])
      assert.equal(proof.dependencies.length,1)
      const {dependencies,...facts} = proof
      chain.push(facts)
      proof = dependencies[0]
    }
    assert.deepEqual(proof,{key:'Generate/Int',arguments:[],dependencies:[]})
    call.proofs[0] = [...chain,proof]
    return {tree,definitions,tests}
  }
  assert.deepEqual(meaning(printed),meaning(input))
})

test('m6-scale-shared-proof',t=>{
  const counts = {}
  for (const depth of [11,14,22,44]) {
    const input = branching(depth)
    const start = performance.now()
    if (depth >= 22) {
      const report = stdin('Branching.crk',input,depth === 22 ? ['--max-old-space-size=96'] : [])
      let [node] = report.evidence
      const ids = new Set()
      for (let i=0;i<depth;i++) {
        assert.equal(node.key,'Generate/T'+i)
        const [first,again] = node.dependencies
        assert.ok(Number.isInteger(first.proofId) && !ids.has(first.proofId))
        ids.add(first.proofId)
        assert.deepEqual(again,{key:first.key,proofRef:first.proofId})
        node = first
      }
      assert.equal(node.key,'Generate/Leaf')
      assert.deepEqual(node.dependencies,[{key:'Generate/Leaf',recursive:true}])
    }
    const {evidence} = check(input)
    const nodes = new Set(evidence)
    for (const node of nodes) for (const child of node.dependencies || []) nodes.add(child)
    counts[depth] = nodes.size
    const elapsed = performance.now()-start
    t.diagnostic('N('+depth+') = '+nodes.size+' stored proof nodes, '+Math.round(elapsed)+' ms')
    assert.ok(elapsed < 60000)
    let [proof] = evidence
    for (let i=0;i<depth;i++) {
      assert.equal(proof.key,'Generate/T'+i)
      assert.equal(proof.dependencies.length,2)
      assert.ok(proof.dependencies[0] === proof.dependencies[1])
      proof = proof.dependencies[0]
    }
    assert.deepEqual(proof,{key:'Generate/Leaf',arguments:[],dependencies:[{key:'Generate/Leaf',recursive:true}]})
  }
  assert.ok(counts[22] <= 3*counts[11])
  assert.ok(counts[44] <= 3*counts[22])
})

test('ordinary JSON still inlines shared evidence at every field',()=>{
  const input = branching(3)
  assert.deepEqual(stdin('Branching.crk',input).evidence,check(input).evidence)
})

test('shared recursive collection proofs keep field order and close at the collection',()=>{
  const source = `type Tree do
  Tip(Int)
  Branch(List(Tree))
end
type Left = { xs: List(Tree) }
type Right = { ys: List(Tree) }
type Both = { left: Left, right: Right }
same : Both -> Bool
same(x) = x == x
render : Both -> Text
render(x) = show(x)
wire : Both -> Text
wire(x) = encode(x)
draw : () -> Both
draw() = generate(seed: 3, size: 2)`
  const {evidence} = check(source)
  for (const id of ['Eq','Show','Json','Generate']) {
    const [left,right] = evidence.find(p=>p.key === id+'/Both').dependencies
    const [list] = left.dependencies
    assert.ok(list === right.dependencies[0])
    assert.deepEqual(list,{key:id+'/List',arguments:['Tree'],dependencies:[
      {key:id+'/Tree',arguments:[],dependencies:[
        {key:id+'/Int',arguments:[],dependencies:[]},{key:id+'/List',recursive:true}
      ]}
    ]})
  }
})

test('law planning visits deep inferred evidence and checks every distinct argument',()=>{
  check(records('Int',4000)+generate+'law "draw" for n: Int do expect pay() == pay() end\n')
  assert.throws(()=>check(`type Box(a) = { item: a }
opaque type Secret = { n: Int }
law "both" for pair: Pair(Box(Int), Box(Secret)) do expect true end`),/both requires Generate for Secret/)
})

test('roundtrip compares distinct occurrences of shared proof nodes',()=>{
  const proof = {key:'Eq/Tree',recursive:true}
  const shared = [proof,proof]
  assert.ok(sameTree(shared,[{...proof},{...proof}]))
  assert.ok(!sameTree(shared,[{...proof},{...proof,recursive:false}]))
  assert.ok(!sameTree(shared,[{...proof},{key:'Eq/Tree'}]))
  assert.ok(!sameTree(shared,{0:proof,1:proof}))
})

test('siblings can share an open back edge or growing rule on the same path',()=>{
  for (const [last,declarations] of [['T0',''],['Nest(Int)','type Nest(a) do End\n More(Nest(List(a))) end\n']]) {
    const {evidence} = check(records(last,8,true)+declarations+generate)
    let [node] = evidence
    for (let i=0;i<8;i++) {
      assert.ok(node.dependencies[0] === node.dependencies[1])
      node = node.dependencies[0]
    }
    if (last === 'T0') assert.deepEqual(node,{key:'Generate/T0',recursive:true})
    else {
      const [rule] = node.dependencies
      assert.ok(rule.recursive)
      assert.equal(rule.dependencies.at(-1).dependencies[0].key,'Generate/Int')
    }
  }
})

test('law memo keys preserve sharing inside substituted type arguments',()=>{
  const types = Array.from({length:44},(_,i)=>'type T'+i+'(a) = { x: T'+(i+1)+'(Pair(a, a)) }\n')
  stdin('Args.crk',types.join('')+'type T44(a) = { n: Int }\nlaw "ok" for x: T0(Int) do expect true end',
    ['--max-old-space-size=96'])
})
