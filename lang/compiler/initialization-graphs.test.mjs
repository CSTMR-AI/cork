import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Worker, workerData, parentPort } from 'node:worker_threads'
import { cli } from './cli.mjs'
import { check } from '../checker/check.mjs'

// The generated programs use an Int countdown. Only a constant read can
// restart it. The oracle explores every branch, irrespective of the countdown.
const names = ['pick_one','pick_two','pick_three','pick_four']
function graphs(seed) {
  let state = seed
  const pick = n => ((state = (Math.imul(state,1664525)+1013904223) >>> 0) >>> 8) % n
  return i => {
    const count = 2+pick(3), width = 2+pick(3)
    const list = f => Array.from({length:width},(_,j)=>f(j))
    const read = () => pick(5)<2 ? '42' : 'c'+pick(count)
    return {kind:i%4, width, count, depth:1+pick(5), start:pick(width),
      shift:1+pick(width-1), wrap:pick(width), step:list(()=>pick(width)),
      forward:list(()=>pick(width+1)), leaves:list(read),
      state:pick(3) ? '42' : read(),
      // Only a read reached through dispatch or state can close the graph.
      next:Array.from({length:count-1},(_,j)=>pick(3) ? 'c'+pick(j+1) : '42')}
  }
}

function program(g) {
  const {kind,width,depth,start,shift,step,leaves} = g
  const ops = names.slice(0,width)
  const lines = f => ops.map(f).join('\n')
  const index = i => (i+shift)%width
  const nested = (x,n) => 'Box('.repeat(n)+x+')'.repeat(n)
  const vars = ops.map((_,i)=>'t'+i), args = ops.map((_,i)=>'v'+i)
  const generic = kind===2
  const parameter = generic ? 'a -> Int given Child(a)' : '() -> Int'
  const arg = generic ? 'x' : ''
  const services = lines(op=>op+' : '+parameter)
  const read = lines(op=>op+' : a -> Int')
  const instances = `interface Read(a) do
${read}
end
interface Child(a) given Read(a) do extra : a -> Int end
implement Child(Int) do extra(_) = 42 end
implement Child(Box(a)) given Child(a) do extra(_) = 42 end
implement Read(Int) do
${lines((op,i)=>op+'(_) = '+leaves[i])}
end
implement Read(Box(a)) given Read(a) do
${lines((op,i)=>op+'(Box(x)) = '+(generic && ops[g.forward[i]] ? ops[g.forward[i]]+'(x)' : '42'))}
end
${ops.map(op=>'via_'+op+' : a -> Int given Child(a)\nvia_'+op+'(x) = '+op+'(x)').join('\n')}`
  const derive = `opaque type Wrap(a) do
  Wrap(a)
  Seed(Int)
end
implement Generate(Wrap(a)) do generate(s,n) = Seed(${leaves[g.wrap]}) end
draw : (${vars},Int) -> Int given ${vars.map(t=>'Generate('+t+')').join(',')}
draw(${args},n) = if n == 0 then do
  v: ${vars[start]} = generate(seed: 1, size: 10)
  42
end else draw(${args.map((_,i)=>(i===g.wrap?'Wrap':'Box')+'('+args[index(i)]+')')},n - 1)`
  const leaf = lines((op,i)=>{
    if (kind===3) return op+'() = align(0,true,0)'
    if (kind===0) return op+'() = '+(i===start ? 'draw('+args.map(()=>'0')+','+width+')' : leaves[i])
    return op+'('+arg+') = via_'+op+'('+(generic ? 'x' : nested('0',i===start ? 0 : depth))+')'
  })
  const aligned = `interface Step(a) do
  advance : (a,b) -> Int given Step(b)
  done : a -> Int
end
${['Int','Bool'].map(type=>`implement Step(${type}) do
  advance(_,y) = done(y)
  done(_) = 42
end`).join('\n')}
implement Step(Box(a)) given Step(a) do
  advance(Box(x),y) = advance(y,x)
  done(_) = ${leaves[start]}
end
align : (a,b,Int) -> Int given Step(a), Step(b)
align(x,y,n) = if n == 0 then advance(x,y) else align(Box(x),Box(y),n - 1)`
  const loop = generic ? `loop : (a,Int) -> Int given Child(a) needs B
loop(x,n) = with A = pa do descend(x,n) end
descend : (a,Int) -> Int given Child(a) needs A
descend(x,n) = if n < 0 then A.${ops[start]}(x) else if n == 0 then 42 else with B = pb do loop(Box(x),n - 1) end`
    : `loop : Int -> Int needs B
loop(n) = with A = pa do descend(n) end
descend : Int -> Int needs A
descend(n) = if n == 0 then A.${ops[start]}() else with B = pb do loop(n - 1) end`
  return `type Box(a) do Box(a) end
${kind===0 ? derive : kind===3 ? aligned : instances}
service A do
${services}
end
service B do
${services}
end
provider pa : A needs B do
${lines(op=>op+'('+arg+') = B.'+op+'('+arg+')')}
end
provider pb : B needs A do
${lines((op,i)=>op+'('+arg+') = A.'+ops[step[i]]+'('+arg+')')}
end
provider leaf : B do
state : Int = ${g.state}
${leaf}
end
${loop}
c0 : Int
c0 = with B = leaf do loop(${generic?'0,':''}${depth}) end
${g.next.map((to,i)=>'c'+(i+1)+' : Int\nc'+(i+1)+' = '+to).join('\n')}
main : () -> Int
main() = ${Array.from({length:g.count},(_,i)=>'c'+i).join(' + ')}
`
}

