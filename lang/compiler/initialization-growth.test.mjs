import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { Worker, workerData, parentPort } from 'node:worker_threads'
import { check } from '../checker/check.mjs'

// Recursive calls whose type arguments grow at different rates have no finite
// summary in general. Every program develop completes must still complete in
// the same heap with the same result, unless its initializers form a cycle.
// Set CORK_GROWTH_BASE to an extracted develop checkout to run both compilers.
const count = 60, heap = 96

function cases(seed) {
  let state = seed
  const pick = n => ((state = (Math.imul(state,1664525)+1013904223) >>> 0) >>> 8) % n
  return i => {
    const width = 2+pick(3), list = f=>Array.from({length:width},(_,j)=>f(j))
    const g = {kind:['counters','providers','trees'][i%3], width, bounded:pick(2)===0,
      start:list(()=>pick(3)), grow:list(()=>pick(4)), rotate:pick(width), shift:1+pick(width-1),
      // A method can move a wrapper to another argument as it unwraps one.
      wrap:list(()=>pick(5)===0 ? 1 : 0), probe:1+pick(width-1), base:pick(2)===0,
      constants:1+pick(4), depth:pick(5), branches:1+pick(2)}
    // Capability inference on develop can diverge for more complex bounds.
    g.bounded &&= width===2 && g.kind!=='trees' && !g.wrap.includes(1)
    return g
  }
}

// Generic service calls, a second implementation prerequisite and recursive
// calls that swap dictionaries fail at run time on develop, with or without
// constants. Keep those references in branches the program does not execute.
// Initialization follows every branch.
const executes = g=>g.kind==='counters' && g.start[0]===0 && g.depth===0
const nested = (x,n)=>'Box('.repeat(n)+x+')'.repeat(n)

function program(g) {
  const {width,start,grow,rotate,shift,wrap} = g
  const slots = [...start.keys()], types = slots.map(i=>'t'+i), args = slots.map(i=>'x'+i)
  const given = types.map(t=>'Step('+t+')').join(', ')
  const ints = Array.from({length:g.constants},(_,i)=>'c'+i)
  const main = `main : () -> Int
main() = ${ints.join(' + ')}
`
  const header = (g.bounded ? 'module App export (main needs ())\n' : '')+'type Box(a) do Box(a) end\n'
  const start_ = i=>start.map((n,j)=>nested('0',n+(j ? i : 0))).join(',')
  if (g.kind==='trees') {
    // Trees double at each call. Only the unselected Bool methods read c0.
    const next = (k,i)=>'Pair('+args[i]+','+args[(i+k)%width]+')'
    return header+`type Pair(a,b) do Pair(a,b) end
interface Step(a) do
  step : (a, b) -> Int given Step(b)
  done : a -> Int
end
implement Step(Int) do
  step(_,x) = done(x)
  done(_) = 42
end
implement Step(Bool) do
  step(_,_) = c0
  done(_) = c0
end
implement Step(Pair(p,q)) given Step(p), Step(q) do
  step(Pair(k,l),x) = ${rotate ? 'step(l,Pair(x,k))' : 'step(k,l)'}
  done(Pair(k,l)) = 42
end
loop : (${types},Int) -> Int given ${given}
loop(${args},n) = if n == 0 then done(x0) else if n < 0 then step(x0,x1) else ${g.branches>1 ? 'if n == 1 then loop('+slots.map(i=>next(0,i))+',0) else ' : ''}loop(${slots.map(i=>next(shift,i))},n - 1)
${ints.map((c,i)=>c+' : Int\n'+c+' = loop('+slots.map(()=>'0')+','+Math.min(i,3)+')').join('\n')}
`+main
  }
  const rest = types.slice(1)
  const call = slots.slice(1).concat(0).map(i=>wrap[i] ? 'Box('+args[i]+')' : args[i])
  const enter = 'step('+args+')'
  const again = (n='n - 1')=>'loop('+slots.map(i=>nested(args[(i+rotate)%width],grow[i])).join(',')+','+n+')'
  const signature = '('+types+',Int) -> Int given '+given
  const loop = g.kind==='counters' ? `loop : ${signature}
loop(${args},n) = if n ${executes(g) ? '==' : '<'} 0 then ${enter} else if n == 0 then 42 else ${again()}` : `service A do enter : (${types}) -> Int given ${given} end
service B do pass : (${types}) -> Int given ${given} end
provider pa : A needs B do enter(${args}) = B.pass(${args}) end
provider pb : B needs A do pass(${args}) = A.enter(${args}) end
provider leaf : B do
  state : Int = 42
  pass(${args}) = ${enter}
end
loop : ${signature} needs B
loop(${args},n) = with A = pa do descend(${args},n) end
descend : ${signature} needs A
descend(${args},n) = if n < 0 then A.enter(${args}) else if n == 0 then 42 else with B = pb do ${again()} end`
  const initial = i=>{
    const body = 'loop('+start_(i)+','+g.depth+')'
    return g.kind==='counters' ? body : 'with B = leaf do '+body+' end'
  }
  const [atBase,above] = g.base ? ['c0','42'] : ['42','c0']
  return header+`interface Step(a) do
  step : (a,${rest}) -> Int given ${rest.map(t=>'Step('+t+')').join(', ')}
  done : a -> Int
end
implement Step(Int) do
  step(_,${args.slice(1)}) = done(${args[g.probe]})
  done(_) = ${atBase}
end
implement Step(Box(a)) given Step(a) do
  step(Box(x0),${args.slice(1)}) = step(${call})
  done(_) = ${above}
end
${loop}
${ints.map((c,i)=>c+' : Int\n'+c+' = '+initial(i)).join('\n')}
`+main
}

