// Every path that reaches generic code needing a decoder passes it the type.
// Two things carry it: a named function whose `given` names the type variable,
// and a generic implementation of Json.FromJson, with the closures written in
// either, and in the laws of an interface that inherits one. cork check refuses
// every other way to need one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildWorker } from '../playground/build.mjs'
import { workerRunner } from '../playground/test-worker.mjs'

const cork = fileURLToPath(new URL('../cork',import.meta.url))

function project(t,files) {
  const dir = mkdtempSync(join(tmpdir(),'cork-decoder-paths-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for (const [name,source] of Object.entries(files)) writeFileSync(join(dir,name),source)
  return (...args)=>spawnSync(process.execPath,args,{cwd:dir,encoding:'utf8',timeout:120000})
}

const shelf = `module Shelf export (Wrap(..), load)
import Json
type Wrap(a) = { held: a }
implement Json.FromJson(Wrap(a)) given Json.FromJson(a) do
  from_json(json) = map(Json.from_json(json), x -> { held: x })
end
load : Text -> Result(a, Json.Problem)
  given Json.FromJson(a)
load(text) = Json.read(text)
`

const app = `module App export (main)
import Json
import Shelf

type Box(a) = { inner: a }
type Pin = { n: Int }
type Holder = { box: Box(Int) }
implement Json.FromJson(Box(a)) given Json.FromJson(a) do
  from_json(json) = map(Json.from_json(json), x -> { inner: x })
end

interface Source(a) given Json.FromJson(a) do
  source : a -> Text
end
interface Deep(a) given Source(a) do
  deep : a -> Text
end
implement Source(Pin) do source(_) = "pin" end
implement Deep(Pin) do deep(_) = "deep" end

direct : Text -> Result(Box(Int), Json.Problem)
direct(text) = Json.read(text)

walked : Text -> Result(Holder, Json.Problem)
walked(text) = Json.read(text)

named : Text -> Result(a, Json.Problem)
  given Json.FromJson(a)
named(text) = Json.read(text)

parent : (a, Text) -> Result(a, Json.Problem)
  given Source(a)
parent(_, text) = Json.read(text)

grandparent : (a, Text) -> Result(a, Json.Problem)
  given Deep(a)
grandparent(_, text) = Json.read(text)

apply : (a, Json.Value -> Result(b, Json.Problem), Json.Value) -> Result(b, Json.Problem)
  given Json.FromJson(a)
apply(_, f, value) = f(value)

lambda : Json.Value -> Result(a, Json.Problem)
  given Json.FromJson(a)
lambda(value) = apply("same name", v -> Json.from_json(v), value)

closure : () -> (Json.Value -> Result(a, Json.Problem))
  given Json.FromJson(a)
closure() = v -> Json.from_json(v)

nested : Text -> Result(List(a), Json.Problem)
  given Json.FromJson(a)
nested(text) = named(text)

passed : Json.Value -> Result(Pin, Json.Problem)
passed(value) = apply(1, Json.from_json, value)

closed : Text -> Result(Int, Json.Problem)
closed(text) = do
  decode: Json.Value -> Result(Int, Json.Problem) = closure()
  chain(Json.parse(text), decode)
end

type Pick(a) = { held: a }
implement Json.FromJson(Pick(a)) given Json.FromJson(a) do
  from_json(json) = apply(1, v -> map(apply("text", w -> Json.from_json(w), v), x -> { held: x }), json)
end

service Store do
  load : Text -> Result(Box(Int), Json.Problem)
end
provider memory : Store do
  load(text) = named(text)
end

main : () -> Text
main() = with Store = memory do
  one: Result(Box(Int), Json.Problem) = direct("1")
  two: Result(Holder, Json.Problem) = walked("{\\"box\\":2}")
  three: Result(Box(Int), Json.Problem) = named("3")
  four: Result(Pin, Json.Problem) = parent({ n: 0 }, "{\\"n\\":4}")
  five: Result(Pin, Json.Problem) = grandparent({ n: 0 }, "{\\"n\\":5}")
  six: Result(Box(Int), Json.Problem) = chain(Json.parse("6"), lambda)
  eight: Result(List(Box(Int)), Json.Problem) = nested("[8]")
  nine: Result(Pin, Json.Problem) = chain(Json.parse("{\\"n\\":9}"), passed)
  ten: Result(Box(Int), Json.Problem) = Shelf.load("10")
  eleven: Result(Shelf.Wrap(Int), Json.Problem) = Json.read("11")
  twelve: Result(Pick(Int), Json.Problem) = Json.read("12")
  thirteen: Result(Box(Int), Json.Problem) = Store.load("13")
  text_join([
    show(map(one, b -> b.inner)), show(map(two, h -> h.box.inner)), show(map(three, b -> b.inner)),
    show(map(four, p -> p.n)), show(map(five, p -> p.n)), show(map(six, b -> b.inner)), show(closed("7")),
    show(map(eight, xs -> map(xs, b -> b.inner))), show(map(nine, p -> p.n)), show(map(ten, b -> b.inner)),
    show(map(eleven, w -> w.held)), show(map(twelve, p -> p.held)), show(map(thirteen, b -> b.inner))
  ], with_separator: " ")
end
`

// One row for each item of main's answer, in order.
const rows = [
  ['a direct call of a generic decoder','Ok(1)'],
  ['a derived record that holds one','Ok(2)'],
  ['a function given a decoder','Ok(3)'],
  ['a requirement inherited from a parent interface','Ok(4)'],
  ['a requirement inherited from a grandparent interface','Ok(5)'],
  ['a lambda passed to a function with a same-named variable','Ok(6)'],
  ['a closure returned from its function','Ok(7)'],
  ['a caller with a same-named variable','Ok([8])'],
  ['a decoder passed as a value','Ok(9)'],
  ['an imported function and decoder','Ok(10)'],
  ['an imported generic type','Ok(11)'],
  ['a closure written in a generic decoder','Ok(12)'],
  ['a provider method','Ok(13)'],
]

test('cork run and the compiled module pass the type along every supported path',t=>{
  const node = project(t,{'App.crk':app,'Shelf.crk':shelf,
    'host.mjs':"import {main} from './out/App.js'\nprocess.stdout.write(await main())\n"})
  const run = node(cork,'run','App.crk')
  assert.equal(run.status,0,run.stdout+run.stderr)
  const build = node(cork,'build','App.crk')
  assert.equal(build.status,0,build.stdout+build.stderr)
  const compiled = node('host.mjs')
  assert.equal(compiled.status,0,compiled.stderr)
  // run shows the Text that main returns, and the host gets the Text itself.
  for (const output of [JSON.parse(run.stdout),compiled.stdout])
    assert.equal(output,rows.map(r=>r[1]).join(' '),rows.map(r=>r[0]).join(', '))
})

test('cork verify passes the type along the same paths',t=>{
  const node = project(t,{'App.crk':app+`
test "paths" do
  expect main() == "${rows.map(r=>r[1]).join(' ')}"
end
`,'Shelf.crk':shelf})
  const result = node(cork,'verify','App.crk','--all','--fresh')
  assert.match(result.stdout,/^Passed {2}paths/m,result.stdout+result.stderr)
})

test('a law keeps its types in the closures it writes',t=>{
  const node = project(t,{'App.crk':`module App export ()
import Json
apply : (a, Json.Value -> Result(c, Json.Problem), Json.Value) -> Result(c, Json.Problem)
  given Json.FromJson(a)
apply(_, f, value) = f(value)
interface Reads(a) given Json.FromJson(a), Eq(a) do
  sample : a -> Text
  law "reads its sample" for x: a do
    decoded: Result(a, Json.Problem) =
      chain(Json.parse(sample(x)), v -> apply("text", w -> Json.from_json(w), v))
    expect decoded == Ok(x)
  end
end
implement Reads(Int) do
  sample(x) = show(x)
end
`})
  const result = node(cork,'verify','App.crk','--all','--fresh')
  assert.match(result.stdout,/^Sampled {2}App\.Reads\(Int\) reads its sample/m,result.stdout+result.stderr)
})

test('the playground passes the type along',async ()=>{
  const run = workerRunner(await buildWorker())
  // The playground takes one file, so leave out what comes from Shelf.
  const single = app.replace('import Shelf\n','').replace(/ {2}ten: .*\n {2}eleven: .*\n/,'')
    .replace('show(map(ten, b -> b.inner)),','').replace('show(map(eleven, w -> w.held)),','')
  const result = await run(single)
  assert.equal(JSON.parse(result.value),rows.filter(r=>!r[0].startsWith('an imported')).map(r=>r[1]).join(' '),
    JSON.stringify(result))
})

const head = `module App export ()
import Json
type Box(a) = { inner: a }
interface Source(a) given Json.FromJson(a) do
  source : a -> Text
end
interface Deep(a) given Source(a) do
  deep : a -> Text
end
`
const generic = (interfaceName,method,requirement)=>
  `implement ${interfaceName}(Box(a)) given ${requirement} do\n  ${method}\nend\n`
const operator = (interfaceName,method)=>
  generic(interfaceName,method,`${interfaceName}(a), Json.FromJson(a)`)

const refused = [
  ['a generic implementation with a direct requirement',
    'interface Loads(a) do\n  load : a -> Text\nend\n'+generic('Loads','load(_) = "x"','Json.FromJson(a)')],
  ['a generic implementation with a parent requirement',generic('Source','source(_) = "x"','Source(a)')],
  ['a generic implementation with a grandparent requirement',
    generic('Source','source(_) = "x"','Source(a)')+generic('Deep','deep(_) = "x"','Deep(a)')],
  ['an implementation that requires an interface with a decoder',
    'interface Loads(a) do\n  load : a -> Text\nend\n'+generic('Loads','load(_) = "x"','Source(a)')],
  // Eq is derived for transparent types, so only an opaque one can implement it.
  ['==','opaque type Seal(a) = { held: a }\nimplement Eq(Seal(a)) given Eq(a), Json.FromJson(a) do\n  equal(_, _) = true\nend\n'],
  ['<=',operator('Ord','lte(_, _) = true')],
  ['<>',operator('Semigroup','concat(x, _) = x')],
  ['a named method with its own requirement',
    'interface Reads(a) do\n  reads : (a, b) -> b given Json.FromJson(b)\nend\n'],
  ['a service method','service Reader do\n  load : a -> a given Json.FromJson(a)\nend\n'],
  ['a constant with a requirement',
    'pinned : Result(a, Json.Problem)\n  given Json.FromJson(a)\npinned = Json.read("1")\n'],
  ['a requirement on a type that contains a variable',
    'load : a -> a\n  given Json.FromJson(List(a))\nload(x) = x\n'],
]

test('cork check refuses every path that cannot carry the type',async t=>{
  for (const [name,declaration] of refused) await t.test(name,t=>{
    const result = project(t,{'App.crk':head+declaration})(cork,'check','App.crk')
    assert.notEqual(result.status,0,'expected a check error')
    assert.match(result.stdout+result.stderr,/cannot (pass|receive) the type a decoder needs/)
  })
})
