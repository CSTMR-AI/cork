import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sameTree } from '../checker/resolved.mjs'
import { check } from '../checker/check.mjs'
import { goalMemo, typeKeys } from '../checker/goals.mjs'
import { type } from '../checker/types.mjs'
import { random } from '../verify/inputs.mjs'
import { jsonCommand } from './report.mjs'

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

function run(args,input,flags = [],compiler = cli) {
  const result = spawnSync(process.execPath,[...flags,compiler,...args],{input,encoding:'utf8',timeout:60000,maxBuffer:64*1024*1024})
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

const smallHeap = ['--max-old-space-size=96']
function mixed(depth) {
  const fields = Array.from({length:depth},(_,i)=>
    'type T'+i+' = { x: T'+(i+1)+', y: Box(T'+(i+1)+') }\n')
  return 'module Mixed export (pay, T0, Box)\ntype Box(a) = { v: a }\n'+
    fields.join('')+'type T'+depth+' = { x: Int }\n'+generate
}

test('m6-scale-mixed shares direct and boxed proofs under a bounded heap',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-mixed-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Mixed.crk')
  const source = mixed(18)
  writeFileSync(file,source)
  const printed = run(['roundtrip',file],undefined,smallHeap)
  writeFileSync(file,printed)
  assert.equal(run(['roundtrip',file],undefined,smallHeap),printed)
  const [root] = stdin('Mixed.crk',source,smallHeap).evidence
  let node = root
  for (let i=0;i<18;i++) {
    const [child,box] = node.dependencies
    assert.equal(child.key,'Generate/T'+(i+1))
    assert.equal(box.key,'Generate/Box')
    assert.deepEqual(box.arguments,['T'+(i+1)])
    assert.ok(Number.isInteger(child.proofId))
    assert.deepEqual(box.dependencies,[{key:child.key,proofRef:child.proofId}])
    node = child
  }
  assert.equal(node.dependencies[0].key,'Generate/Int')
  for (const depth of [6,11,14,18,44]) {
    const {evidence} = check(mixed(depth))
    const nodes = new Set(evidence)
    for (const node of nodes) for (const child of node.dependencies) nodes.add(child)
    t.diagnostic('Mixed('+depth+') = '+nodes.size+' stored proof nodes')
    assert.equal(nodes.size,2*depth+2)
  }
})

test('incidental origins inside substituted arguments preserve sharing',()=>{
  const {evidence:[pair]} = check(`type Wrap(a) = { x: List(Box(a)) }
type Box(a) = { v: a }
same : Pair(List(Box(Int)), Wrap(Int)) -> Bool
same(x) = x == x`)
  const [list,wrap] = pair.dependencies
  assert.equal(wrap.dependencies[0],list)
})

test('a new cycle entry reuses only independent descendants',()=>{
  const {evidence:[pair]} = check(`type Tree do
  Tip(Int)
  More(List(Tree))
end
same : Pair(Tree, List(Tree)) -> Bool
same(x) = x == x`)
  const [tree,list] = pair.dependencies
  const [inner] = list.dependencies
  assert.equal(inner.dependencies[0],tree.dependencies[0])
  assert.deepEqual(inner.dependencies[1],{key:'Eq/List',recursive:true})
  assert.deepEqual(tree.dependencies[1].dependencies,[{key:'Eq/Tree',recursive:true}])
})

test('shared evidence fits the heap even below the compact string limit',()=>{
  for (const depth of [15,17,21]) {
    const [root] = stdin('Branching.crk',branching(depth),smallHeap).evidence
    const [child,again] = root.dependencies
    assert.ok(Number.isInteger(child.proofId))
    assert.deepEqual(again,{key:child.key,proofRef:child.proofId})
  }
})

// Conformance CI checks out full history. Extract only the pinned compiler
// once, outside the worktree, so both CLIs see the same source and path.
const develop = '885bcdf54be82bd8a4c965cd8bd8bbd7105960f7'
let directory
after(()=>{ if (directory) rmSync(directory,{recursive:true,force:true}) })
function baseline() {
  if (!directory) {
    directory = mkdtempSync(join(tmpdir(),'cork-885bcdf-'))
    const archive = execFileSync('git',['archive',develop,'lang','package.json'],{
      cwd:fileURLToPath(new URL('../../',import.meta.url)),maxBuffer:8*1024*1024
    })
    execFileSync('tar',['-xf','-','-C',directory],{input:archive})
  }
  return join(directory,'lang/cork')
}

