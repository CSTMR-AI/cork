import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check } from '../checker/check.mjs'
import { checkedFormat } from '../checker/format.mjs'
import { printChecked } from '../checker/print.mjs'
import { catalog } from '../checker/catalog.mjs'
import { instances } from '../checker/interfaces.mjs'
import { parse } from '../checker/parser.mjs'
import { baseArities, prelude } from '../checker/prelude.mjs'
import { type } from '../checker/types.mjs'
import { inferNeeds } from '../checker/needs.mjs'

function records(last = 'Int',depth = 2200,shared = false) {
  return Array.from({length:depth},(_,i)=>{
    const next = i+1 === depth ? last : 'T'+(i+1)
    return 'type T'+i+' = { x: '+next+(shared ? ', y: '+next : '')+' }'
  }).join('\n')
}

const header = 'module App export (pay needs (), T0)\n'
const chain = header+records()
const generate = 'pay() = generate(seed: 0, size: 1)'

for (const id of ['Generate','Eq']) {
  test('unused '+id+' given on a 2,200-record export',()=>{
    const result = check(chain+'\npay : () -> Int given '+id+'(T0)\npay() = 1')
    assert.deepEqual(result.evidence,[])
  })

  test('used '+id+' given on a 2,200-record export',()=>{
    const body = id === 'Generate' ? '() -> T0 given Generate(T0)\n'+generate :
      'T0 -> Bool given Eq(T0)\npay(x) = x == x'
    const result = check(chain+'\npay : '+body,{graph:true})
    assert.ok(result.evidence[0].given)
    assert.deepEqual(catalog([result.graph]).nodes.get('App.pay').signature.capabilities,[])
  })
}

test('a bounded generator follows a used given to the deepest field only',()=>{
  const source = header+records('Key')+`
owns table refunds
opaque type Key = { id: Int }
implement Generate(Key) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
pay : () -> T0 given Generate(T0)
`+generate
  assert.throws(()=>check(source),e=>e.details?.code === 'CAPABILITY_EXCEEDED' &&
    /Export pay requires Database, .*\(none\)/.test(e.message))
  for (const allowed of [source.replace('needs ()','needs Database'),
    source.replace('() -> T0','() -> Int').replace(generate,'pay() = 1')])
    assert.throws(()=>check(allowed),e=>e.details?.code === 'MISSING_EFFECT')
  check(source.replace('refunds.read(s)','Some(s)'))
})

test('direct derivation, foreign signatures and error Json traverse 2,200 records',()=>{
  const source = chain+`
error Bad(T0)
foreign "host:shop" do
  read : () -> T0 needs Js fails JsError, BadData
end
send : Errors(Bad) -> Text
send(x) = encode(x)
pay : () -> T0
`+generate
  const formatted = checkedFormat(source.replaceAll('pay','main'))
  const result = check(formatted,{tree:true,runnable:true})
  assert.match(printChecked(result.tree),/^module App export \(main needs \(\), T0\)/)
  const json = result.evidence.find(p=>p.operation === 'encode')
  assert.equal(json.dependencies[0].dependencies.at(-1).key,'Json/Int')
  for (const id of ['Generate','Show']) {
    let proof = result.evidence.find(p=>p.key.startsWith(id+'/'))
    for (let i=0;i<2200;i++) proof = proof.dependencies[0]
    assert.equal(proof.key,id+'/Int')
  }
})

test('check --stdin --json returns the complete deep derived proof',()=>{
  const input = header+records('Int',4000)+'\npay : () -> T0\n'+generate
  const cli = fileURLToPath(new URL('../cork',import.meta.url))
  const result = spawnSync(process.execPath,[cli,'check','--stdin','App.crk','--suggest','--json'],
    {input,encoding:'utf8'})
  assert.equal(result.status,0,result.stderr || result.stdout.slice(0,400))
  const report = JSON.parse(result.stdout)
  assert.equal(report.ok,true)
  let proof = report.evidence[0]
  for (let i=0;i<4000;i++) proof = proof.dependencies[0]
  assert.equal(proof.key,'Generate/Int')
})

test('derived evidence shares repeated subgoals in a branching record chain',()=>{
  const {evidence} = check(header+records('Int',12,true)+'\npay : () -> T0\n'+generate)
  const nodes = new Set(evidence)
  for (const proof of nodes) for (const child of proof.dependencies) nodes.add(child)
  assert.equal(nodes.size,13)
})

