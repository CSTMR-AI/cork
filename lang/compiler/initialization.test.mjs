import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check } from '../checker/check.mjs'

const cork = fileURLToPath(new URL('../cork',import.meta.url))

function checkBuildRun(t,source) {
  const dir = mkdtempSync(join(tmpdir(),'cork-init-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'App.crk')
  writeFileSync(file,source)
  const run = command=>execFileSync(process.execPath,[cork,command,file],{encoding:'utf8'})
  run('check')
  run('build')
  return run('run').trim()
}

test('only selected operations and supplied methods contribute to initialization',t=>{
  const source = `module App export (main needs ())
interface Read(a) do
  read : a -> Int
  other : a -> Int
end
implement Read(Bool) do
  read(_) = seed
  other(_) = x
end
implement Read(Int) do
  read(_) = x
  other(_) = x
end
service Store do
  get : () -> Int
  unused : () -> Int
end
provider local : Store do
  state : Int = read(true)
  get() = state.get()
  unused() = x
end
provider another : Store do
  get() = x
  unused() = x
end
load : () -> Int needs Store
load() = Store.get()
seed : Int
seed = 21
x : Int
x = with Store = local do load() + read(true) end
main : () -> Int
main() = x
`
  assert.equal(checkBuildRun(t,source),'42')
})

const steps = `type Box(a) do Box(a) end
interface Step(a) do
  push : (a, b) -> Int given Step(b)
  ping : a -> Int
  pong : a -> Int
end
implement Step(Int) do
  push(k,x) = ping(x)
  ping(x) = 42
  pong(x) = result
end
implement Step(Box(a)) given Step(a) do
  push(Box(k),x) = push(k,Box(x))
  ping(Box(x)) = pong(x)
  pong(Box(x)) = flop(x)
end
flop : a -> Int given Step(a)
flop(y) = ping(y)
loop : (b, Int) -> Int given Step(b)
loop(x,n) = if n == 0 then push(x,x) else loop(Box(x),n - 1)
result : Int
result = loop(0,0)
main : () -> Int
main() = result`

test('a helper preserves correlated dispatch through recursive wrappers',t=>{
  // Moving all wrappers onto the second argument leaves an even depth.
  // An extra wrapper selects pong(Int) instead, reaching the initializer.
  assert.equal(checkBuildRun(t,steps),'42')
  assert.throws(()=>check(steps.replace('push(x,x)','push(x,Box(x))')),
    /constant initialization cycle through result -> loop -> .*pong -> result/)
})

test('separate recursive arguments keep their offset through reordered helper constraints',()=>{
  const source = steps.split('flop(y) =')[0]
    .replace('ping(x) = 42','ping(x) = result').replace('pong(x) = result','pong(x) = 42') + `flop(y) = forward(y,0)
forward : (a, b) -> Int given Step(b), Step(a)
forward(x,y) = ping(x)
loop : (a, b, Int) -> Int given Step(a), Step(b)
loop(x,y,n) = if n == 0 then push(x,y) else loop(Box(x),Box(y),n - 1)
result : Int
result = loop(0,Box(0),0)`
  check(source)
  assert.throws(()=>check(source.replace('loop(0,Box(0),0)','loop(0,0,0)')),
    /constant initialization cycle through result -> loop -> .*ping -> result/)
})

test('forwarding follows the selected method of a newly constructed dictionary',()=>{
  const source = steps.replace('flop(y) = ping(y)',`flop(y) = pass(Wrap(y))
type Wrap(a) do Wrap(a) end
pass : a -> Int given Step(a)
pass(y) = ping(y)
implement Step(Wrap(a)) given Step(a) do
  ping(Wrap(y)) = ping(y)
  pong(_) = result
  push(_,_) = result
end`)
  check(source)
  assert.throws(()=>check(source.replace('ping(Wrap(y)) = ping(y)','ping(Wrap(y)) = result')),
    /constant initialization cycle through result -> loop -> .*flop -> pass -> ping -> result/)
})

test('a generic helper dispatches with both the receiver and the method argument',()=>{
  const source = steps.replace('flop(y) = ping(y)',`flop(y) = route(0,y)
route : (k, b) -> Int given Via(k), Step(b)
route(k,y) = through(k,y)
interface Via(a) do through : (a, b) -> Int given Step(b) end
implement Via(Int) do through(_,y) = ping(y) end
implement Via(Bool) do through(_,_) = result end`)
  check(source)
  assert.throws(()=>check(source.replace('route(0,y)','route(true,y)')),
    /constant initialization cycle through result -> loop -> .*flop -> route -> through -> result/)
})

const cycle = /constant initialization cycle through .*x/

test('supplying a provider evaluates its state even without a method call',()=>{
  assert.throws(()=>check(`service Store do get : () -> Int end
provider local : Store do
  state : Int = seed()
  get() = state.get()
end
seed : () -> Int
seed() = x
x : Int
x = with Store = local do 0 end`),cycle)
})

test('provider dependencies follow the supply through helpers and other methods',()=>{
  assert.throws(()=>check(`service Store do get : () -> Int end
service Source do fetch : () -> Int end
provider local : Store needs Source do get() = Source.fetch() end
provider source : Source do fetch() = x end
load : () -> Int needs Store
load() = Store.get()
x : Int
x = with Store = local, Source = source do load() end`),cycle)
})

test('operators dispatch through the implementation selected by a prelude helper',()=>{
  assert.throws(()=>check(`type Key do Key(Int) end
implement Ord(Key) do lte(_, _) = x == Key(0) end
x : Key
x = min(Key(1), Key(2))`),cycle)
})

test('a shadowing ordinary function still contributes its own dependencies',()=>{
  assert.throws(()=>check(`show : Bool -> Int
show(_) = x
x : Int
x = show(true)`),/constant initialization cycle through show/)
})

test('a method keeps the dependencies from its own supply across an inner rebinding',()=>{
  const source = `service A do read : () -> Int end
service B do read : () -> Int end
provider from_b : A needs B do read() = B.read() end
provider outer : B do read() = x end
provider inner : B do read() = 42 end
fetch : () -> Int needs A
fetch() = with B = inner do A.read() end
x : Int
x = with A = from_b, B = outer do fetch() end
main : () -> Int
main() = x`
  assert.throws(()=>check(source),cycle)
  check(source.replace('B = inner','B = outer').replace('from_b, B = outer','from_b, B = inner'))
})

test('recursive installations follow each captured method and terminate on acyclic reads',()=>{
  const source = `service A do
  first : () -> Int
  second : () -> Int
  third : () -> Int
end
service B do
  first : () -> Int
  second : () -> Int
  third : () -> Int
end
provider pa : A needs B do
  first() = B.first()
  second() = B.second()
  third() = B.third()
end
provider pb : B needs A do
  first() = A.second()
  second() = A.third()
  third() = A.first()
end
provider leaf : B do
  first() = 42
  second() = 42
  third() = x
end
loop : Int -> Int needs B
loop(n) = with A = pa do step(n) end
step : Int -> Int needs A
step(n) = if n == 0 then A.first() else with B = pb do loop(n - 1) end
x : Int
x = with B = leaf do loop(2) end
main : () -> Int
main() = x`
  assert.throws(()=>check(source),/pa.first -> pb.first -> pa.second -> pb.second -> pa.third -> leaf.third -> x/)
  check(source.replace('third() = x','third() = 42'))
})

test('nested supplies in one equation preserve the outer installation',()=>{
  const source = `service A do read : () -> Int end
service B do read : () -> Int end
provider pa : A needs B do read() = B.read() end
provider bad : B do read() = x end
provider safe : B do read() = 42 end
fetch : () -> Int needs B
fetch() = with A = pa do with B = safe do A.read() end end
x : Int
x = with B = bad do fetch() end
main : () -> Int
main() = x`
  assert.throws(()=>check(source),/x -> fetch -> pa.read -> bad.read -> x/)
  check(source.replace('B = safe','B = bad').replace('B = bad do fetch','B = safe do fetch'))
})