// Each captured pa forwards unchanged, each pb applies step. At depth d
// the leaf gets step^d(start) and a dictionary with d Box layers. Compose
// the field dispatch table at the same time as the provider installation.
// Repetition of this pair closes the finite machine for *all* countdowns.
function oracle(g) {
  const edges = [[g.state],...g.next.map(to=>[to])]
  const seen = new Set()
  let op = g.start, dispatch = g.leaves
  while (true) {
    const key = JSON.stringify([op,dispatch])
    if (seen.has(key)) break
    seen.add(key)
    if (g.kind===0 && op===g.start) {
      // Trace a generated field backwards through the argument permutation.
      // A disjoint orbit only ever generates transparent boxes over Int.
      let slot = g.start
      do {
        if (slot===g.wrap) { edges[0].push(g.leaves[slot]); break }
        slot = (slot+g.shift)%g.width
      } while (slot!==g.start)
    } else if (g.kind===0 || g.kind===1 && op===g.start) edges[0].push(g.leaves[op])
    else if (g.kind===2) {
      edges[0].push(dispatch[op])
      dispatch = g.forward.map(i=>dispatch[i] ?? '42')
    }
    // For align, two advances remove one Box from each argument. At
    // equal depths done always sees a base type, so it has no outgoing read.
    op = g.step[op]
  }
  function cycle(i,stack) {
    if (stack.includes(i)) return true
    return edges[i].some(to=>to!=='42' && cycle(Number(to.slice(1)),[...stack,i]))
  }
  return edges.some((_,i)=>cycle(i,[]))
}

// Replay the reported path, including the intermediate calls. In
// particular a witness may not combine the provider chain of one depth
// with an instance from another. Only c0 can start a cycle in this family.
function witness(g,message) {
  const path = message.split('constant initialization cycle through ')[1]?.split(' -> ')
  assert.ok(path,message)
  let cursor = 0
  const take = expected=>assert.equal(path[cursor++],expected,message)
  take('c0')
  let target
  if (path[cursor]==='leaf.state') {
    take('leaf.state')
    target = g.state
  } else {
    let depth = 0, op = g.start
    while (path[cursor]==='loop') { take('loop'); take('descend'); depth++ }
    assert.ok(depth>0,message)
    take('pa.'+names[op])
    for (let i=1;i<depth;i++) {
      take('pb.'+names[op])
      op = g.step[op]
      take('pa.'+names[op])
    }
    take('leaf.'+names[op])
    if (g.kind===0 && op===g.start) {
      let wraps = false
      take('draw')
      while (path[cursor]==='draw') {
        take('draw')
        if (op===g.wrap) wraps = true
        op = (op+g.shift)%g.width
      }
      assert.ok(wraps,message)
      take('generate')
      target = g.leaves[g.wrap]
    } else {
      if (g.kind!==0) {
        assert.ok(g.kind===2 || g.kind===1 && op===g.start,message)
        take('via_'+names[op])
        take(names[op])
        for (let i=1;g.kind===2 && i<depth;i++) {
          op = g.forward[op]
          assert.ok(op<g.width,message)
          take(names[op])
        }
      }
      target = g.leaves[op]
    }
  }
  while (target!=='c0') {
    assert.match(target,/^c[1-9]$/,message)
    take(target)
    target = g.next[Number(target.slice(1))-1]
  }
  take('c0')
  assert.equal(cursor,path.length,message)
}