function compare(args,input) {
  const before = run(args,input,smallHeap,baseline())
  const after = run(args,input,smallHeap)
  assert.equal(after,before)
  return after
}

// Vary the substitution, the path into the next record and the back edge
// independently. For roundtrip, limit the number of forks because develop
// materialises every occurrence of a recursive proof.
function shape(mode,depth,pick) {
  const roundtrip = mode === 'roundtrip', simple = mode === 'generate'
  const compare = mode === 'compare', negative = mode === 'opaque'
  const entry = simple ? 0 : pick(depth)
  const wrappers = ['List','Maybe','Box']
  const wrap = x => wrappers[pick(wrappers.length)]+'('+x+')'
  let source = 'module Shape export (T0'+(roundtrip ? ', pay' : '')+')\n'
  if (!simple) source += 'type Box(v) = { item: v }\n'
  if (mode === 'records') source += 'type Wrap(v) = { value: v }\n'
  if (negative) source += 'opaque type Secret(s) = { item: s }\n'
  for (let i=0;i<depth;i++) {
    const v = pick(2) ? 'a' : 'b'
    const next = arg=>'T'+(i+1)+'('+arg+')'
    let left = next('List('+v+')'), right = next('Maybe('+v+')')
    if (mode === 'records') {
      left = next('Box('+v+')')
      right = next('Wrap('+v+')')
    } else if (roundtrip) {
      left = next(v)
      right = wrap(left)
    } else if (compare) {
      left = next(pick(2) ? wrap(v) : v)
      right = wrap(next(pick(2) ? 'Pair(Int, '+v+')' : wrap(v)))
    } else if (negative) {
      left = next(v)
      right = next(i === 0 ? 'Secret('+wrap(v)+')' : wrap(v))
    }
    if (!negative && pick(2)) [left,right] = [right,left]
    const second = roundtrip && i % Math.ceil(depth/8) ? '' : ', y: '+right
    source += `type T${i}(${v}) = { x: ${left}${second} }\n`
  }
  const back = 'T'+entry+'(Int)'
  source += `type T${depth}(a) = { value: a, children: ${simple ? 'List('+back+')' : wrap(back)} }\n`
  return source + (roundtrip ? generate.replace('T0','T0(Int)') :
    'law "ok" for x: T0(Int) do expect '+(compare ? 'x == x' : 'true')+' end\n')
}

function observe(compiler,mode,file,source,deadline) {
  const args = mode === 'roundtrip' ? ['roundtrip',file] : ['check','--stdin',file,'--suggest','--json']
  const timeout = Math.min(60000,Math.ceil(deadline-performance.now()))
  assert.ok(timeout > 0,'three-minute shard budget exceeded')
  const result = spawnSync(process.execPath,[...smallHeap,compiler,...args],{input:source,encoding:'utf8',timeout})
  assert.ifError(result.error)
  assert.equal(result.signal,null,compiler+' '+result.stderr)
  assert.equal(result.stderr,'')
  const {status,stdout} = result
  if (mode === 'roundtrip') return {status,printed:stdout}
  const {ok,diagnostics} = JSON.parse(stdout)
  return {status,ok,diagnostics}
}

