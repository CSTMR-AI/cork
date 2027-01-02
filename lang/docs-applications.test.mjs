import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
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

test('the owned tables guide runs its examples without a server',t=>{
  const {path,save,run,take} = lesson(t,'tables')
  const node = (...args)=>{
    const {status,stdout,stderr} = spawnSync(process.execPath,args,{cwd:path('.'),encoding:'utf8',timeout:60000})
    assert.equal(status,0,stdout+stderr)
    return stdout.trim()
  }
  const cork = (...args)=>node(join(root,'lang/cork'),...args)
  mkdirSync(path('node_modules/@cstmr-ai'),{recursive:true})
  symlinkSync(root,path('node_modules/@cstmr-ai/cork'))
  save('Counter.crk','crk')
  save('package.json','json')
  save('count.mjs','js')
  cork('build','Counter.crk')
  assert.equal(node('count.mjs'),'1n 2n')
  save('Seats.crk','crk')
  assert.match(cork('verify','Seats.crk','--all','--fresh'),/Passed +each reservation takes the next seat/)
  cork('build','Seats.crk')
  save('faults.mjs','js')
  assert.equal(node('faults.mjs'),take('text').trim())
  // npm run test:postgres runs these two against a real server.
  for (const name of ['pg','postgres']) assert.match(take('js'),new RegExp('adapters/'+name+'\\.mjs'))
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

test('the order service maps an external answer to its reply',{timeout:60000},async t=>{
  const {path,save,run,take} = lesson(t,'requests')
  mkdirSync(path('node_modules/@cstmr-ai'),{recursive:true})
  symlinkSync(root,path('node_modules/@cstmr-ai/cork'))
  save('Shop.crk','cork host')
  assert.match(run().out,/Passed +each outcome has its own status/)
  save('shop.mjs','js')
  // Let the system choose a free port. Everything else runs as printed.
  const server = take('js')
  assert.match(server,/listen\(3000, /)
  writeFileSync(path('server.mjs'),server.replace('listen(3000, ','listen(0, ')+
    "server.once('listening', () => console.log(server.address().port))\n")
  save('check.mjs','js')
  assert.equal(run().out,take('text').trim())
  const child = spawn(process.execPath,['server.mjs'],{cwd:path('.'),stdio:['ignore','pipe','inherit']})
  t.after(()=>child.kill('SIGKILL'))
  const [port] = await once(child.stdout,'data')
  const response = await fetch('http://127.0.0.1:'+String(port).trim()+'/orders',{headers:{connection:'close'}})
  assert.deepEqual([response.status,await response.text()],[405,'Use POST'])
  const exit = once(child,'exit')
  child.kill('SIGTERM')
  assert.deepEqual(await exit,[0,null])
  if (!process.env.CRK_TSC) return
  writeFileSync(path('types.mts'),`import { requestHandler } from '@cstmr-ai/cork/lang/adapters/http-handler.mjs'
import { nodeListener } from '@cstmr-ai/cork/lang/adapters/http-node.mjs'
import { start } from './out/Shop.js'
import { network } from './out/HttpFetch.js'
import { real_clock, real_js, withSignal } from './out/crk_runtime.js'
const app = await start({ Http: network, Clock: real_clock, Js: real_js })
nodeListener(requestHandler({
  handle: (incoming, signal) => withSignal(app, signal).handle(incoming), report: console.error
}))
// @ts-expect-error A handler returns a response.
nodeListener(() => 1)
`)
  // This checkout has no types for Node itself, so skip the declarations that import them.
  const {status,stdout} = spawnSync(process.execPath,[process.env.CRK_TSC,'--strict','--noEmit','--skipLibCheck',
    '--target','ES2024','--module','NodeNext','types.mts'],{cwd:path('.'),encoding:'utf8'})
  assert.equal(status,0,stdout)
})
