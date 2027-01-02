// Capability inference under a memory and time limit, for recursion whose type
// arguments grow without end (#89).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cork = fileURLToPath(new URL('../cork',import.meta.url))
function check(t,source) {
  const dir = mkdtempSync(join(tmpdir(),'cork-growth-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'App.crk'),source)
  const run = spawnSync(process.execPath,['--max-old-space-size=96',cork,'check',join(dir,'App.crk'),'--json'],
    {encoding:'utf8',timeout:60000})
  assert.equal(run.signal,null,'check did not finish: '+run.signal)
  assert.ok(run.stdout.startsWith('{'),run.stderr.slice(-400))
  return JSON.parse(run.stdout)
}

const wraps = `module App export (main needs ())
type Box(a) do Box(a) end
interface Step(a) do
  step : (a, b) -> Int given Step(b)
  done : a -> Int
end
implement Step(Int) do
  step(_,x) = done(x)
  done(_) = 42
end
implement Step(Box(a)) given Step(a) do
  step(Box(k),x) = step(x,Box(k))
  done(_) = 42
end
loop : (a,b,Int) -> Int given Step(a), Step(b)
loop(x,y,n) = if n < 0 then step(x,y) else if n == 0 then 42 else loop(y,Box(Box(x)),n - 1)
main : () -> Int
main() = loop(Box(Box(0)),Box(0),4)
`

const pairs = `module App export (main needs ())
type Box(a) do Box(a) end
type Pair(a,b) do Pair(a,b) end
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
  step(Pair(k,l),x) = step(l,Pair(x,k))
  done(Pair(k,l)) = step(l,k)
end
loop : (t0,t1,t2,Int) -> Int given Step(t0), Step(t1), Step(t2)
loop(x0,x1,x2,n) = if n == 0 then done(x0) else if n == 1 then loop(Pair(x0,x0),Pair(x1,x1),Pair(x2,x2),0) else loop(Pair(x0,x1),Pair(x1,x2),Pair(x2,x0),n - 1)
c0 : Int
c0 = loop(0,0,0,0)
c1 : Int
c1 = loop(0,0,0,1)
main : () -> Int
main() = c0 + c1
`

test('a swapped argument that keeps growing is checked',t => {
  assert.equal(check(t,wraps).ok,true)
})

test('rotated pair arguments that keep growing are checked',t => {
  assert.equal(check(t,pairs).ok,true)
})

// The same recursion, with a service in the loop itself.
const printing = wraps.replace('-> Int given Step(a), Step(b)','-> Int given Step(a), Step(b) needs Console')
  .replace('else if n == 0 then 42','else if n == 0 then say()')
  .replace('main : () -> Int','main : () -> Int needs Console')+
  'say : () -> Int needs Console\nsay() = do\n  Console.print("done")\n  42\nend\n'

test('a service used along growing recursion is still reported',t => {
  const report = check(t,printing)
  assert.deepEqual(report.diagnostics.map(d => d.code),['CAPABILITY_EXCEEDED'])
  assert.match(report.diagnostics[0].message,/requires Console/)
})

test('a granted service along growing recursion is accepted',t => {
  assert.equal(check(t,printing.replace('needs ())','needs Console)')).ok,true)
})

// Nothing main calls uses Console, so another function's use must not matter.
test('a service elsewhere in the module does not bring the hang back',t => {
  const source = wraps+'other : () -> Unit needs Console\nother() = Console.print("x")\n'
  assert.equal(check(t,source).ok,true)
})

// A provider that needs Console exists, but nothing installs it (#89).
const idle = pairs.replace('c0 : Int\n',`service Log do ping : () -> Unit end
provider quiet : Log do ping() = () end
provider loud : Log needs Console do ping() = Console.print("never") end
note : () -> Int needs Log
note() = do
  Log.ping()
  0
end
c0 : Int
`).replace('main() = c0 + c1','main() = with Log = quiet do c0 + c1 + note() end')

test('a provider that is never installed does not bring the hang back',t => {
  assert.equal(check(t,idle).ok,true)
})

test('the installed provider along growing recursion is still reported',t => {
  const report = check(t,idle.replace('with Log = quiet do','with Log = loud do'))
  assert.deepEqual(report.diagnostics.map(d => d.code),['CAPABILITY_EXCEEDED'])
  assert.match(report.diagnostics[0].message,/requires Console/)
})

// Installing it needs Console, even around calls that never reach it.
test('a provider installed only around other work is still reported',t => {
  const source = idle.replace('c0 : Int\n','one : () -> Int\none() = 1\nother : () -> Int needs Console\nother() = with Log = loud do one() end\nc0 : Int\n')
    .replace('+ note() end','+ note() end + other()')
    .replace('main : () -> Int\nmain','main : () -> Int needs Console\nmain')
  assert.deepEqual(check(t,source).diagnostics.map(d => d.code),['CAPABILITY_EXCEEDED'])
})

// An implementation that breaks the purity rule rejects the program. Finding
// that out must not depend on the bound analysis coming to an end (#120).
const text = `implement Step(Text) do
  step(_,_) = 42
  done(_) = do
    Console.print("x")
    42
  end
end
`
const impure = source => source.replace('loop : (',text+'loop : (')
const omits = (t,source) => assert.deepEqual(check(t,source).diagnostics.map(d => d.code),['MISSING_EFFECT'])

test('an unused impure implementation does not bring the hang back',t => {
  omits(t,impure(wraps))
  omits(t,impure(pairs))
})

// main selects Step(Text), and never the operation that prints.
test('an impure operation that is never called does not bring the hang back',t => {
  omits(t,impure(wraps).replace('loop(Box(Box(0)),Box(0),4)','loop(Box(Box(0)),Box(0),4) + step("x",0)'))
})

test('an impure operation the export calls still exceeds the bound',t => {
  const source = impure(wraps).replace('loop(Box(Box(0)),Box(0),4)','loop(Box(Box(0)),Box(0),4) + done("x")')
  assert.deepEqual(check(t,source).diagnostics.map(d => d.code),['CAPABILITY_EXCEEDED'])
})

// The provider method has the name of an interface operation, not its role.
test('a provider method named like an operation adds nothing until installed',t => {
  const source = wraps.replace('loop : (',`service Log do step : () -> Unit end
provider loud : Log needs Console do step() = Console.print("never") end
loop : (`)
  assert.equal(check(t,source).ok,true)
})