for (const shard of [['generate'],['records'],['compare','opaque'],['roundtrip']]) {
  test('generated recursive '+shard.join(' and ')+' matches develop under 96 MB',t=>{
    const dir = mkdtempSync(join(tmpdir(),'cork-shape-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const file = join(dir,'Shape.crk')
    const seeds = [0x48C075]
    if (process.env.CORK_SCALE_SEED) seeds.push(Number(process.env.CORK_SCALE_SEED))
    const deadline = performance.now()+180000
    for (const seed of seeds) for (const mode of shard) {
      const pick = random(seed)
      for (const depth of [4,8,12,16,18]) {
        const source = shape(mode,depth,pick)
        writeFileSync(file,source)
        try {
          const expected = observe(baseline(),mode,file,source,deadline)
          assert.equal(expected.status,mode === 'opaque' ? 1 : 0,JSON.stringify(expected))
          if (mode === 'opaque') assert.match(JSON.stringify(expected.diagnostics),/requires Generate for Secret/)
          assert.deepEqual(observe(cli,mode,file,source,deadline),expected)
          assert.ok(performance.now() < deadline)
        } catch (error) {
          t.diagnostic('seed 0x'+seed.toString(16)+', depth '+depth+'\n'+source)
          throw error
        }
      }
    }
  })
}

function recursiveLists(depth,wrappedFirst = false) {
  const fields = Array.from({length:depth},(_,i)=>{
    const next = 'T'+(i+1), list = 'List('+next+')'
    return `type T${i} = { x: ${wrappedFirst ? list : next}, y: ${wrappedFirst ? next : list} }\n`
  })
  return fields.join('')+'type T'+depth+' = { children: List(T0) }\n'
}

test('recursive collection laws match develop under a 96 MB heap',()=>{
  for (const wrappedFirst of [false,true]) {
    const source = 'module LawList export (T0)\n'+recursiveLists(18,wrappedFirst)+
      'law "ok" for x: T0 do expect true end\n'
    const report = JSON.parse(compare(['check','--stdin','LawList.crk','--suggest','--json'],source))
    assert.equal(report.ok,true)
    assert.deepEqual(report.diagnostics,[])
  }
  stdin('LawList.crk',recursiveLists(44)+'law "ok" for x: T0 do expect true end',smallHeap)
})

test('direct and wrapped fields share proofs under the same recursive assumption',()=>{
  for (const wrappedFirst of [false,true]) {
    const {evidence:[root]} = check(recursiveLists(8,wrappedFirst)+generate)
    let node = root
    for (let i=0;i<8;i++) {
      const child = node.dependencies[wrappedFirst ? 1 : 0]
      const list = node.dependencies[wrappedFirst ? 0 : 1]
      assert.equal(child.key,'Generate/T'+(i+1))
      assert.equal(list.key,'Generate/List')
      assert.ok(list.dependencies[0] === child)
      node = child
    }
    assert.deepEqual(node.dependencies,[{key:'Generate/List',arguments:['T0'],
      dependencies:[{key:'Generate/T0',recursive:true}]}])
  }
})

test('sharing an outer assumption still respects a new inner cycle entry',()=>{
  const {evidence:[root]} = check(`type Root = { direct: Tree, wrapped: List(Tree) }
type Tree = { parent: Root, children: List(Tree) }
same : Root -> Bool
same(x) = x == x`)
  const [tree,list] = root.dependencies
  const [inner] = list.dependencies
  assert.deepEqual(tree.dependencies[0],{key:'Eq/Root',recursive:true})
  assert.equal(inner.dependencies[0],tree.dependencies[0])
  assert.deepEqual(tree.dependencies[1].dependencies,[{key:'Eq/Tree',recursive:true}])
  assert.deepEqual(inner.dependencies[1],{key:'Eq/List',recursive:true})
})

test('an open proof cannot cross an explicit implementation',()=>{
  assert.throws(()=>check(`opaque type Box(a) do Box(a) end
implement Eq(Box(a)) given Eq(a) do equal(Box(x), Box(y)) = x == y end
type Root = { direct: Child, boxed: Box(Child) }
type Child = { back: List(Root) }
same : Root -> Bool
same(x) = x == x`),/cyclic evidence/)
})

test('law validation discharges every enclosing assumption before reuse',()=>{
  assert.throws(()=>check(`opaque type Secret = { n: Int }
type Outer = { inner: Inner(Int), again: Child }
type Inner(a) = { child: Child, value: a }
type Child = { outer: List(Outer), inner: List(Inner(Secret)) }
law "both" for x: Outer do expect true end`),/both requires Generate for Secret/)
})

test('recursive record roundtrip matches develop under a 96 MB heap',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-recursive-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Roundtrip.crk')
  const fields = Array.from({length:14},(_,i)=>
    `type T${i} = { x: T${i+1}, y: R${i} }\ntype R${i} = { x: T${i+1} }\n`)
  const source = 'module Roundtrip export (pay, T0)\n'+fields.join('')+
    'type T14 do\n  End\n  More(T0)\nend\n'+generate
  writeFileSync(file,source)
  const printed = compare(['roundtrip',file])
  assert.equal(printed.replaceAll('\n\n','\n'),source)
  writeFileSync(file,printed)
  assert.equal(run(['roundtrip',file],undefined,smallHeap),printed)
})

test('develop scale commands still finish under the same heap',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-develop-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Mixed.crk')
  for (const source of [mixed(18),mixed(18).replace(/x: (T\d+), y: Box\(\1\)/g,'x: Box($1), y: $1')]) {
    writeFileSync(file,source)
    compare(['roundtrip',file])
    const bounded = source.replace('pay,','pay needs (),').replace('-> T0','-> T0 given Generate(T0)')
    compare(['check','--stdin','Mixed.crk','--suggest','--json'],bounded)
  }
  for (const source of [mixed(9),branching(9)])
    compare(['check','--stdin',source.split(' ')[1]+'.crk','--suggest','--json'],source)
})

