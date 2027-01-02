import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import MarkdownIt from 'markdown-it'

const root = fileURLToPath(new URL('../',import.meta.url))
const md = new MarkdownIt()

// Require all blocks in reading order, including indented code and unknown languages.
function lesson(t,page) {
  const source = readFileSync(join(root,'docs',page+'.md'),'utf8')
  const blocks = md.parse(source,{}).filter(b=>b.type==='fence' || b.type==='code_block')
  const cwd = mkdtempSync(join(tmpdir(),'cork-'+page+'-'))
  const path = name=>join(cwd,name)
  t.after(()=>{
    rmSync(cwd,{recursive:true,force:true})
    if (t.passed) assert.equal(blocks.length,0,page+' has an unchecked example')
  })
  function take(info) {
    assert.equal(blocks[0]?.info,info,page+' expected '+info)
    return blocks.shift().content
  }
  function save(name,info) {
    writeFileSync(path(name),take(info))
  }
  function run(status=0) {
    const script = take('sh')
    const {stdout,stderr,status:actual} = spawnSync('sh',['-ec',script],{
      cwd,encoding:'utf8',timeout:60000,
      env:{...process.env,PATH:join(root,'lang')+':'+join(root,'node_modules/.bin')+':'+process.env.PATH}
    })
    assert.equal(actual,status,script+stdout+stderr)
    return {out:stdout.trim(),err:stderr.trim()}
  }
  return {save,path,run,take}
}

test('benchmark checks both compiled bundles against known results without timing thresholds',t=>{
  const {path,run} = lesson(t,'benchmarks')
  symlinkSync(join(root,'lang'),path('lang'))
  const result = JSON.parse(run().out)
  assert.deepEqual(result.checked,['Cork','TypeScript'])
  assert.equal(result.samples,undefined)
})

test('internationalization verifies pure rules and runs the generated host boundary',t=>{
  const {save,run} = lesson(t,'internationalization')
  save('Receipt.crk','cork host')
  assert.match(run().out,/Passed +calendar and cents/)
  save('receipt.mjs','js')
  assert.equal(run().out,'Dec 31, 2023 · 1,234 · $12.50 · Åsa, Zoë')
})

test('performance reproduces frame exhaustion, recovery and a CPU profile',t=>{
  const {path,save,run} = lesson(t,'performance')
  save('Totals.crk','crk')
  assert.equal(run().out,'50005000')
  assert.match(run(2).err,/language frame limit exceeded \(--max-frames 8\)/)
  const limited = run(1).out
  assert.match(limited,/Incomplete +recursive total[\s\S]*--max-frames 8/)
  assert.match(limited,/Passed +tail total/)
  assert.match(run().out,/Passed +recursive total/)
  save('profile.mjs','js')
  assert.match(run().out,/^50005000$/m)
  const profile = JSON.parse(readFileSync(path('totals.cpuprofile'),'utf8'))
  assert.ok(profile.nodes.some(n=>n.callFrame.url.endsWith('/crk_runtime.js')))
})

test('TypeScript and Cork agree on the receipt rule',async t=>{
  const {save,run,path} = lesson(t,'typescript')
  save('receipt.ts','ts')
  const answer = run().out
  assert.equal(answer,'500')
  save('Receipt.crk','crk')
  const verified = run().out
  assert.match(verified,/Passed +three cards/)
  assert.match(verified,/Sampled +one extra paid card/)
  const {charge} = await import(pathToFileURL(path('out/Receipt.js')))
  assert.equal(charge(3n),BigInt(answer))
})

test('glossary contains no unchecked examples',t=>{ lesson(t,'glossary') })

test('the HTTP guide runs its program through the fake',t=>{
  const {path,save,run,take} = lesson(t,'http')
  mkdirSync(path('node_modules/@cstmr-ai'),{recursive:true})
  symlinkSync(root,path('node_modules/@cstmr-ai/cork'))
  save('Orders.crk','cork host')
  assert.match(run().out,/Passed +an order, a missing customer and a slow service/)
  save('orders.mjs','js')
  save('check.mjs','js')
  assert.equal(run().out,take('text').trim())
  if (!process.env.CRK_TSC) return
  // The adapter types must fit the callback type generated for the program.
  writeFileSync(path('types.mts'),`import { httpClient } from '@cstmr-ai/cork/lang/adapters/http.mjs'
import { fakeFetch } from '@cstmr-ai/cork/lang/adapters/http-fake.mjs'
import { start } from './out/Orders.js'
import { network } from './out/HttpFetch.js'
import { real_clock, real_js } from './out/crk_runtime.js'
const fetch = fakeFetch(request => new Response(request.url))
const host = { http_client: httpClient({ origins: ['https://a.example'], fetch }) }
export const app = start({ Http: network, Clock: real_clock, Js: real_js }, { host })
// @ts-expect-error The list of origins is required.
httpClient({})
`)
  const {status,stdout} = spawnSync(process.execPath,[process.env.CRK_TSC,'--strict','--noEmit','--target','ES2024',
    '--module','NodeNext','types.mts'],{cwd:path('.'),encoding:'utf8'})
  assert.equal(status,0,stdout)
})
