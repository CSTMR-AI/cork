import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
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
  assert.throws(() => check(source,write(t,source)),{code:'MISSING_EFFECT'})
})

test('an export bound can exclude Random',t => {
  const source = app.replace('export (roll, id, code)','export (roll, id needs (), code)')
  const {filename} = write(t,source)
  assert.throws(() => check(source,{filename}),{code:'CAPABILITY_EXCEEDED'})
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

test('a Cork provider can replace the host generator',async t => {
  const source = app+'provider fixed : Random do\n  int(low, _) = low\n  uuid() = "u"\n  short_id() = "s"\nend\ntest "fixed" with Random = fixed do\n  expect id() == "u"\n  expect roll(4, 9) == 4\nend\n'
  const report = await verify(write(t,source).filename)
  assert.equal(report.ok,true,JSON.stringify(report.checks))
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
test "show" do
  Console.print(show(draws()))
  Console.print(show(together()))
  expect snapshot(Console) == []
end
`

test('seeded runs and replay give the same sequence, including across tasks',async t => {
  const {filename} = write(t,draws)
  const run = async options => (await verify(filename,options)).checks.find(c => c.name.endsWith('show'))
  const first = await run({seed:7}), again = await run({seed:7}), other = await run({seed:8})
  assert.equal(first.status,'Failed')
  assert.deepEqual(first.console,again.console)
  assert.notDeepEqual(first.console,other.console)
  assert.deepEqual((await run({replay:first.replay})).console,first.console)
  assert.equal(new Set(first.console.join('').match(/[0-9a-z-]{16,}/g)).size,6)
})

test('cork run supplies Random',async t => {
  const {filename} = write(t,'module App export (main)\nmain : () -> Int needs Random fails InvalidRange\nmain() = Random.int(5, 5)\n')
  const lines = [], output = {log:line => lines.push(line),error:line => lines.push(line)}
  assert.equal(await cli(['run',filename],output),0,lines.join('\n'))
  assert.deepEqual(lines,['5'])
})