// Replay the counters independently of the checker. Static dependencies follow
// every countdown, while the program itself takes only g.depth steps.
const horizon = 60
function oracle(g) {
  if (g.kind==='trees') return {cyclic:false}
  // Whether the calls from this tuple of depths read c0.
  function reads(depths) {
    const seen = new Set()
    while (depths[0]) {
      const key = depths.join()
      if (seen.has(key) || seen.size>5000) return
      seen.add(key)
      const inner = [depths[0]-1,...depths.slice(1)]
      depths = inner.map((_,i)=>{ const j = (i+1)%g.width; return inner[j]+g.wrap[j] })
    }
    return (depths[g.probe]===0)===g.base
  }
  // Only c0 can close a cycle. The other constants may read it freely.
  let depths = g.start
  for (let n=0;n<=horizon;n++) {
    if (reads(depths)) return {cyclic:true,first:n}
    depths = depths.map((_,i)=>depths[(i+g.rotate)%g.width]+g.grow[i])
  }
  return {cyclic:false}
}

async function outcome(cli,file) {
  async function invoke(command,args = []) {
    const output = [], log = s=>output.push(s)
    const status = await cli([command,file,...args],{log,error:log})
    return {status,text:output.join('\n')}
  }
  const check = await invoke('check',['--json'])
  if (check.status) return {rejected:JSON.parse(check.text).diagnostics[0].message}
  const run = await invoke('run',['--max-frames','5000'])
  return {status:run.status,text:run.text}
}