async function verify(file,g) {
  writeFileSync(file,program(g))
  const cyclic = oracle(g)
  async function invoke(command,args) {
    const output = []
    const log = s=>output.push(s)
    const status = await cli([command,file,...args],{log,error:log})
    return {status,text:output.join('\n')}
  }
  const check = await invoke('check',['--json'])
  const build = await invoke('build',['--json'])
  if (!check.status) {
    const run = await invoke('run',['--max-frames','200'])
    assert.equal(run.status,0,run.text)
    assert.equal(run.text,String(42*g.count))
  }
  for (const [result,code] of [[check,1],[build,2]]) {
    assert.equal(result.status,cyclic ? code : 0,result.text.slice(0,500))
    if (!cyclic) continue
    const message = JSON.parse(result.text).diagnostics[0].message
    witness(g,message)
  }
  return cyclic
}

if (workerData?.initializationGraphs) {
  const {file,seed} = workerData
  const sample = graphs(seed)
  let rejected = 0
  for (let i=0;i<100;i++) {
    parentPort.postMessage({i})
    let g = sample(i)
    try {
      if (await verify(file,g)) rejected++
    } catch (error) {
      // Greedily remove reads and shorten the countdown while preserving
      // the failing assertion. Print a standalone reproducer for replay.
      for (const key of ['depth','state','leaves','next']) {
        for (let j=0;j<(Array.isArray(g[key]) ? g[key].length : 1);j++) {
          const smaller = structuredClone(g)
          if (Array.isArray(g[key])) smaller[key][j] = '42'
          else smaller[key] = key==='depth' ? 1 : '42'
          try { await verify(file,smaller) } catch (e) {
            if (e.operator===error.operator && e.expected===error.expected) g = smaller
          }
        }
      }
      throw Error('seed '+seed+', case '+i+'\n'+program(g)+'\n'+error.stack)
    }
  }
  parentPort.postMessage({rejected})
} else test('100 generated initialization graphs agree with independent dispatch and run',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-graphs-'))
  const seed = Number(process.env.CORK_GRAPH_SEED ?? 36)
  const worker = new Worker(new URL(import.meta.url),{workerData:{initializationGraphs:true,seed,file:join(dir,'App.crk')}})
  t.after(async()=>{ await worker.terminate(); rmSync(dir,{recursive:true,force:true}) })
  await new Promise((resolve,reject)=>{
    let index
    const timer = setTimeout(()=>reject(Error('timeout at seed '+seed+', case '+index)),60000)
    t.after(()=>clearTimeout(timer))
    worker.on('error',reject)
    worker.on('message',({i,rejected})=>{
      if (i!==undefined) index = i
      else {
        t.diagnostic('seed '+seed+', '+rejected+' cycles, '+(100-rejected)+' accepted')
        resolve()
      }
    })
  })
})

if (!workerData?.initializationGraphs) test('constrained constants receive the evidence of each incoming call',()=>{
  for (const target of ['result','value(0)']) {
    const source = `interface Value(a) do obtain : () -> a end
implement Value(Int) do obtain() = ${target} end
implement Value(Bool) do obtain() = true end
value : a -> Int given Value(a)
value = do
  n: a = obtain()
  x -> 0
end
result : Int
result = value(true)
main : () -> Int
main() = result`
    check(source)
    if (target==='result') check(source.replace('main() = result','main() = result + value(0)'))
    const cyclic = target==='result' ? source.replace('value(true)','value(0)') :
      source.replace('main() = result','main() = value(0)')
    assert.throws(()=>check(cyclic),/constant initialization cycle through (result -> )?value -> obtain -> (result|value)/)
  }
})
