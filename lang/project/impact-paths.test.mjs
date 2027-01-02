// The graph end to end: one path to each affected declaration, from the
// checked syntax and from what the checker recorded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { load } from './impact-graph.fixture.mjs'
import { project, plan } from './project.mjs'

const source = `opaque type Coin do Coin(Int) end
type Box do Box(Coin) end
fee : Int
fee = 1
implement Generate(Coin) do
  generate(s, n) = Coin(fee)
end
pay : () -> Int given Generate(Box)
pay() = do
  b: Box = generate(seed: 1, size: 2)
  match b do
    Box(Coin(x)) -> x
  end
end
total : () -> Int
total() = pay() + 1
`

test('a change is reported along one path, through a recorded decision and a call',t=>{
  const reached = load(t,{'Main.crk':source}).reach('Main.fee')
  // Nothing in `pay` names the generator: the checker recorded it. `total`
  // carries the dictionary at its call, so its shortest path skips `pay`.
  assert.deepEqual(reached.get('Main.pay').path.map(step=>step.name),['Main.fee','Main.Generate(Coin)','Main.pay'])
  assert.deepEqual(reached.get('Main.total').path.map(step=>step.name),['Main.fee','Main.Generate(Coin)','Main.total'])
  assert.equal(reached.get('Main.pay').conservative,false)
})

test('a project plan records decisions only when asked',t=>{
  const root = mkdtempSync(join(tmpdir(),'cork-plan-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'src'))
  writeFileSync(join(root,'crk.json'),'{"version":1,"source":"src"}')
  writeFileSync(join(root,'src','Main.crk'),source)
  assert.equal(plan(project(root)).checked[0].graph.decisions,undefined)
  assert.ok(plan(project(root),{decisions:true}).checked[0].graph.decisions.length)
})

// The paths an initializer can take (§3.1): a chosen implementation, an
// inherited operation, a supplied method, provider state and a derived
// generator. Each constant must be reported when what it reads changes.
test('a change reaches the constants whose initializers can read it',t=>{
  const {reach} = load(t,{'Main.crk':`type Box = { coin: Coin }
opaque type Coin do Coin(Int) end
seed : Int
seed = 1
implement Generate(Coin) do
  generate(s, n) = Coin(seed)
end
interface Read(a) do
  read : a -> Int
end
interface Deep(a) given Read(a) do
  deep : a -> Int
end
implement Read(Bool) do
  read(_) = seed
end
implement Deep(Bool) do
  deep(x) = read(x)
end
service Store do get : () -> Int end
provider method : Store do get() = seed end
provider held : Store do
  state : Int = seed
  get() = state.get()
end
inherited : Int
inherited = deep(true)
supplied : Int
supplied = with Store = method do Store.get() end
stateful : Int
stateful = with Store = held do 0 end
boxed : Box
boxed = generate(seed: 1, size: 1)
`})
  const reached = reach('Main.seed')
  for (const name of ['inherited','supplied','stateful','boxed'])
    assert.ok(reached.has('Main.'+name),name+' missing from '+[...reached.keys()].join(', '))
})
