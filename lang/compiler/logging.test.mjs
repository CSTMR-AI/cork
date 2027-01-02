import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { check } from '../checker/check.mjs'
import { verify } from '../verify/runner.mjs'
import { build } from './build.mjs'

const billing = `module Billing export (refund, note)
import Logging (Log, Level(..), Field(..))

module Audit export (record)
  import Logging (Log, Level(..), Field(..))
  record : Int -> Unit needs Log
  record(id) = Log.write(Debug, "recorded", [IntField("order", id)])
end

refund : (Int, Text) -> Unit needs Log
refund(id, card) = do
  Log.write(Info, "refunded", [IntField("order", id), Sensitive("card", card), BoolField("partial", false), DecimalField("rate", 1.5d)])
  Audit.record(id)
end
note : Text -> Unit needs Log
note(text) = do
  Log.write(Warning, text, [TextField("__proto__", "x"), TextField("msg", text)])
  Log.write(Error, text, [])
end
`

function write(t,source,name = 'Billing') {
  const dir = mkdtempSync(join(tmpdir(),'cork-log-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const filename = join(dir,name+'.crk')
  writeFileSync(filename,source)
  return {dir,filename}
}

async function load(t,source = billing) {
  const {dir,filename} = write(t,source)
  const out = join(dir,'out')
  build(filename,{out})
  const from = name => import(pathToFileURL(join(out,name)))
  return {out,module:await from('Billing.js'),runtime:await from('crk_runtime.js')}
}

test('a host sink receives levels, the emitting module and typed fields, without sensitive values',async t => {
  const {module,runtime} = await load(t)
  const entries = []
  const app = await module.start({Log:runtime.log_sink(entry => entries.push(entry))})
  t.after(() => app.stop())
  await app.refund(9007199254740993n,'4111 1111 1111 1111')
  await app.note('hello')
  assert.deepEqual(entries,[
    {level:'info',module:'Billing',message:'refunded',fields:[{name:'order',value:9007199254740993n},
      {name:'card',value:'[redacted]'},{name:'partial',value:false},{name:'rate',value:'1.5'}]},
    {level:'debug',module:'Billing.Audit',message:'recorded',fields:[{name:'order',value:9007199254740993n}]},
    {level:'warning',module:'Billing',message:'hello',fields:[{name:'__proto__',value:'x'},{name:'msg',value:'hello'}]},
    {level:'error',module:'Billing',message:'hello',fields:[]}
  ])
  assert.ok(!JSON.stringify(entries,(_,v) => typeof v === 'bigint' ? String(v) : v).includes('4111'))
})

test('real_log writes one JSON line for each entry to standard error',async t => {
  const {out} = await load(t)
  const script = `import { start } from './Billing.js'
import { real_log } from './crk_runtime.js'
const app = await start({Log:real_log})
await app.refund(7n,'secret-card')
await app.stop()`
  writeFileSync(join(out,'host.mjs'),script)
  const result = (await import('node:child_process')).spawnSync(process.execPath,[join(out,'host.mjs')],{encoding:'utf8'})
  assert.equal(result.stdout,'')
  const lines = result.stderr.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(lines.map(l => [l.level,l.module,l.fields[0].value]),[['info','Billing','7'],['debug','Billing.Audit','7']])
  assert.ok(!result.stderr.includes('secret-card'))
})

const checked = `module Billing export (refund)
import Logging (Log, Level(..), Field(..))
refund : Int -> Unit needs Log
refund(id) = Log.write(Info, "refunded", [IntField("order", id), Sensitive("card", "4111")])
test "entries are recorded" do
  refund(7)
  expect snapshot(Log) == []
end
`

test('a Cork test reads the recorded entries',async t => {
  const report = await verify(write(t,checked).filename)
  const failed = report.checks.find(c => c.origin === 'example')
  assert.equal(failed.comparison.left,String.raw`["info Billing \"refunded\" order=7 card=[redacted]"]`)
})

test('logging needs Log, and an opaque value is not a field',t => {
  const missing = checked.replace(' needs Log','')
  assert.throws(() => check(missing,write(t,missing)),/omits needs/)
  const opaque = `module Billing export (f, Card)
import Logging (Log, Level(..), Field(..))
opaque type Card do
  Card(Text)
end
f : Card -> Unit needs Log
f(card) = Log.write(Info, "x", [TextField("card", card)])
`
  assert.throws(() => check(opaque,write(t,opaque)),/type mismatch|expected Text|Card/)
})

test("a program's own Logging module and Log service keep their meaning",async t => {
  const own = `module Billing export (f)
service Log do
  write : Text -> Unit
end
provider quiet : Log do
  write(_) = ()
end
f : () -> Unit
f() = with Log = quiet do Log.write("x") end
`
  const {module} = await load(t,own)
  assert.equal(module.f(),null)
})

test('redaction happens at the host: a Cork provider receives the value, sinks and snapshot(Log) do not',async t => {
  const source = `module Billing export (shipped)
import Logging (Log, Level(..), Field(..))
emit : () -> Unit needs Log
emit() = Log.write(Info, "charged", [Sensitive("card", "4111")])

provider seen : Log do
  state : List(Field) = []
  write(_, _, fields) = state.put(fields)
end

shipped : () -> Unit needs Log
shipped() = emit()

test "a provider in the program receives the value" do
  received = with Log = seen do
    emit()
    snapshot(Log)
  end
  expect received == [Sensitive("card", "4111")]
end
test "the recorded entries are redacted" do
  emit()
  expect snapshot(Log) == ["info Billing \\"charged\\" card=[redacted]"]
end
`
  const {filename} = write(t,source)
  const report = await verify(filename,{fresh:true})
  assert.deepEqual(report.checks.filter(c => c.origin === 'example').map(c => c.status),['Passed','Passed'])
})

test('a field name cannot start another line in snapshot(Log)',async t => {
  const source = `module Billing export ()
import Logging (Log, Level(..), Field(..))
test "a name that needs quoting is quoted" do
  Log.write(Info, "m", [IntField("a\\nerror Other \\"forged\\"", 1), IntField("b c=2", 3), IntField("user.id", 4)])
  expect snapshot(Log) == ["info Billing \\"m\\" \\"a\\\\nerror Other \\\\\\"forged\\\\\\"\\"=1 \\"b c=2\\"=3 user.id=4"]
end
`
  const {filename} = write(t,source)
  const report = await verify(filename,{fresh:true})
  assert.deepEqual(report.checks.filter(c => c.origin === 'example').map(c => c.status),['Passed'])
})

// The playground opens a library example as module Main.
test('the Logging reference example passes under any module name',async t => {
  const example = readFileSync(new URL('../examples/reference/LoggingExamples.crk',import.meta.url),'utf8')
  const report = await verify(write(t,example.replace('module LoggingExamples','module Main'),'Main').filename,{fresh:true})
  assert.deepEqual(report.checks.filter(c => c.origin === 'example').map(c => c.status),['Passed'])
})

// The host token is for the bundled module. A program's own module of the same
// name declares a different service under the same supply key.
test('a local Logging module does not take the host log',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-own-log-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'Logging.crk'),`module Logging export (Log, quiet)
service Log do
  write : Text -> Unit
end
provider quiet : Log do
  write(_) = ()
end
`)
  writeFileSync(join(dir,'App.crk'),`module App export (f)
import Logging (Log)
f : () -> Unit needs Log
f() = Log.write("x")
`)
  build(join(dir,'App.crk'),{out:join(dir,'out')})
  const from = name => import(pathToFileURL(join(dir,'out',name)))
  const [{start},{quiet},runtime] = await Promise.all(['App.js','Logging.js','crk_runtime.js'].map(from))
  for (const token of [runtime.real_log,runtime.log_sink(() => {})])
    await assert.rejects(start({Log:token}),{name:'TypeError',message:'invalid provider for Logging.Log'})
  const app = await start({'Logging.Log':quiet})
  t.after(() => app.stop())
  assert.equal((await app.f()).tag,'Ok')
  if (!process.env.CRK_TSC) return
  writeFileSync(join(dir,'out','client.mts'),`import { start } from './App.js'
import { quiet } from './Logging.js'
import { real_log } from './crk_runtime.js'
await start({ Log: quiet })
// @ts-expect-error The host log is the bundled module's.
await start({ Log: real_log })
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext',join(dir,'out','client.mts')],
    {encoding:'utf8'})
})

test('the bundled Log takes the host or a Cork provider under either key',async t => {
  const {out,module,runtime} = await load(t,`module Billing export (f, seen)
import Logging (Log, Level(..), Field(..))
provider seen : Log do
  write(_, _, _) = ()
end
f : () -> Unit needs Log
f() = Log.write(Info, "x", [])
`)
  for (const supply of [{Log:runtime.real_log},{'Logging.Log':module.seen}])
    await (await module.start(supply)).stop()
  await assert.rejects(module.start({}),{message:'missing Logging.Log'})
  if (!process.env.CRK_TSC) return
  writeFileSync(join(out,'client.mts'),`import { start, seen } from './Billing.js'
import { real_log, log_sink } from './crk_runtime.js'
await start({ Log: real_log })
await start({ 'Logging.Log': log_sink(() => {}) })
await start({ Log: seen })
// @ts-expect-error Log is needed.
await start({})
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext',join(out,'client.mts')],
    {encoding:'utf8'})
})

