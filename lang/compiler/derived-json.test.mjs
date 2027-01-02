// M10 done-when 1 to 3: decoders derived from declared types for ordinary JSON.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cork = fileURLToPath(new URL('../cork',import.meta.url))

function run(t,command,files) {
  const dir = mkdtempSync(join(tmpdir(),'cork-derived-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for (const [name,source] of Object.entries(files)) writeFileSync(join(dir,name),source)
  return spawnSync(process.execPath,[cork,command,'App.crk',...command==='verify'?['--all','--fresh']:[]],
    {cwd:dir,encoding:'utf8',timeout:120000})
}
const passes = (t,source,files={})=>{
  const result = run(t,'verify',{'App.crk':source,...files})
  assert.equal(result.status,0,result.stdout+result.stderr)
}
const rejects = (t,source,message,files={})=>{
  const result = run(t,'check',{'App.crk':source,...files})
  assert.notEqual(result.status,0,'expected a check error')
  assert.match(result.stdout+result.stderr,message)
}
const head = 'module App export ()\nimport Json\n'
const quoted = value=>JSON.stringify(JSON.stringify(value))

test('one call decodes nested and recursive records, lists, Maybe, sums and numbers',t=>passes(t,head+`
type Shipping do
  Pickup
  Courier(Text)
end
type Part = { name: Text, parts: List(Part) }
type Order = { id: Int, price: Decimal, weight: Float, paid: Bool, note: Maybe(Text), shipping: List(Shipping), part: Part }

read : Text -> Result(Order, Json.Problem)
read(text) = Json.read(text)

test "a whole order" do
  part = { name: "a", parts: [{ name: "b", parts: [] }] }
  expect read(${quoted({id:7,price:1.5,weight:2.5,paid:true,note:'x',shipping:['Pickup',{Courier:'AB'}],
    part:{name:'a',parts:[{name:'b',parts:[]}]}})}) == Ok({ id: 7, price: 1.5d, weight: 2.5, paid: true, note: Some("x"), shipping: [Pickup, Courier("AB")], part: part })
end
`))

test('integers stay exact and problems carry the full path',t=>passes(t,head+`
type Line = { id: Int }
type Order = { lines: List(Line) }

read : Text -> Result(Order, Json.Problem)
read(text) = Json.read(text)

test "exact and located" do
  expect read("{\\"lines\\":[{\\"id\\":9007199254740993}]}") == Ok({ lines: [{ id: 9007199254740993 }] })
  expect read("{\\"lines\\":[{}]}") == Err(Json.Missing([Json.Key("lines"), Json.Index(0), Json.Key("id")]))
  expect read("{\\"lines\\":[{\\"id\\":\\"1\\"}]}") == Err(Json.Expected([Json.Key("lines"), Json.Index(0), Json.Key("id")], "integer"))
end
`))

test('omitted and null Maybe fields are None, unknown fields are ignored and the last key wins',t=>passes(t,head+`
type Note = { note: Maybe(Text) }

read : Text -> Result(Note, Json.Problem)
read(text) = Json.read(text)

test "one rule" do
  expect read("{}") == Ok({ note: None })
  expect read("{\\"note\\":null,\\"more\\":1}") == Ok({ note: None })
  expect read("{\\"note\\":\\"a\\",\\"note\\":\\"b\\"}") == Ok({ note: Some("b") })
end
`))

test('a field can be renamed or given a decoder, and strict mode rejects unknown fields',{ skip:'derive block: next slice' },t=>passes(t,head+`
type Order = { id: Int, cents: Int }

dollars : Json.Value -> Result(Int, Json.Problem)
dollars(value) = map(Json.as_int(value), n -> n * 100)

implement Json.FromJson(Order) derive do
  field id from "orderId"
  field cents using dollars
  strict
end

read : Text -> Result(Order, Json.Problem)
read(text) = Json.read(text)

test "declared once" do
  expect read("{\\"orderId\\":1,\\"cents\\":2}") == Ok({ id: 1, cents: 200 })
  expect read("{\\"id\\":1,\\"cents\\":2}") == Err(Json.Missing([Json.Key("orderId")]))
  expect read("{\\"orderId\\":1,\\"cents\\":2,\\"x\\":0}") == Err(Json.Expected([Json.Key("x")], "no such field"))
end
`))

const vault = `module Vault export (Pin, value, make)
import Json
opaque type Pin = { n: Int }
make : Int -> Maybe(Pin)
make(n) = if n > 999 then Some({ n: n }) else None
value : Pin -> Int
value(p) = p.n
`
const validated = `implement Json.FromJson(Pin) do
  from_json(json) = match Json.as_int(json) do
    Err(problem) -> Err(problem)
    Ok(n) -> match make(n) do
      Some(pin) -> Ok(pin)
      None -> Err(Json.Expected([], "four digit pin"))
    end
  end
end
`
const login = `module App export ()
import Json
import Vault
type Login = { pin: Vault.Pin }
read : Text -> Result(Int, Json.Problem)
read(text) = do
  result: Result(Login, Json.Problem) = Json.read(text)
  map(result, login -> Vault.value(login.pin))
end
`

test('an opaque type decodes only through the decoder its module writes',t=>{
  passes(t,login+`test "validated" do
  expect read("{\\"pin\\":1234}") == Ok(1234)
  expect read("{\\"pin\\":1}") == Err(Json.Expected([Json.Key("pin")], "four digit pin"))
end
`,{'Vault.crk':vault+validated})
  rejects(t,login,/FromJson\(.*Pin/,{'Vault.crk':vault})
})

test('an opaque type cannot be derived, outside or inside its module',{ skip:'derive block: next slice' },t=>{
  rejects(t,login,/[Oo]paque.*Pin|Pin.*[Oo]paque/,{'Vault.crk':vault+validated,
    'App.crk':login+'implement Json.FromJson(Vault.Pin) derive do end\n'})
  rejects(t,login,/[Oo]paque.*Pin|Pin.*[Oo]paque/,{'Vault.crk':vault+'implement Json.FromJson(Pin) derive do end\n'})
})

const boxDecoder = `implement Json.FromJson(Box(a)) given Json.FromJson(a) do
  from_json(json) = map(Json.from_json(json), x -> { inner: x })
end
`

test('a generic decoder reads its argument at the top, in records, in lists and in itself',t=>{
  // The generated laws cannot inhabit Box(Box(Text)), so read the authored test's own line.
  const result = run(t,'verify',{'App.crk':head+`
type Box(a) = { inner: a }
type Line = { id: Int }
type Holder = { box: Box(Int), boxes: List(Box(Line)), deep: Box(Box(Text)) }
`+boxDecoder+`
number : Text -> Result(Box(Int), Json.Problem)
number(text) = Json.read(text)

listed : Text -> Result(Box(List(Int)), Json.Problem)
listed(text) = Json.read(text)

held : Text -> Result(Holder, Json.Problem)
held(text) = Json.read(text)

test "every position" do
  expect number("1") == Ok({ inner: 1 })
  expect listed("[2]") == Ok({ inner: [2] })
  expect held(${quoted({box:3,boxes:[{id:4}],deep:'x'})}) == Ok({ box: { inner: 3 }, boxes: [{ inner: { id: 4 } }], deep: { inner: { inner: "x" } } })
  expect held(${quoted({box:'3',boxes:[],deep:'x'})}) == Err(Json.Expected([Json.Key("box")], "integer"))
end
`})
  assert.match(result.stdout,/^Passed {2}every position/m,result.stdout+result.stderr)
})

test('a generic decoder may have two parameters, further constraints, a helper or no requirement',t=>passes(t,head+`
interface Named(a) do
  name : a -> Text
end
implement Named(Int) do
  name(_) = "int"
end
type Both(a, b) = { left: a, right: b }
type Tagged(a) = { tag: Text, value: a }
type Marker(a) do Marker end
type Tree(a) do
  Leaf(a)
  Node(List(Tree(a)))
end

element : Json.Value -> Result(a, Json.Problem)
  given Json.FromJson(a)
element(json) = Json.from_json(json)

implement Json.FromJson(Both(a, b)) given Json.FromJson(a), Json.FromJson(b) do
  from_json(json) = match Json.as_array(json) do
    Ok([x, y]) -> chain(element(x), left -> map(element(y), right -> { left: left, right: right }))
    _ -> Err(Json.Expected([], "two items"))
  end
end
implement Json.FromJson(Tagged(a)) given Json.FromJson(a), Named(a) do
  from_json(json) = map(element(json), value -> { tag: name(value), value: value })
end
implement Json.FromJson(Marker(a)) do
  from_json(_) = Ok(Marker)
end
implement Json.FromJson(Tree(a)) given Json.FromJson(a) do
  from_json(json) = match Json.as_array(json) do
    Ok(_) -> map(Json.from_json(json), Node)
    Err(_) -> map(Json.from_json(json), Leaf)
  end
end

both : Text -> Result(Both(Int, Text), Json.Problem)
both(text) = Json.read(text)

tagged : Text -> Result(Tagged(Int), Json.Problem)
tagged(text) = Json.read(text)

marked : Text -> Result(Marker(Int), Json.Problem)
marked(text) = Json.read(text)

tree : Text -> Result(Tree(Int), Json.Problem)
tree(text) = Json.read(text)

test "shapes" do
  expect both("[1,\\"b\\"]") == Ok({ left: 1, right: "b" })
  expect tagged("5") == Ok({ tag: "int", value: 5 })
  expect marked("null") == Ok(Marker)
  expect tree("[1,[2]]") == Ok(Node([Leaf(1), Node([Leaf(2)])]))
end
`))

const shelf = `module Shelf export (Box(..), Sealed, open)
import Json
type Box(a) = { inner: a }
opaque type Sealed(a) = { held: a }
open : Sealed(a) -> a
open(s) = s.held
` + boxDecoder + `implement Json.FromJson(Sealed(a)) given Json.FromJson(a) do
  from_json(json) = map(Json.from_json(json), x -> { held: x })
end
`

test('imported and opaque generic decoders work, and their requirement is still checked',t=>{
  const source = head+`import Shelf
type Holder = { box: Shelf.Box(Int), sealed: Shelf.Sealed(Text) }

read : Text -> Result((Int, Text), Json.Problem)
read(text) = do
  result: Result(Holder, Json.Problem) = Json.read(text)
  map(result, h -> (h.box.inner, Shelf.open(h.sealed)))
end
`
  passes(t,source+`
test "imported" do
  expect read(${quoted({box:1,sealed:'s'})}) == Ok((1, "s"))
end
`,{'Shelf.crk':shelf})
  rejects(t,head+`import Shelf
read : Text -> Result(Shelf.Box(Int -> Int), Json.Problem)
read(text) = Json.read(text)
`,/FromJson/,{'Shelf.crk':shelf})
})

test('another generic implementation may require a decoder',t=>passes(t,head+`
interface Loads(a) do
  load : (a, Text) -> Result(a, Json.Problem)
end
type Box(a) = { inner: a }
implement Loads(Box(a)) given Json.FromJson(a) do
  load(_, text) = map(Json.read(text), x -> { inner: x })
end

test "through the requirement" do
  expect load({ inner: 0 }, "7") == Ok({ inner: 7 })
end
`))

// A decoder that reads the constant being initialized, beside one that does not.
const item = body=>`type Item do Item(Int) end
implement Json.FromJson(Item) do
  from_json(_) = ${body}
end
`
const readsFirst = 'match first do\n    Ok(_) -> Ok(Item(1))\n    Err(problem) -> Err(problem)\n  end'
const readsOther = 'Ok(Item(other))'
const constant = (declarations,type,text)=>`${head}${declarations}
first : Result(${type}, Json.Problem)
first = Json.read(${quoted(text)})

other : Int
other = 2

test "initializes" do
  expect match first do
    Ok(_) -> true
    Err(_) -> false
  end
end
`
const box = `type Box(a) = { inner: a }
implement Json.FromJson(Box(a)) given Json.FromJson(a) do
  from_json(json) = map(Json.from_json(json), x -> { inner: x })
end
`
const derivedInto = [
  ['a record field','type Order = { item: Item }','Order',{item:0}],
  ['a list','type Order = { items: List(Item) }','Order',{items:[0]}],
  ['a Maybe','type Order = { item: Maybe(Item) }','Order',{item:0}],
  ['a sum','type Order do\n  Keep(Item)\nend','Order',{Keep:0}],
  ['a pair','type Order = { items: (Int, Item) }','Order',{items:[1,0]}],
  ['a recursive type','type Order = { item: Item, next: List(Order) }','Order',{item:0,next:[]}],
  ['a growing type','type Nest(a) = { head: a, tail: Maybe(Nest(List(a))) }\ntype Order = { nest: Nest(Item) }','Order',{nest:{head:0}}],
  ['a generic decoder',box+'type Order = { box: Box(Item) }','Order',{box:0}],
  ['a generic decoder around a derived record',box+'type Line = { item: Item }\ntype Order = { box: Box(Line) }','Order',{box:{item:0}}],
]

for (const [name,types,type,text] of derivedInto)
  test(`a constant cannot reach itself through a decoder derived for ${name}`,t=>{
    rejects(t,constant(item(readsFirst)+types,type,text),/constant initialization cycle through App\.first /)
    passes(t,constant(item(readsOther)+types,type,text))
  })

test('a constant cannot reach itself through an imported type or decoder',t=>{
  const shelf = `module Shelf export (Box(..), Order(..))
import Json
${box}type Order(a) = { item: a }
`
  for (const type of ['Shelf.Box(Item)','Shelf.Order(Item)']) {
    const text = type.includes('Box') ? 0 : {item:0}
    const source = body=>constant('import Shelf\n'+item(body)+`type Holder = { held: ${type} }\n`,'Holder',{held:text})
    rejects(t,source(readsFirst),/constant initialization cycle through App\.first /,{'Shelf.crk':shelf})
    passes(t,source(readsOther),{'Shelf.crk':shelf})
  }
  // The decoder and the constant it reads are both in the imported module.
  const vault = body=>`module Vault export (Pin)
import Json
type Pin = { n: Int }
implement Json.FromJson(Pin) do
  from_json(_) = ${body}
end
type Held = { pin: Pin }
held : Result(Held, Json.Problem)
held = Json.read("{\\"pin\\":0}")
other : Int
other = 2
`
  const app = head+'import Vault\n'
  rejects(t,app,/constant initialization cycle through .*held/,{'Vault.crk':vault('match held do\n    Ok(h) -> Ok(h.pin)\n    Err(problem) -> Err(problem)\n  end')})
  passes(t,app+'test "ok" do\n  expect true\nend\n',{'Vault.crk':vault('Ok({ n: other })')})
})

test('types that ordinary JSON cannot express are rejected',t=>{
  for (const type of ['Maybe(Maybe(Int))','Int -> Int'])
    rejects(t,head+`type Box = { value: ${type} }
read : Text -> Result(Box, Json.Problem)
read(text) = Json.read(text)
`,/FromJson/)
})