// Parsing the command's report turns every shared proof into separate copies.
// Measuring those copies for the envelope exhausted a heap that develop fits.
// Each measured proof is serialized on its own, so count those calls. The
// failing widths sit within a few percent of develop's limit, too close for CI.
test('the command envelope does not measure a parsed report again',async t=>{
  const source = branching(6), report = JSON.stringify(check(source))
  assert.ok(check(source).evidence.length)
  const stringify = t.mock.method(JSON,'stringify'), printed = []
  const status = await jsonCommand(['check','--stdin','Branching.crk','--json'],{log:text=>printed.push(text)},
    (_,output)=>{ output.log(report); return 0 })
  const calls = stringify.mock.callCount()
  stringify.mock.restore()
  assert.equal(status,0)
  assert.equal(calls,1)
  assert.deepEqual(JSON.parse(printed[0]).evidence,JSON.parse(report).evidence)
  const fields = Array.from({length:1000},(_,i)=>'v'+i+': Int').join(', ')
  compare(['check','--stdin','Wide.crk','--json'],
    'module Wide export (pay, T0)\n'+records('Last',7,true)+'type Last = { '+fields+' }\n'+generate)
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

test('roundtrip checks each counterpart even across a cycle',()=>{
  const shared = {key:'Eq/Tree'}
  shared.next = shared
  const first = {key:'Eq/Tree'}, second = {key:'Eq/Tree'}, third = {key:'Eq/Tree'}
  first.next = second
  second.next = third
  third.next = first
  assert.ok(sameTree(shared,first))
  assert.ok(sameTree(first,shared))
  third.key = 'Eq/List'
  assert.ok(!sameTree(shared,first))
  assert.ok(!sameTree(first,shared))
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

test('goal keys preserve argument order, repeated variables and slot origins',()=>{
  const keys = typeKeys()
  const key = (left,right,slots)=>keys.of('Eq',type('Pair',type(left),{...type(right),slots}))
  const pair = key('a','b')
  assert.equal(pair,key('a','b'))
  for (const [left,right] of [['b','a'],['a','a'],['b','b']]) assert.notEqual(pair,key(left,right))
  assert.notEqual(pair,key('a','b',new Set(['Eq/Tree/0'])))
  assert.equal(key('a','b',new Set(['x','y'])),key('a','b',new Set(['y','x'])))
  assert.notEqual(pair,keys.of('Ord',type('Pair',type('a'),type('b'))))
  const before = keys.of('Eq',type('Box',type('Deep',type('a'))))
  keys.clear()
  assert.notEqual(before,keys.of('Eq',type('Box',type('Deep',type('a')))))
})

test('optional reuse stays within its budget and is released with its owner',()=>{
  const limit = 2*1024*1024, width = 'A'.repeat(512)
  for (const reusable of [undefined,()=>true]) {
    const walk = goalMemo({reusable})
    const visit = (name,owner)=>{
      assert.equal(walk.enter(name,'generate',type(name)),undefined)
      if (owner !== undefined) walk.dependsOn(owner)
      walk.leave({})
      assert.ok(walk.retained <= limit)
    }
    walk.enter('Root','generate',type('Root'))
    walk.enter('Inner','generate',type('Inner'))
    visit('Open',1)
    const open = walk.retained
    for (let i=0;i<8192;i++) visit('Open'+i+width,1)
    walk.leave({})
    if (reusable) assert.ok(walk.retained < open)
    walk.leave({})
  }
  // Acyclic proofs survive any number of later budgeted entries.
  const walk = goalMemo({reusable:()=>true}), first = {}
  walk.enter('First','generate',type('First'))
  walk.leave(first)
  for (let i=0;i<8192;i++) {
    walk.enter('Next'+i+width,'generate',type('Next'+i+width))
    walk.leave({})
  }
  assert.equal(walk.enter('First','generate',type('First')),first)
})

// Each level drops one argument and appends another, so a field sees
// 2^(n-1) different substitutions. All of them recur on later paths.
function shifting(params,depth) {
  const names = Array.from({length:params},(_,i)=>'p'+i)
  const next = (i,last)=>'T'+(i+1)+'('+[...names.slice(1),last].join(', ')+')'
  return 'module Shift export (pay, T0)\n'+
    Array.from({length:depth},(_,i)=>`type T${i}(${names.join(', ')}) = { x: ${next(i,'Int')}, y: ${next(i,'Bool')} }\n`).join('')+
    `type T${depth}(${names.join(', ')}) = { ${names.map(n=>'v'+n+': '+n).join(', ')} }\n`+
    generate.replace('T0','T0('+names.map(()=>'Int').join(', ')+')')
}

test('many substitutions at one field keep sharing under a 96 MB heap',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-shift-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Shift.crk')
  for (const params of [4,5,7]) {
    const source = shifting(params,18)
    writeFileSync(file,source)
    compare(['roundtrip',file])
    stdin('Shift.crk',source,smallHeap)
    // Bounded exports omit the evidence from the report, so develop also
    // finishes check under this heap.
    const root = /-> (T0\(.*\))/.exec(source)[1]
    compare(['check','--stdin','Shift.crk','--suggest','--json'],
      source.replace('pay,','pay needs (),').replace('-> '+root,'-> '+root+' given Generate('+root+')'))
  }
  // Seven parameters reach 128 argument lists once the original ones have
  // shifted out. Each needs one proof per record.
  const nodes = new Set(check(shifting(7,18)).evidence)
  for (const p of nodes) for (const child of p.dependencies) nodes.add(child)
  let expected = 2 // Int and Bool
  for (let i=0;i<=18;i++) expected += 2**Math.min(i,7)
  assert.equal(nodes.size,expected)
})

test('eligibility keys retain concrete diagnostics, implementation boundaries and argument order',()=>{
  assert.throws(()=>check(`opaque type Secret = { value: Int }
type Box(a) = { value: a }
type ApplyToInt(f) = { value: f(Int) }
law "ctor" for x: Pair(ApplyToInt(Box(Secret)), ApplyToInt(List(Box(Secret)))) do expect true end`),
    /ctor requires Generate for Secret/)
  assert.throws(()=>check(`opaque type Secret(v) = { value: v }
type Wrap(a,b) = { first: a, second: b }
law "order" for x: Wrap(List(Int), Maybe(Secret(List(Int)))) do expect true end`),
    /order requires Generate for Secret\(List\(Int\)\)/)
  assert.throws(()=>check(`opaque type Secret do Secret(Int) end
implement Generate(Secret) do generate(s,n) = Secret(s) end
type Wrap(v) = { value: v }
law "compare" for x: Wrap(List(Secret)) do expect x == x end`),
    /compare requires Eq or Observe for Secret/)
})

// In the first family one site sees ten substitutions. In the second,
// ten sites feed the same generic declaration in the same order at every
// level. A small allowance per site or declaration would make one of
// these proofs explode.
for (const fanout of [false,true]) {
  test('branching proofs keep sharing across '+(fanout ? 'source fields' : 'late substitutions'),()=>{
    const width = 10, depth = fanout ? 4 : 14
    const cases = Array.from({length:width},(_,i)=>'V'+i)
    const fields = i=>cases.map((v,j)=>'x'+j+': T'+i+'('+v+')').join(', ')
    const source = 'type Root = { '+fields(0)+' }\n'+
      cases.map(v=>'type '+v+' = { v: Int }\n').join('')+
      Array.from({length:depth},(_,i)=>{
        const body = fanout ? fields(i+1) : `x: T${i+1}(a), y: T${i+1}(a)`
        return `type T${i}(a) = { ${body} }\n`
      }).join('')+`type T${depth}(a) = { value: a }
same : Root -> Bool
same(x) = x == x`
    const nodes = new Set(check(source).evidence)
    for (const p of nodes) for (const child of p.dependencies) nodes.add(child)
    assert.equal(nodes.size,2+width*(depth+2))
  })
}