// Escaping a few characters is not enough. A reader may break a line at, or act
// on, any control character or line or paragraph separator.
const unsafe = /[\p{Cc}\p{Zl}\p{Zp}]/u
const every = Array.from({length:0x10000},(_,n) => String.fromCharCode(n)).filter(c => unsafe.test(c)).join('')
function entry({run,$logger,tag},options,text) {
  return run(function* (env) {
    yield* $logger(env,'Log.write','M')(env,tag('Info'),text,[tag('TextField',text,text)])
  },[],options)
}

test('no line of the log has a control or separator character',async t => {
  const {runtime} = await load(t)
  assert.equal(every.length,67)
  const report = {seed:1}
  entry(runtime,{report},every)
  assert.ok(!unsafe.test(report.log[0]),JSON.stringify(report.log[0]))
  const written = []
  t.mock.method(console,'error',line => written.push(line))
  entry(runtime,{},every)
  assert.ok(!unsafe.test(written[0]),JSON.stringify(written[0]))
  assert.deepEqual(JSON.parse(written[0]).fields,[{name:every,value:every}])
})

test('a sink that returns a promise is a defect, and its rejection is handled',async t => {
  const {module,runtime} = await load(t)
  const app = await module.start({Log:runtime.log_sink(async () => { throw new Error('later') })})
  t.after(() => app.stop())
  await assert.rejects(app.note('x'),{name:'CrkDefect',message:'the log sink must not return a promise'})
})

