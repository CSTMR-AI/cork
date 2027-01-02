import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync,existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { audited } from './cache.mjs'

function project(t) {
  const dir = mkdtempSync(join(tmpdir(),'crk-audit-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'input.crk')
  const write = text => writeFileSync(file,text)
  const run = options => audited(file,{cases:3,...options})
  return {dir,write,run,cache:join(dir,'.crk-cache')}
}

const source = `price : Int -> Int
price(n) = n + 1
test "indirect" do expect if true then true else price(1) == 2 end
test "independent" do expect true end`

test('independently audit positives, including untaken branches, with the exact budgets',async t => {
  const {write,run} = project(t)
  write(source)
  const cold = await run()
  if (process.env.CI) return assert.equal(cold.cache,undefined)
  assert.equal(cold.cache.hits,0)
  write('# revised comment\n'+source)
  const warm = await run()
  assert.equal(warm.cache.hits,cold.checks.length)
  assert.equal(warm.checks[0].provenance.revision,cold.revision)
  write(source.replace('+ 1','+ 2'))
  const edit = await run()
  assert.equal(edit.checks[0].provenance,undefined)
  assert.equal(edit.checks[1].provenance.audited,true)
  assert.equal((await run({maxFrames:500})).cache.hits,0)
  assert.equal((await run({seed:17})).cache.hits,0)
  assert.equal((await run({fresh:true})).cache,undefined)
})

test('a mismatching positive fails and quarantines the cache', {skip:!!process.env.CI},async t => {
  const {write,run,cache} = project(t)
  write(source)
  await run()
  const path = join(cache,readdirSync(cache)[0])
  const entries = JSON.parse(readFileSync(path))
  Object.values(entries)[0].check.accepted++
  writeFileSync(path,JSON.stringify(entries))
  const mismatch = await run()
  assert.equal(mismatch.ok,false)
  assert.equal(mismatch.cache.mode,'mismatch')
  assert.equal((await run()).cache.mode,'quarantined')
})

test('failures, integration checks and foreign projects do not populate local caches',async t => {
  const {dir,write,run,cache} = project(t)
  write('test "bad" do expect false end')
  assert.equal((await run()).ok,false)
  assert.ok(!existsSync(cache) || !readdirSync(cache).length)
  write('integration test "real" do expect true end')
  assert.equal((await run({integration:true})).cache,undefined)
  writeFileSync(join(dir,'local.mjs'),'export function read(){return 1}')
  write('foreign "./local.mjs" do read : () -> Int needs Js fails JsError, BadData end\ntest "pure" do expect true end')
  assert.equal((await run()).cache,undefined)
})

const services = `import Logging (Log, Level(..), Field(..))
place : () -> Text needs Random, Log
place() = do
  id = Random.uuid()
  Log.write(Info, "placed", [TextField("id", id)])
  id
end
`

test('checks with deterministic Random and Log are reused under their seed',{skip:!!process.env.CI},async t => {
  const {write,run} = project(t)
  write(services+`test "fake" do
  id = place()
  expect snapshot(Log) == [concat("info Main \\"placed\\" id=", show(id))]
end`)
  const cold = await run()
  assert.equal(cold.ok,true)
  assert.equal((await run()).cache.hits,cold.checks.length)
  assert.equal((await run({seed:17})).cache.hits,0)
})

// Integration runs use the seeded stream and the recorded log, not the real ones.
test('integration checks that use Random and Log are never reused',async t => {
  const {write,run,cache} = project(t)
  write(services+`integration test "real" do expect text_length(place()) == 36 end`)
  for (let i = 0; i < 2; i++) {
    const report = await run({integration:true})
    assert.equal(report.ok,true)
    assert.equal(report.cache,undefined)
  }
  assert.ok(!existsSync(cache))
})