// Exercise the checker after inference, independently of source nesting limits.
test('export proofs resolve only demanded slots and bind deep applied types',()=>{
  const algebra = instances(parse(prelude),new Map(baseArities),new Map(),new Map())
  let t = type('Int')
  for (let i=0;i<2200;i++) t = type('List',t)
  const sig = {id:'pay',requirements:[{id:'Eq',type:type('Int')},{id:'Generate',type:t}]}
  const node = {}
  algebra.request(node,{given:sig.requirements},'Generate',t,'generate')
  algebra.finish()
  const [unused,used] = algebra.exportProofs(sig)
  assert.equal(unused,undefined)
  assert.equal(used.key,'Generate/List')
  const body = {needs:[],calls:[{callee:'generate',node,vars:new Map([['a',t]])}]}
  const needs = inferNeeds(new Map([['pay',body]]),algebra,new Map([[sig,[]]]))
  assert.deepEqual([...needs.get('pay')],[])
})

test('needs compares growing dictionaries through a deep common type prefix',()=>{
  const [box] = parse('type Box(a) = { x: Int }')
  const algebra = instances(parse(prelude),baseArities,new Map([['Box',box]]),new Map())
  let nested = type('a')
  for (let i=0;i<5000;i++) nested = type('List',nested)
  algebra.validate({type:nested})
  const node = {}
  algebra.request(node,{},'Generate',type('Box',nested),'loop')
  algebra.finish()
  // A recursive call replaces a with List(a) under the same 5,000 wrappers.
  const call = t=>({callee:'loop',node,vars:new Map([['a',t]])})
  const bodies = new Map([
    ['pay',{needs:[],calls:[{callee:'loop',vars:new Map([['a',type('Int')]])}]}],
    ['loop',{needs:['Database'],calls:[call(type('List',type('a')))]}]
  ])
  const needs = inferNeeds(bodies,algebra,new Map([[{id:'pay'},[]]]))
  assert.deepEqual([...needs.get('pay')],['Database'])
})

test('a bounded export uses inherited Eq through deep parent dictionaries',()=>{
  const parents = Array.from({length:5000},(_,i)=>'P'+i)
  const declarations = parents.map((name,i)=>
    'interface '+name+'(a) given '+(parents[i-1] || 'Eq')+'(a) do op'+i+' : a -> Bool end')
  const source = 'module App export (pay needs (), '+parents.join(', ')+')\n'+
    declarations.reverse().join('\n')+'\npay : a -> Bool given '+parents.at(-1)+'(a)\npay(x) = x == x'
  assert.ok(check(source).evidence[0].given)
})

// Each constructor fits comfortably in a call. The growing rule collects
// all 130,000 field proofs before appending its actual type argument.
const wide = Array.from({length:130},(_,i)=>'C'+i+'('+'Int,'.repeat(999)+'Int)').join('\n')
const nest = 'type Nest(a) do\nMore(Nest(List(a)))\n'+wide+'\nend\n'

test('wide growing Eq retains every field before the argument proof',()=>{
  const [proof] = check(nest+'same : Nest(Int) -> Bool\nsame(x) = x == x').evidence
  assert.equal(proof.key,'Eq/Nest')
  assert.equal(proof.dependencies.length,130001)
  const rule = proof.dependencies[0]
  assert.ok(rule.recursive)
  assert.equal(rule.dependencies.length,130002)
  assert.equal(rule.dependencies.at(-2).key,'Eq/Int')
  assert.equal(rule.dependencies.at(-1).key,'Eq/List')
})

const wideHeader = 'module App export (pay needs (), Nest)\n'
const widePay = 'pay : () -> Nest(Int) given Generate(Nest(Int))\n'+generate

test('wide export resolves a used given and traverses foreign and error payloads',()=>{
  const result = check(wideHeader+nest+`
error Bad(Nest(Int))
foreign "host:shop" do
  read : () -> Nest(Int) needs Js fails JsError, BadData
end
send : Errors(Bad) -> Text
send(x) = encode(x)
`+widePay,{graph:true})
  assert.ok(result.evidence.find(p=>p.operation === 'generate').given)
  assert.deepEqual(catalog([result.graph]).nodes.get('App.pay').signature.capabilities,[])
  const payload = result.evidence.find(p=>p.operation === 'encode').dependencies[0]
  assert.ok(payload.dependencies.some(p=>p.recursive))
  assert.equal(payload.dependencies.filter(p=>p.key === 'Json/Int').length,130001)
})

test('wide derived generator checks capabilities even after 130,000 fields',()=>{
  const source = wideHeader+nest.replace('\nend','\nLast(Key)\nend')+`
owns table refunds
opaque type Key = { id: Int }
implement Generate(Key) do
  generate(s, n) = { id: default_to(refunds.read(s), n) }
end
`+widePay
  assert.throws(()=>check(source),e=>e.details?.code === 'CAPABILITY_EXCEEDED' &&
    /Export pay requires Database, .*\(none\)/.test(e.message))
})