// The mark that keeps the host log apart is internal. No key or message that a
// person reads or writes has it, and the public names work wherever the service
// can arrive, also through providers that the application was built without.
const layers = {
  'Svc.crk':`module Svc export (Audit, Trail)
service Audit do
  note : () -> Unit
end
service Trail do
  mark : () -> Unit
end
`,
  'App.crk':`module App export (f)
import Svc (Audit)
f : () -> Unit needs Audit
f() = Audit.note()
`,
  'Deep.crk':`module Deep export (trail)
import Svc (Trail)
import Logging (Log, Level(..), Field(..))
provider trail : Trail needs Log do
  mark() = Log.write(Info, "through", [])
end
`,
  'Impl.crk':`module Impl export (direct, through)
import Svc (Audit, Trail)
import Logging (Log, Level(..), Field(..))
provider direct : Audit needs Log do
  note() = Log.write(Info, "direct", [])
end
provider through : Audit needs Trail do
  note() = Trail.mark()
end
`
}
async function layered(t) {
  const dir = mkdtempSync(join(tmpdir(),'cork-log-layers-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  for (const [name,source] of Object.entries(layers)) writeFileSync(join(dir,name),source)
  const out = join(dir,'out')
  // The application is built last, so that its declarations know nothing of Logging.
  for (const name of ['Deep.crk','Impl.crk','App.crk']) build(join(dir,name),{out})
  const from = name => import(pathToFileURL(join(out,name)))
  const [app,impl,deep,runtime] = await Promise.all(['App.js','Impl.js','Deep.js','crk_runtime.js'].map(from))
  return {dir,out,app,impl:{...impl,...deep},runtime}
}

test('a provider brings the host log to an application built without it',async t => {
  const {app,impl,runtime} = await layered(t)
  const entries = [], log = runtime.log_sink(entry => entries.push(entry.message))
  for (const supply of [{Audit:impl.direct,Log:log},{'Svc.Audit':impl.through,'Svc.Trail':impl.trail,'Logging.Log':log}]) {
    const started = await app.start(supply)
    assert.equal((await started.f()).tag,'Ok')
    await started.stop()
  }
  assert.deepEqual(entries,['direct','through'])
  await assert.rejects(app.start({Audit:impl.direct}),{message:'missing Logging.Log'})
  await assert.rejects(app.start({Audit:impl.through,Trail:impl.trail}),{message:'missing Logging.Log'})
  await assert.rejects(app.start({Audit:impl.direct,Log:runtime.real_clock}),{message:'invalid provider for Logging.Log'})
})

test('strict TypeScript takes the public keys of a log that a provider needs',{skip:!process.env.CRK_TSC},async t => {
  const {out} = await layered(t)
  writeFileSync(join(out,'client.mts'),`import { start } from './App.js'
import { direct, through } from './Impl.js'
import { trail } from './Deep.js'
import { real_log } from './crk_runtime.js'
await start({ Audit: direct, Log: real_log })
await start({ 'Svc.Audit': direct, 'Logging.Log': real_log })
await start({ Audit: through, Trail: trail, Log: real_log })
await start({ 'Svc.Audit': through, 'Svc.Trail': trail, 'Logging.Log': real_log })
// @ts-expect-error The internal name is not a key.
await start({ Audit: direct, 'Log#host': real_log })
// @ts-expect-error Nor is the qualified one.
await start({ Audit: direct, 'Logging.Log#host': real_log })
// @ts-expect-error The log is needed.
await start({ Audit: through, Trail: trail })
`)
  execFileSync(process.env.CRK_TSC,['--strict','--noEmit','--target','ES2022','--module','NodeNext',join(out,'client.mts')],
    {encoding:'utf8'})
})

test('reports, cards and diagnostics name the log without its mark',async t => {
  const {dir} = await layered(t)
  const cork = fileURLToPath(new URL('../cork',import.meta.url))
  const {spawnSync} = await import('node:child_process')
  writeFileSync(join(dir,'Bad.crk'),`module Bad export (g needs ())
import Logging (Log, Level(..), Field(..))
g : () -> Unit needs Log
g() = Log.write(Info, "x", [])
`)
  for (const args of [['check','Impl.crk','--json'],['card','Impl.crk'],['check','Bad.crk','--json'],['check','Bad.crk'],['build','Impl.crk','--json'],['interop','Impl.crk'],['explore','Impl.crk','--json']]) {
    const {stdout,stderr} = spawnSync(process.execPath,[cork,...args],{cwd:dir,encoding:'utf8'})
    assert.match(stdout+stderr,/Log|Impl/,args.join(' '))
    assert.ok(!(stdout+stderr).includes('#host'),args.join(' '))
  }
})

test('a sink cannot pass a failure into the program',async t => {
  const {module,runtime} = await load(t,`module Billing export (f)
import Logging (Log, Level(..), Field(..))
f : () -> Unit needs Log, Clock fails Timeout
f() = Clock.timeout(seconds(1)) do
  Log.write(Info, "x", [])
end
`)
  const sink = () => { throw new runtime.Failure({tag:'Timeout',args:[]}) }
  const app = await module.start({Log:runtime.log_sink(sink),Clock:runtime.real_clock})
  t.after(() => app.stop())
  await assert.rejects(app.f(),{name:'CrkDefect'})
})
