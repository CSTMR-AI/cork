// Every kind of declaration, selected, against the ways it can be referred to.
// `has` must be reached. `not` would be a wrong edge.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const cork = fileURLToPath(new URL('../cork',import.meta.url))

function project(t,files) {
  const root = mkdtempSync(join(tmpdir(),'cork-impact-matrix-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'src'))
  writeFileSync(join(root,'crk.json'),'{"version":1,"source":"src"}')
  for (const [name,text] of Object.entries(files)) writeFileSync(join(root,'src',name),text)
  return (...args)=>spawnSync(process.execPath,[cork,'impact',...args],{cwd:root,encoding:'utf8'})
}

// [selected, has, not]
function matrix(name,files,rows) {
  test(name,async t=>{
    const impact = project(t,files)
    for (const [selected,has,not = []] of rows) await t.test(selected,()=>{
      const {stdout,stderr,status} = impact(selected,'--json')
      assert.equal(status,0,stdout+stderr)
      const {facts,checks} = JSON.parse(stdout)
      const reached = [facts.callers.direct,facts.callers.transitive,facts.tables,facts.views,
        checks.laws,checks.tests,checks.contracts].flat().map(item=>item.name)
      for (const wanted of has) assert.ok(reached.includes(wanted),wanted+' missing from '+reached.join(', '))
      for (const wrong of not) assert.ok(!reached.includes(wrong),wrong+' wrongly in '+reached.join(', '))
    })
  })
}
const m = names=>names.split(' ').map(name=>'Main.'+name)

matrix('values and data',{'Main.crk':`type Ticket = { cents: Int }
type Event do
  Ticket(Int)
  Other
end
type Wrap = { inner: Ticket }
error Denied(Int)
limit : Int
limit = 5
over : Int -> Bool
over(x) = x > limit
all_over : List(Int) -> Bool
all_over(xs) = all(xs, over)
inferred : Int -> Int
inferred(x) = do
  ticket = { cents: x }
  ticket.cents
end
parameter : Ticket -> Int
parameter(t) = t.cents
result_of : Int -> Ticket
result_of(x) = { cents: x }
in_field : Wrap -> Int
in_field(w) = 1
updated : Ticket -> Ticket
updated(t) = { t | cents: 0 }
built : Int -> Event
built(n) = Ticket(n)
matched : Event -> Int
matched(e) = match e do
  Ticket(n) -> n
  Other -> 0
end
handled : Int -> Int
handled(x) = do
  outcome = attempt do
    if x > 0 then x else fail Denied(x)
  end
  match outcome do
    Ok(n) -> n
    Err(_) -> 0
  end
end
raised : Int -> Int fails Denied
raised(x) = fail Denied(x)

test "inferred" do
  expect inferred(2) == 2
end
test "raised" do
  expect raised(1) fails Denied(_)
end
`},[
  ['Main.limit',m('over all_over')],
  ['Main.over',m('all_over')],
  ['Main.Ticket',[...m('inferred parameter result_of in_field updated Wrap'),'Main.inferred (test)'],m('built matched')],
  ['Main.Event',m('built matched'),m('parameter result_of')],
  ['Main.Wrap',m('in_field'),m('parameter')],
  ['Main.Denied',[...m('handled raised'),'Main.raised (test)'],m('over')]
])

matrix('interfaces, services and providers',{'Main.crk':`type Item = { n: Int }
interface Priced(a) do
  price : a -> Int
  law "priced" for x: Int do
    expect x == x
  end
end
implement Priced(Item) do
  price(i) = i.n
end
use_price : Item -> Int
use_price(i) = price(i)
service Gate do
  permit : Int -> Bool
  close : () -> Bool
  law "open" for n: Int when n == 1 do
    expect Gate.permit(n)
  end
end
provider fixed : Gate do
  permit(n) = n > 0
  close() = true
end
contract Gate with Gate = fixed
asks : Int -> Bool needs Gate
asks(n) = Gate.permit(n)
closes : () -> Bool needs Gate
closes() = Gate.close()
wired : () -> Bool
wired() = with Gate = fixed do
  asks(1)
end

test "gate" with Gate = fixed do
  expect closes()
end
`},[
  ['Main.price',m('use_price Priced(Item)')],
  ['Main.Priced',m('use_price Priced(Item) price')],
  ['Main.Priced(Item)',[...m('use_price'),'Main.Priced priced']],
  ['Main.Item',m('use_price Priced(Item)')],
  ['Main.Gate.permit',[...m('asks fixed wired gate'),'Main.Gate open'],m('closes')],
  ['Main.Gate',[...m('asks closes fixed wired gate'),'Main.Gate[Main.fixed]','Main.Gate open']],
  ['Main.fixed',[...m('asks closes wired gate'),'Main.Gate[Main.fixed]']]
])

matrix('built-in services',{'Main.crk':`provider frozen : Clock do
  wait(d) = ()
  hold(d) = ()
  now() = 42
end
provider silent : Console do
  print(text) = ()
end
stamp : () -> Int needs Clock
stamp() = Clock.now()
say : () -> Unit needs Console
say() = Console.print("x")
delayed : () -> Int needs Clock fails Timeout
delayed() = do
  Clock.timeout(milliseconds(1)) do
    1
  end
end

test "frozen clock" with Clock = frozen do
  expect stamp() == 42
end
`},[
  ['Main.frozen',[...m('stamp delayed'),'Main.frozen clock'],m('say')],
  ['Main.silent',m('say'),m('stamp')]
])

matrix('tables and foreign functions',{'Main.crk':`module Main export (counts_view)
owns table counts
owns table names : Text
publishes view counts_view
migration counts 1 do
  counts.write(0, 0)
end
transaction bump(counts)
up : () -> Unit needs Database
up() = transaction bump do
  counts.write(0, 1)
end
setup : () -> Unit needs Database
setup() = counts.migrate()
shown : () -> Maybe(Int) needs Database
shown() = counts_view.read(0)
label : () -> Maybe(Text) needs Database
label() = names.read(0)
foreign "./host.mjs" do
  stamp : Int -> Int needs Js fails JsError, BadData
end
receipt : Int -> Int needs Js fails JsError, BadData
receipt(x) = stamp(x)
end
`},[
  ['Main.counts',m('up setup shown counts_view bump'),m('label')],
  ['Main.counts_view',m('shown'),m('up')],
  ['Main.bump',m('up shown'),m('label')],
  ['Main.counts migration 1',m('setup'),m('label')],
  ['Main.stamp',m('receipt')]
])

// The same module reaches the graph once for each root that imports it.
matrix('declarations shared by several roots',{
  'A.crk':`module A export (Token, Gate, seed, Box(..), Refused, boxed)
  opaque type Token do
    Token(Int)
  end
  type Box = { n: Int }
  error Refused
  seed : Int
  seed = 1
  boxed : Int -> Box
  boxed(n) = { n: n }
  implement Generate(Token) do
    generate(size, n) = Token(seed)
  end
  service Gate do
    pass : Token -> Bool
    law "pass" for t: Token do
      expect Gate.pass(t)
    end
  end
end
`,
  'B.crk':`module B export (copy, opened, caught)
  import A
  copy : Int
  copy = A.seed
  opened : Int -> Int
  opened(x) = A.boxed(x).n
  caught : Int -> Int fails A.Refused
  caught(x) = fail A.Refused
end
`,
  'Main.crk':`module Main export (size)
  import A
  provider fixed : A.Gate do
    pass(t) = true
  end
  contract A.Gate with A.Gate = fixed
  size : Int
  size = A.seed
end
`},[
  ['A.seed',['B.copy','Main.size','A.Gate pass','A.Gate[Main.fixed]']],
  ['A.Box',['A.boxed','B.opened']],
  ['A.Refused',['B.caught']],
  ['A.Gate.pass',['Main.fixed','A.Gate pass']],
  ['A.Token',['A.Gate.pass','A.Gate pass','Main.fixed']]
])

matrix('less direct references',{'Main.crk':`owns table rows : Int
migration rows 1 do
  rows.write(seeded, 0)
end
seeded : Int
seeded = 1
start : Int
start = 2
type Inner = { n: Int }
type Outer = { inner: Inner }
type Coin = { n: Int }
opaque type Serial do
  Serial(Int)
end
implement Generate(Serial) do
  generate(size, n) = Serial(start)
end
implement Semigroup(Coin) do
  concat(a, b) = { n: a.n + b.n }
end
holds : List(Serial) -> Bool
holds(xs) = true
law "nested" for xs: List(Serial) do
  expect holds(xs)
end
same : (Outer, Outer) -> Bool
same(a, b) = a == b
coins : Coin -> Coin
coins(a) = a <> a
interface Priced(a) do
  price : a -> Int
end
interface Ranked(a) given Priced(a) do
  rank : a -> Int
end
implement Priced(Coin) do
  price(c) = c.n
end
implement Ranked(Coin) do
  rank(c) = price(c)
end
total : a -> Int given Ranked(a)
total(x) = price(x)
totalled : Coin -> Int
totalled(c) = total(c)
service Counter do
  next : () -> Int
end
provider counting : Counter do
  state : Int = start
  next() = state.get()
end
seen : () -> Int needs Counter
seen() = Counter.next()
`},[
  ['Main.seeded',m('rows')],
  ['Main.start',['Main.Generate(Serial)','Main.nested','Main.counting']],
  ['Main.Generate(Serial)',['Main.nested']],
  ['Main.Serial',['Main.holds','Main.nested']],
  ['Main.Inner',m('same')],
  ['Main.Semigroup(Coin)',m('coins')],
  ['Main.Priced(Coin)',m('totalled Ranked(Coin)'),m('total')],
  ['Main.rank',m('Ranked(Coin)')],
  ['Main.Priced',m('Ranked total totalled')],
  ['Main.Counter.next',m('counting seen')],
  ['Main.counting',m('seen')]
])

matrix('names that travel through other modules',{
  'A.crk':`module A export (Shape(..), Refused, seed, Gate)
  type Shape do
    Dot
  end
  error Refused
  seed : Int
  seed = 1
  service Gate do
    pass : () -> Bool
  end
end
`,
  'B.crk':`module B export (A, asks)
  import A
  asks : () -> Bool needs A.Gate
  asks() = A.Gate.pass()
end
`,
  'Main.crk':`module Main export (size)
  import B
  import A (seed)
  size : Int
  size = seed
  dotted : B.A.Shape -> Int
  dotted(s) = match s do
    B.A.Dot -> B.A.seed
  end
  safe : () -> Int
  safe() = do
    outcome = attempt do
      if size > 0 then size else fail B.A.Refused
    end
    match outcome do
      Ok(n) -> n
      Err(_) -> 1
    end
  end
  swallow : () -> Int
  swallow() = do
    outcome = attempt do
      if size > 0 then size else fail B.A.Refused
    end
    match outcome do
      Ok(n) -> n
      Err(B.A.Refused) -> 1
    end
  end
end
`},[
  ['A.seed',['Main.size','Main.dotted']],
  ['A.Shape',['Main.dotted']],
  ['A.Refused',['Main.safe','Main.swallow']],
  ['A.Gate',['B.asks']],
  ['A.Gate.pass',['B.asks']]
])

test('a title with a line break stays on one line of the text report',t=>{
  const impact = project(t,{'Main.crk':'step : Int\nstep = 1\ntest "two\\nlines" do\n  expect step == 1\nend\n'})
  const {stdout,status} = impact('Main.step')
  assert.equal(status,0)
  assert.ok(stdout.includes('Main.two\\nlines'),stdout)
  assert.ok(!/^lines/m.test(stdout),stdout)
})
