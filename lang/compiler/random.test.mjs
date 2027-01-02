import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { check } from '../checker/check.mjs'
import { verify } from '../verify/runner.mjs'
import { build } from './build.mjs'
import { cli } from './cli.mjs'

const app = `module App export (roll, id, code)
roll : (Int, Int) -> Int needs Random fails InvalidRange
roll(low, high) = Random.int(low, high)
id : () -> Text needs Random
id() = Random.uuid()
code : () -> Text needs Random
code() = Random.short_id()
`

function write(t,source,name = 'App') {
  const dir = mkdtempSync(join(tmpdir(),'cork-random-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  const filename = join(dir,name+'.crk')
  writeFileSync(filename,source)
  return {dir,filename}
}

async function start(t,source = app,supply) {
  const {dir,filename} = write(t,source)
  const out = join(dir,'out')
  build(filename,{out})
  const module = await import(pathToFileURL(join(out,'App.js')))
  const runtime = await import(pathToFileURL(join(out,'crk_runtime.js')))
  const application = await module.start(supply?.(module,runtime) ?? {Random:runtime.real_random})
  t.after(() => application.stop())
  return application
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const shortId = /^[0-9a-hjkmnp-tv-z]{16}$/

test('a function that uses Random must say so',t => {
  const source = 'f : () -> Text\nf() = Random.uuid()\n'
  assert.throws(() => check(source,write(t,source)),/f omits needs Random/)
})

test('an export bound can exclude Random',t => {
  const source = app.replace('export (roll, id, code)','export (roll, id needs (), code)')
  const {filename} = write(t,source)
  assert.throws(() => check(source,{filename}),/Export id requires Random/)
})

test('a program with its own Random service or InvalidRange error keeps its meaning',t => {
  for (const source of [
    'service Random do\n  pick : () -> Int\nend\nprovider one : Random do\n  pick() = 1\nend\ntest "own" with Random = one do\n  expect Random.pick() == 1\nend\n',
    'error InvalidRange(Text)\nf : () -> Int fails InvalidRange\nf() = fail InvalidRange("mine")\ntest "own" do\n  expect f() fails InvalidRange("mine")\nend\n',
    'module App export (InvalidRange, f)\nerror InvalidRange\nf : () -> Int fails InvalidRange\nf() = fail InvalidRange\n'
  ]) check(source,write(t,source))
})

test('real values stay in range, have the documented shape and differ',async t => {
  const application = await start(t)
  const huge = 10n**30n
  for (const [low,high] of [[1n,6n],[-3n,-3n],[huge,huge+5n]]) for (let i=0;i<50;i++) {
    const {tag,args:[value]} = await application.roll(low,high)
    assert.equal(tag,'Ok')
    assert.ok(value >= low && value <= high,String(value))
  }
  const ids = new Set()
  for (let i=0;i<100;i++) {
    const one = (await application.id()).args[0], two = (await application.code()).args[0]
    assert.match(one,uuid)
    assert.match(two,shortId)
    ids.add(one).add(two)
  }
  assert.equal(ids.size,200)
})

test('an empty range is a typed failure that names its bounds',async t => {
  const application = await start(t)
  assert.deepEqual(await application.roll(6n,1n),{tag:'Err',args:[{tag:'InvalidRange',args:[6n,1n]}]})
})

test('a seeded provider repeats its sequence in a host test',async t => {
  const take = async seed => {
    const application = await start(t,app,(_,runtime) => ({Random:runtime.seeded_random(seed)}))
    const values = []
    for (let i=0;i<3;i++) values.push((await application.id()).args[0],(await application.code()).args[0],(await application.roll(1n,1000000n)).args[0])
    return values
  }
  const first = await take(4)
  assert.deepEqual(await take(4),first)
  assert.notDeepEqual(await take(5),first)
  assert.equal(new Set(first).size,9)
})

const draws = `module App export (draws, together)
draws : () -> List(Text) needs Random
draws() = [Random.uuid(), Random.short_id(), Random.uuid()]
one : () -> Text needs Random, Clock
one() = do
  Clock.wait(milliseconds(1))
  Random.short_id()
end
together : () -> List(Text) needs Random, Clock
together() = concurrent([1, 2, 3], _ -> one())
test "one task" do
  expect draws() == []
end
test "several tasks" do
  expect together() == []
end
`

test('seeded runs and replay give the same sequence, including across tasks',async t => {
  const {filename} = write(t,draws)
  const run = async options => (await verify(filename,options)).checks.filter(c => c.origin === 'example')
  const drawn = checks => checks.map(c => c.comparison.left)
  const first = await run({seed:7}), again = await run({seed:7}), other = await run({seed:8})
  assert.deepEqual(first.map(c => c.status),['Failed','Failed'])
  assert.deepEqual(drawn(first),drawn(again))
  assert.notDeepEqual(drawn(first),drawn(other))
  for (const check of first) {
    assert.equal((await run({replay:check.replay}))[0].comparison.left,check.comparison.left)
    assert.equal(new Set(check.comparison.left.match(/[0-9a-z-]{16,}/g)).size,3)
  }
})

test('cork run supplies Random',async t => {
  const {filename} = write(t,'module App export (main)\nmain : () -> Int needs Random fails InvalidRange\nmain() = Random.int(5, 5)\n')
  const lines = [], output = {log:line => lines.push(line),error:line => lines.push(line)}
  assert.equal(await cli(['run',filename],output),0,lines.join('\n'))
  assert.deepEqual(lines,['5'])
})

// #67: real values come from the host's cryptographic generator, and only from it.
test('the real Random service draws every byte from the host cryptographic generator',async t => {
  const application = await start(t)
  let asked = 0
  t.mock.method(Math,'random',() => assert.fail('Math.random is not a cryptographic generator'))
  t.mock.method(globalThis.crypto,'getRandomValues',bytes => { asked += bytes.length; return bytes.fill(0) })
  assert.equal((await application.id()).args[0],'00000000-0000-4000-8000-000000000000')
  assert.equal((await application.code()).args[0],'0000000000000000')
  assert.deepEqual(await application.roll(5n,9n),{tag:'Ok',args:[5n]})
  assert.ok(asked >= 16 + 10 + 1,String(asked))
})

test('a Cork provider cannot stand in for the built-in Random',t => {
  const source = 'provider fake : Random do\n  int(a, b) = a\n  uuid() = "fake"\n  short_id() = "fake"\nend\n'
  assert.throws(() => check(source,write(t,source)),/Random is built in/)
})

test('integration checks draw from the seeded stream and replay',async t => {
  const {filename} = write(t,'error Seen(Text)\nseen : () -> Text needs Random fails Seen\nseen() = fail Seen(Random.uuid())\nintegration test "probe" do\n  expect seen() == ""\nend\n')
  const run = async options => (await verify(filename,{integration:true,...options})).checks.find(c => c.name === 'probe')
  const first = await run({seed:13}), again = await run({seed:13}), other = await run({seed:14})
  assert.match(first.reason,/Seen\("[0-9a-f-]{36}"\)/)
  assert.equal(again.reason,first.reason)
  assert.notEqual(other.reason,first.reason)
  const replayed = await run({replay:first.replay})
  assert.deepEqual([replayed.status,replayed.reason],['Failed',first.reason])
})

test('an exported InvalidRange of its own still gives valid declarations',t => {
  const {dir,filename} = write(t,`module Mix export (InvalidRange, f)
error InvalidRange(Text)
f : Int -> Int needs Random fails InvalidRange, Prelude.InvalidRange
f(x) = if x == 0 then fail InvalidRange("mine") else Random.int(x, 0)
`,'Mix')
  const out = join(dir,'out')
  build(filename,{out})
  writeFileSync(join(out,'host.mts'),`import {start, decodeInvalidRange, type InvalidRange} from './Mix.js'
import {real_random} from './crk_runtime.js'
const app = await start({Random:real_random})
const result = await app.f(1)
if (result.tag === 'Err') {
  const error = result.args[0]
  if (error.tag === 'Prelude.InvalidRange') { const low: bigint = error.args[0]; void low }
  else { const text: string = error.args[0]; void text }
}
const own: InvalidRange = decodeInvalidRange('')
const text: string = own.args[0]
void text
`)
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  const compiled = spawnSync(process.execPath,[tsc,'--noEmit','--strict','--target','es2024','--module','nodenext',
    join(out,'host.mts'),join(out,'Mix.d.ts')],{encoding:'utf8'})
  assert.equal(compiled.status,0,compiled.stdout)
})

// A program without a header keeps its own names in the declarations, as it did
// before Random joined the prelude.
const color = 'type Color do\n  Red\n  Green\nend\nf : () -> Color\nf() = Red\n'
const declared = {
  'its own InvalidRange':['InvalidRange','error InvalidRange(Text)\ng : () -> Unit fails InvalidRange\ng() = fail InvalidRange("x")\n'],
  'its own Random service':['Color','service Random do\n  int : (Int, Int) -> Int\nend\ng : () -> Int needs Random\ng() = Random.int(1, 2)\n'],
  'a type named Random':['Random','type Random = { seed: Int }\ng : () -> Random\ng() = { seed: 1 }\n'],
  'a constructor named Random':['Color','type Kind do\n  Random\nend\ng : () -> Kind\ng() = Random\n'],
  'a foreign uuid':['Color','foreign "host:ids" do\n  uuid : () -> Text needs Js fails JsError, BadData\nend\n'],
  'none of these names':['Color','']
}
for (const [what,[type,source]] of Object.entries(declared))
  test('declarations keep their names for a program with '+what,t => {
    const {dir,filename} = write(t,color+source)
    const out = join(dir,'out')
    build(filename,{out})
    writeFileSync(join(out,'host.mts'),`import type {Color, ${type} as T} from './App.js'
export type Both = [Color, T]
`)
    const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
    const compiled = spawnSync(process.execPath,[tsc,'--noEmit','--strict','--target','es2024','--module','nodenext',
      join(out,'host.mts'),join(out,'App.d.ts')],{encoding:'utf8'})
    assert.equal(compiled.status,0,compiled.stdout)
    assert.doesNotMatch(readFileSync(join(out,'App.d.ts'),'utf8'),/__Main/)
  })

test('cork run does not supply its Random for a program\'s own',async t => {
  const {filename} = write(t,'service Random do\n  uuid : () -> Text\nend\nmain : () -> Text needs Random\nmain() = Random.uuid()\n')
  const errors = []
  assert.equal(await cli(['run',filename],{log(){},error:line => errors.push(line)}),2)
  assert.match(errors.join('\n'),/missing service Random/)
})

test('a program\'s own Random and InvalidRange still run',async t => {
  const source = 'error InvalidRange(Text)\nservice Random do\n  uuid : () -> Text\nend\nprovider fixed : Random do\n  uuid() = "x"\nend\n'+
    'test "own service" with Random = fixed do\n  expect Random.uuid() == "x"\nend\n'+
    'main : () -> Unit fails InvalidRange\nmain() = fail InvalidRange("mine")\n'
  const {filename} = write(t,source)
  const {checks} = await verify(filename,{})
  assert.deepEqual(checks.filter(c => c.origin === 'example').map(c => c.status),['Passed'])
  const errors = []
  assert.equal(await cli(['run',filename],{log(){},error:line => errors.push(line)}),1)
  assert.match(errors.join('\n'),/InvalidRange\("mine"\)/)
})

test('a constructor named Random does not hide the built-in service',t => {
  const source = 'type Kind do\n  Random\nend\nf : () -> Kind\nf() = Random\ng : () -> Text needs Console, Random\ng() = Random.uuid()\n'
  assert.doesNotThrow(() => check(source,write(t,source)))
})

test('a range wider than one random request is still drawn',async t => {
  const application = await start(t)
  const high = 1n << 524296n
  const {tag,args:[value]} = await application.roll(0n,high)
  assert.equal(tag,'Ok')
  assert.ok(value >= 0n && value <= high)
})