if (workerData?.initializationGrowth) {
  const {file,seed,checkout} = workerData
  const {cli} = await import(checkout ? pathToFileURL(join(checkout,'lang/compiler/cli.mjs')) : new URL('./cli.mjs',import.meta.url))
  const sample = cases(seed), results = []
  for (let i=0;i<count;i++) {
    const g = sample(i)
    parentPort.postMessage({i})
    writeFileSync(file,program(g))
    const expected = oracle(g)
    const t = performance.now()
    const actual = await outcome(cli,file)
    results.push({g,...expected,actual,ms:performance.now()-t})
  }
  parentPort.postMessage({results})
} else {
  async function compile(t,seed,checkout) {
    const dir = mkdtempSync(join(tmpdir(),'cork-growth-'))
    const worker = new Worker(new URL(import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:heap},
      workerData:{initializationGrowth:true,seed,checkout,file:join(dir,'App.crk')}})
    let index, timer
    try {
      return await new Promise((resolve,reject)=>{
        const fail = reason=>reject(Error(reason+(checkout ? ' on the base' : '')+' at seed '+seed+', case '+index+'\n'+program(Array.from({length:index+1},(s=>(_,i)=>s(i))(cases(seed))).at(-1))))
        timer = setTimeout(()=>fail('timeout'),50000)
        worker.on('error',e=>fail(e.stack))
        worker.on('message',({i,results})=>{ if (results) resolve(results); else index = i })
      })
    } finally {
      clearTimeout(timer)
      await worker.terminate()
      rmSync(dir,{recursive:true,force:true})
    }
  }
  test('initializers with unequal argument growth complete in a '+heap+' MB heap',async t=>{
    const seed = Number(process.env.CORK_GROWTH_SEED ?? 36), base = process.env.CORK_GROWTH_BASE
    const [results,develop] = await Promise.all([compile(t,seed),base && compile(t,seed,base)])
    let cyclic = 0
    for (const [i,{g,actual,...expected}] of results.entries()) {
      const context = 'seed '+seed+', case '+i+', '+JSON.stringify({...expected,actual})+'\n'+program(g)
      if (expected.cyclic) {
        cyclic++
        assert.match(actual.rejected ?? '',/^constant initialization cycle through (App\.)?c0 -> (App\.)?loop -> .*done -> (App\.)?c0$/,context)
        continue
      }
      assert.equal(actual.rejected,undefined,context)
      assert.deepEqual(actual,{status:0,text:String(42*g.constants)},context)
      if (develop) assert.deepEqual(actual,develop[i].actual,context)
    }
    t.diagnostic('seed '+seed+', '+cyclic+' cycles, '+(count-cyclic)+' accepted, slowest '+
      Math.round(Math.max(...results.map(r=>r.ms)))+' ms')
  })

  const unequal = `type Box(a) do Box(a) end
interface Step(a) do
  step : (a, b) -> Int given Step(b)
  done : a -> Int
end
implement Step(Int) do
  step(_,x) = done(x)
  done(_) = result
end
implement Step(Box(a)) given Step(a) do
  step(Box(k),x) = step(x,k)
  done(_) = 42
end
loop : (a,b,Int) -> Int given Step(a), Step(b)
loop(x,y,n) = if n == 0 then step(x,y) else loop(Box(x),Box(Box(y)),n - 1)
result : Int
result = loop(0,Box(0),0)
main : () -> Int
main() = result`

  test('dispatch on arguments that grow at different rates checks, builds and runs',t=>{
    // After d calls the arguments have d and 2d+1 wrappers. Alternating
    // dispatch always exhausts the shorter one first, so done gets a Box.
    const dir = mkdtempSync(join(tmpdir(),'cork-growth-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const file = join(dir,'App.crk')
    writeFileSync(file,unequal)
    const run = command=>execFileSync(process.execPath,['--max-old-space-size='+heap,
      fileURLToPath(new URL('../cork',import.meta.url)),command,file],{encoding:'utf8',timeout:30000})
    run('check')
    run('build')
    assert.equal(run('run').trim(),'42')
    assert.throws(()=>check(unequal.replace('loop(0,Box(0),0)','loop(0,0,0)')),
      /constant initialization cycle through result -> loop -> step -> done -> result/)
  })

  test('a direct cycle is found after a growing recursion exhausts its allowance',()=>{
    // Three recursive calls per step spend the allowance in a few layers.
    // The chain of helpers is much longer, and its first call is already
    // expanded for another argument when the cycle reaches it.
    const grow = ['Box(x)','Wrap(x)','Cup(x)'].map(x=>'grow('+x+',n - 1)').join(' + ')
    const source = `type Box(a) do Box(a) end
type Wrap(a) do Wrap(a) end
type Cup(a) do Cup(a) end
grow : (a,Int) -> Int
grow(x,n) = if n == 0 then 42 else ${grow}
${Array.from({length:200},(_,i)=>`h${i} : a -> Int\nh${i}(x) = h${i+1}(x)`).join('\n')}
h200 : a -> Int
h200(x) = last
first : Int
first = grow(0,0) + h0(0)
last : Int
last = 42
again : Int
again = h0(true)`
    check(source)
    assert.throws(()=>check(source.replace('last = 42','last = again')),
      /constant initialization cycle through last -> again -> h0 -> .* -> h200 -> last/)
  })

  test('capability bounds still accept dictionaries that double at each call',()=>{
    check(`module App export (main needs ())
type Pair(a,b) do Pair(a,b) end
interface Step(a) do
  step : (a, b) -> Int given Step(b)
  done : a -> Int
end
implement Step(Int) do
  step(_,x) = done(x)
  done(_) = 42
end
implement Step(Pair(a,b)) given Step(a), Step(b) do
  step(Pair(k,l),x) = step(l,Pair(x,k))
  done(Pair(k,l)) = step(l,k)
end
loop : (a,b,c,Int) -> Int given Step(a), Step(b), Step(c)
loop(x,y,z,n) = if n == 0 then done(x) else if n == 1 then
  loop(Pair(x,x),Pair(y,y),Pair(z,z),0) else loop(Pair(x,y),Pair(y,z),Pair(z,x),n - 1)
main : () -> Int
main() = loop(0,0,0,0)`)
  })

  // The allowance counts what the search keeps. It is only a bound if each
  // thing counted stays small, however the program makes the search grow:
  // long chains, many readers, fans at every step and types that double.
  const sig = name=>name+' : (a, a) -> Bool given Eq(a)\n'
  const chain = (length,step = i=>'c'+i)=>Array.from({length},(_,j)=>{
    const i = length-j-1
    return sig('c'+i)+'c'+i+' = '+(i === length-1 ? '(x, y) -> x == y' : step(i+1))+'\n'
  }).join('')
  const main = 'main : () -> Bool\nmain() = c0(1, 1)\n'
  const shapes = {
    'a short chain of constrained constants': chain(30)+main,
    'a deep chain of constrained constants': chain(2000)+main,
    'many types that each follow a long chain': chain(300)+Array.from({length:300},(_,i)=>
      'type T'+i+' do T'+i+'(Int) end\nr'+i+' : Bool\nr'+i+' = c0(T'+i+'('+i+'), T'+i+'('+i+'))\n').join('')+main,
    'a fan at every step of a chain': chain(200,i=>'(x, y) -> if c'+i+'(x, y) then d'+i+'(x, y) else false')+
      Array.from({length:199},(_,i)=>sig('d'+(i+1))+'d'+(i+1)+' = c'+(i+1)+'\n').join('')+main,
    'a type that doubles at every step': 'type Pair(a,b) do Pair(a,b) end\n'+
      chain(40,i=>'(x, y) -> c'+i+'(Pair(x,x), Pair(y,y))')+main,
    'a provider method before every constrained constant':
      'service Tick do tick : () -> Int end\nprovider t : Tick do tick() = 1 end\n'+
      chain(60,i=>'(x, y) -> with Tick = t do if Tick.tick() == 1 then c'+i+'(x, y) else false end')+main,
    'dictionaries that nest deeper at every step':
      'type Box(a) do Box(a) end\ninterface Deep(a) do deep : a -> Int end\n'+
      'implement Deep(Int) do deep(x) = x end\n'+
      'implement Deep(Box(a)) given Deep(a) do deep(Box(x)) = deep(x) end\n'+
      Array.from({length:60},(_,i)=>'c'+i+' : a -> Int given Deep(a)\nc'+i+' = '+
        (i === 59 ? 'x -> deep(x)' : 'x -> c'+(i+1)+'(Box(x))')+'\n').join('')+
      'main : () -> Int\nmain() = c0(1)\n',
    'provider states that each read the next constant':
      Array.from({length:60},(_,i)=>'service S'+i+' do get : () -> Int end\nprovider p'+i+' : S'+i+' do\n'+
        '  state : Int = '+(i === 59 ? '1' : 'k'+(i+1))+'\n  get() = state.get()\nend\n'+
        'k'+i+' : Int\nk'+i+' = with S'+i+' = p'+i+' do S'+i+'.get() end\n').join('')+
      'main : () -> Int\nmain() = k0\n',
    'installations nested as deep as a long call chain':
      'service Top do top : () -> Int end\nprovider tp : Top do top() = seed end\n'+
      'service Tick do tick : () -> Int end\nprovider t : Tick do tick() = 1 end\n'+
      Array.from({length:500},(_,i)=>'f'+i+' : () -> Int needs Top\nf'+i+'() = '+
        (i === 499 ? 'Top.top()' : 'with Tick = t do f'+(i+1)+'() end')+'\n').join('')+
      'seed : Int\nseed = 1\nk : Int\nk = with Top = tp do f0() end\nmain : () -> Int\nmain() = k\n'
  }
  function checked(t,source) {
    const dir = mkdtempSync(join(tmpdir(),'cork-growth-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const file = join(dir,'App.crk')
    writeFileSync(file,source)
    return execFileSync(process.execPath,['--max-old-space-size='+heap,
      fileURLToPath(new URL('../cork',import.meta.url)),'check',file],{stdio:'pipe',timeout:60000})
  }
  for (const [shape,source] of Object.entries(shapes))
    test(shape+' checks in a '+heap+' MB heap',t=>{ checked(t,source) })

  test('a cycle at the end of a long chain of constrained constants is found',t=>{
    assert.throws(()=>checked(t,chain(60).replace('(x, y) -> x == y','c0')+main),
      e=>/constant initialization cycle through c\d+ -> .* -> c\d+/.test(String(e.stdout)+e.stderr))
  })

}
