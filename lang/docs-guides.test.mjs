import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { runInNewContext } from 'node:vm'
import { parseHTML } from 'linkedom'
import MarkdownIt from 'markdown-it'
import lock from '../package-lock.json' with {type:'json'}

const root = fileURLToPath(new URL('../',import.meta.url))
const read = file=>readFileSync(file,'utf8')
const md = new MarkdownIt()
const exec = promisify(execFile)
const receipt = 'Total: 500 cents'

// Consume every fence in reading order, including text and unknown languages.
// No fragments are exempt. Even the tutorial's text block is a project file.
function guide(t,page) {
  const tokens = md.parse(read(join(root,'docs',page+'.md')),{})
  const blocks = tokens.filter(b=>b.type==='fence' || b.type==='code_block')
  const where = ()=>page+'.md:'+(blocks.length ? blocks[0].map[0]+1 : 'EOF')
  function take(info) {
    assert.equal(blocks[0]?.info,info,where()+' expected '+info)
    return blocks.shift().content
  }

  const dir = mkdtempSync(join(tmpdir(),'cork-'+page.split('/').at(-1)+'-'))
  t.after(()=>{
    rmSync(dir,{recursive:true,force:true})
    if (t.passed) assert.equal(blocks.length,0,where()+' unchecked example')
  })
  const env = {...process.env,TMPDIR:dir,PATH:join(root,'lang')+':'+process.env.PATH,
    npm_config_ignore_scripts:'true',npm_config_audit:'false',npm_config_fund:'false',
    npm_config_offline:'true',npm_config_update_notifier:'false'}
  let cwd = join(dir,'workspace')
  mkdirSync(cwd)
  const path = file=>join(cwd,file)
  const write = (file,source)=>writeFileSync(path(file),source)
  function save(file,info) {
    const source = take(info)
    write(file,source)
    return source
  }
  // Run trusted POSIX recipes with errexit. Carry cd and PATH across fences,
  // including the reader's switch into the freshly installed consumer.
  async function run(script,status=0) {
    const state = join(dir,'.shell')
    const record = `\nprintf '%s\\n' "$PWD" "$PATH" > "$guide_state"`
    const result = await exec('sh',['-ec',script+(status ? '' : record)],{
      cwd,env:{...env,guide_state:state},timeout:60000
    }).catch(error=>{
      if (error.code !== status) throw error
      return error
    })
    assert.equal(result.code ?? 0,status,script)
    if (!status) [cwd,env.PATH] = read(state).split('\n')
    return {out:result.stdout.trim(),err:result.stderr.trim()}
  }
  function commands(count) {
    const lines = take('sh').trim().split('\n')
    assert.equal(lines.length,count,page+' shell commands')
    return lines
  }
  return {env,take,path,save,write,run,commands,sh:()=>run(take('sh'))}
}

function checkCards(output) {
  assert.match(output,/Passed +the first card is free/)
  assert.match(output,/Sampled +one more paid card costs 250 cents \(1000 accepted/)
  assert.match(output,/Passed +receipt for three cards/)
}

function checkBuild(path) {
  const files = readdirSync(path('generated'))
  for (const name of ['Main','Pricing','crk_runtime'])
    for (const ext of ['.js','.d.ts']) assert.ok(files.includes(name+ext),name+ext)
  assert.equal(JSON.parse(read(path('generated/package.json'))).type,'module')
}

test('tutorial builds from a starter and ships a standalone TypeScript client',async t=>{
  const {path,save,sh,env} = guide(t,'tutorial')
  // npm ci must never replace the checkout's running test dependencies.
  for (const file of ['package.json','package-lock.json']) copyFileSync(join(root,file),path(file))
  symlinkSync(join(root,'lang'),path('lang'))
  env.PATH = process.env.PATH
  assert.match((await sh()).out,/^42$/m)
  const example = file=>read(join(root,'examples/tutorial',file))
  assert.equal(read(path('crk.json')),example('crk.json'))
  const source = (file,info)=>assert.equal(save(file,info),example(file))
  source('src/Pricing.crk','crk')
  await sh()
  source('src/Main.crk','text')
  const {out} = await sh()
  assert.match(out,/Checked 2 modules from 1 entry/)
  assert.match(out,/^"Total: 500 cents"$/m)
  checkCards(out)
  await sh()
  checkBuild(path)
  source('receipt.mts','ts')
  assert.equal((await sh()).out,'')
  assert.equal((await sh()).out,receipt+'\nTotal: 750 cents')
  assert.deepEqual(readdirSync(path('ship/generated')).sort(),['Main.js','Pricing.js','crk_runtime.js','package.json'])
})

test('sharing verifies and builds vendored pricing by flag and by manifest',async t=>{
  const {path,save,sh} = guide(t,'sharing')
  cpSync(join(root,'examples/tutorial/src'),path('src'),{recursive:true})
  copyFileSync(join(root,'examples/tutorial/crk.json'),path('crk.json'))
  for (const manifest of [false,true]) {
    if (manifest) {
      rmSync(path('generated'),{recursive:true})
      save('crk.json','json')
    }
    const {out} = await sh()
    assert.match(out,/Checked 2 modules from 1 entry/)
    checkCards(out)
    checkBuild(path)
    if (manifest) {
      assert.match(out,/vendor\/cards\/Pricing\.crk/)
      assert.ok(out.endsWith('"'+receipt+'"'))
    }
  }
})

test('documenting preserves comments and shows the signature, source and checks',async t=>{
  const {path,save,run,commands} = guide(t,'documenting')
  const source = save('Labels.crk','crk')
  const [write,check,verify,show] = commands(4)
  assert.match((await run(write)).out,/of 1 files formatted/)
  assert.equal((await run(check)).out,'0 of 1 files need formatting')
  assert.equal(read(path('Labels.crk')),source)
  assert.match((await run(verify)).out,/Passed +a blank label still has a caption/)
  const [caption] = JSON.parse((await run(show)).out).definitions
  assert.equal(caption.name,'Labels.caption')
  assert.equal(caption.signature.type,'Text -> Text')
  assert.equal(caption.source,source.slice(source.indexOf('caption :'),source.indexOf('\ntest')).trim())
  assert.deepEqual(caption.checks,['Labels.a blank label still has a caption'])
})

test('security has no unchecked examples',t=>{ guide(t,'security') })

test('debugging inspects values, diagnoses a defect, records calls and replays a failure',async t=>{
  const {path,take,save,write,run,commands,sh} = guide(t,'debugging')
  const inspect = save('Inspect.crk','crk')
  const [check,print] = commands(2)
  assert.equal(JSON.parse((await run(check)).out).ok,true)
  assert.equal((await run(print)).out,'charges = [0, 250, 500]\n750')
  write('Inspect.crk',inspect.replace(' needs Console',''))
  const failure = JSON.parse((await run(check,1)).out)
  assert.equal(failure.diagnostics[0].code,'MISSING_EFFECT')
  assert.equal(failure.diagnostics[0].actual,'Console')
  write('Inspect.crk',inspect)

  save('inspect.mjs','js')
  assert.match((await sh()).out,/^\[ 0n, 250n, 500n \]$/m)
  const limit = await run(take('sh'),2)
  assert.equal(limit.out,'')
  assert.match(limit.err,/language frame limit exceeded \(--max-frames 1\)/)

  save('fault.mjs','js')
  const [plain,buildMaps,withMaps] = commands(3)
  assert.doesNotMatch(plain,/--enable-source-maps/)
  assert.match(withMaps,/--enable-source-maps/)
  for (const [command,mapped] of [[plain,false],[withMaps,true]]) {
    if (mapped) await run(buildMaps)
    const inline = /sourceMappingURL=data:application\/json/
    assert.equal(inline.test(read(path('out/Inspect.js'))),mapped)
    for (const file of ['crk_runtime.js','Inspect.d.ts','crk_runtime.d.ts'])
      assert.doesNotMatch(read(path('out/'+file)),inline)
    const {out,err} = await run(command)
    assert.equal(out,'')
    const [stack,cause] = err.split('\nFrameLimit: ')
    assert.match(stack,/^CrkDefect: language frame limit exceeded/)
    assert.match(stack,/crk_runtime\.js:\d+:\d+/)
    assert.match(stack,/fault\.mjs:\d+:\d+/)
    assert.match(cause,/^language frame limit exceeded/)
    assert.doesNotMatch(err,/Inspect\.crk:/)
  }

  save('Journal.crk','crk')
  assert.match((await sh()).out,/Passed +print one final copy after the proof/)
  const rule = take('crk')
  write('Charges.crk',rule.replace('* 250','* 200'))
  const [verify,reproduce] = commands(2)
  await run(verify,1)
  const law = JSON.parse(read(path('failure.json'))).checks.find(c=>c.status==='Failed')
  assert.deepEqual(law.original,['2n'])
  assert.deepEqual(law.smallest,['1n'])
  assert.deepEqual(law.comparison,{operator:'==',left:'200',right:'250'})
  const replay = await run(reproduce,1)
  assert.ok(replay.out.includes('Charges.crk:'+law.location.line+':'+law.location.column))
  assert.match(replay.out,/Left +200\s+==\s+Right +250\s+Claim 1 with \["1n"\]/)
  write('Charges.crk',rule+'\ntest "first paid card" do\n  expect charge(2) == 250\nend\n')
  const fixed = await sh()
  assert.match(fixed.out,/Sampled +one more paid card costs 250 cents/)
  assert.match(fixed.out,/Passed +first paid card/)
})

// npm ci caches the pinned archives by integrity but not necessarily the
// registry metadata that npm install requests. Serve only the lockfile's
// versions on loopback so the actual install commands also work offline.
async function localRegistry(t,env) {
  const registry = createServer((request,response)=>{
    const name = decodeURIComponent(request.url.slice(1))
    const entry = lock.packages['node_modules/'+name]
    if (!entry) return response.writeHead(404).end()
    const {version,resolved,integrity} = entry
    const manifest = {name,...entry,dist:{tarball:resolved,integrity}}
    response.setHeader('content-type','application/json')
    response.end(JSON.stringify({name,'dist-tags':{latest:version},versions:{[version]:manifest}}))
  })
  registry.listen(0,'127.0.0.1')
  await once(registry,'listening')
  registry.unref()
  t.after(()=>registry.close())
  Object.assign(env,{
    npm_config_registry:'http://127.0.0.1:'+registry.address().port,
    npm_config_replace_registry_host:'always',npm_config_offline:'false',
    npm_config_prefer_offline:'true',npm_config_fetch_retries:'0'
  })
}

async function serve({path,env},command,check) {
  // Let Vite see EOF through npx's inherited stdin even on CI. Stopping
  // just npx can otherwise leave its preview process listening.
  const resume = 'if(process.argv[2]==="preview")process.stdin.resume()'
  const child = spawn('sh',['-ec','exec '+command],{
    cwd:path('.'),env:{...env,CI:'false',PORT:'0',NO_COLOR:'1',
      NODE_OPTIONS:'--import=data:text/javascript,'+encodeURIComponent(resume)},
    stdio:['pipe','pipe','inherit']
  })
  const closed = once(child,'close')
  function stop() {
    child.stdin.end()
    if (command.startsWith('node ')) child.kill()
  }
  const timer = setTimeout(stop,15000)
  try {
    for await (const line of createInterface({input:child.stdout})) {
      const url = line.match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
      if (!url) continue
      const response = await fetch(url,{signal:AbortSignal.timeout(5000)})
      assert.equal(response.status,200)
      return await check(response)
    }
    assert.fail(command+' did not print a loopback URL')
  } finally {
    clearTimeout(timer)
    stop()
    await closed
  }
}

async function renderPage(response,react) {
  const {window,document} = parseHTML(await response.text())
  const script = document.querySelector('script[type="module"][src]')
  assert.ok(script,'No built client in the preview')
  const asset = new URL(script.getAttribute('src'),response.url)
  assert.equal(asset.origin,new URL(response.url).origin)
  const bundle = await fetch(asset,{signal:AbortSignal.timeout(5000)})
  assert.equal(bundle.status,200)
  const order = document.getElementById('order')
  assert.equal(order.textContent,'')
  runInNewContext(await bundle.text(),{
    window,document,MutationObserver:window.MutationObserver,
    navigator:window.navigator,setTimeout,clearTimeout,queueMicrotask,console
  },{timeout:5000,filename:asset.pathname})
  // React schedules the root render after the mount call.
  for (let i=0;i<100 && !order.textContent;i++) await delay(10)
  assert.equal(order.textContent,receipt)
  if (react) assert.equal(order.querySelector('p').textContent,receipt)
}

test('deployment previews Vite and React, serves Node and ships a typed npm library',async t=>{
  const project = guide(t,'deployment')
  const {path,env,take,save,run,commands,sh} = project
  for (const name of ['examples','node_modules','lang']) symlinkSync(join(root,name),path(name))
  env.PATH = process.env.PATH
  checkCards((await sh()).out)
  checkBuild(path)
  await localRegistry(t,env)
  save('index.html','html')
  for (const react of [false,true]) {
    save('client.js','js')
    const build = commands(react ? 3 : 4)
    const preview = build.pop()
    assert.match(preview,/^npx --no-install vite preview /)
    await run(build.join('\n'))
    for (const name of react ? ['react','react-dom'] : ['vite']) {
      const installed = JSON.parse(read(path('node_modules/'+name+'/package.json')))
      assert.equal(installed.version,lock.packages[''].devDependencies[name])
    }
    await serve(project,preview,response=>renderPage(response,react))
    rmSync(path('dist'),{recursive:true})
  }

  save('server.mjs','js')
  const [server] = commands(1)
  assert.match(server,/^node /)
  await serve(project,server,async response=>{
    assert.equal(response.headers.get('content-type'),'text/plain; charset=utf-8')
    assert.equal(await response.text(),receipt)
  })
  save('report.cjs','js')
  assert.equal((await sh()).out,receipt)

  await sh()
  save('lib/package.json','json')
  await sh()
  const installed = path('node_modules/example-card-receipt')
  const files = readdirSync(installed,{recursive:true})
  for (const module of ['index','generated/Main','generated/Pricing','generated/crk_runtime'])
    for (const ext of ['.js','.d.ts']) assert.ok(files.includes(module+ext),module+ext)
  assert.ok(files.every(file=>!file.endsWith('.crk') && !file.endsWith('.crk-build.json')))
  save('check.mts','ts')
  const consumer = commands(3)
  assert.match(consumer[0],/^tsc --strict /)
  assert.equal((await run(consumer.join('\n'))).out,receipt)
})

test('the A–Z index has no unchecked examples',t=>{ guide(t,'az') })

test('both starting guides use the same examples and run the local steps offline',async t=>{
  const examples = page=>{
    const source = read(join(root,'docs',page+'.md'))
    assert.match(source,/(?:Not checked|Sin comprobar)[^\n]*\n\n~~~sh\ngit clone /)
    const blocks = md.parse(source,{}).filter(b=>['fence','code_block'].includes(b.type))
      .map(({type,info,content})=>({type,info,content}))
    const versions = source.match(/\d+\.\d+\.\d+-preview\.\d+/g)
    const upgrades = source.match(/migration\.md#upgrade-to-[\w-]+/g)
    return {versions,upgrades,blocks}
  }
  assert.deepEqual(examples('getting-started-es'),examples('getting-started'))
  const {path,env,take,sh,write,run} = guide(t,'getting-started')
  const program = take('crk')
  assert.equal(take('sh'),'git clone --branch main https://github.com/CSTMR-AI/cork.git\ncd cork\ngit rev-parse HEAD\n')
  symlinkSync(join(root,'lang'),path('lang'))
  env.PATH = process.env.PATH
  const starter = await sh()
  assert.match(starter.out,/^v24\./)
  assert.match(starter.out,/^42$/m)
  assert.match(starter.out,/Passed +twice doubles an input/)
  const file = 'hello/src/Main.crk'
  const main = read(path(file))
  assert.equal(main,'module Main export (main)\n\n'+program)
  write(file,main.replace('n * 2','n * 3'))
  await run('node lang/cork check hello')
  assert.match((await run('node lang/cork verify hello --all --fresh',1)).out,/Failed +twice doubles an input/)
  write(file,main.replace('n * 2','"forty-two"'))
  assert.match((await run('node lang/cork check hello --suggest --json',1)).out,/TYPE_MISMATCH/)
  write(file,main)
  await run('node lang/cork build hello')
  const generated = readdirSync(path('hello/generated'))
  for (const file of ['Main.js','Main.d.ts','crk_runtime.js','crk_runtime.d.ts'])
    assert.ok(generated.includes(file),file)

  mkdirSync(path('vendor'))
  const pack = take('sh')
  assert.equal(pack,'npm pack --ignore-scripts\n')
  const archive = await exec('sh',['-ec',pack],{cwd:root,env:{...env,npm_config_pack_destination:path('vendor')}})
  write('package.json','{"private":true}')
  const install = take('sh')
  assert.equal(install.split('\n')[0],'npm install --save-dev ./vendor/'+archive.stdout.trim())
  assert.match((await run(install)).out,/pie 1\ntea 2$/)
})

test('design guide checks the approved amount and rejects a raw replacement',async t=>{
  const {save,write,run} = guide(t,'design')
  const source = save('Refund.crk','crk')
  const verified = await run('cork verify Refund.crk --all --fresh')
  assert.match(verified.out,/Passed +keep the approved amount/)
  write('Refund.crk',source.replace('record(approval)','record(8000)'))
  const check = await run('cork check Refund.crk --suggest --json',1)
  assert.equal(JSON.parse(check.out).diagnostics[0].code,'TYPE_MISMATCH')
  write('Refund.crk',source.replace('<=','<'))
  await run('cork check Refund.crk')
  assert.match((await run('cork verify Refund.crk --all --fresh',1)).out,/Failed +keep the approved amount/)
})

test('the design case studies have no unchecked examples',t=>{ guide(t,'case-studies') })

test('project guides and historical notes contain no unaccounted examples',()=>{
  for (const page of ['governance','licence','implementation','README','../CHANGELOG','../NOTICE','../lang/DECISIONS'])
    assert.deepEqual(md.parse(read(join(root,'docs',page+'.md')),{}).filter(b=>['code_block','fence'].includes(b.type)),[],page)
  const spec = read(join(root,'lang/SPEC.md'))
  const lines = spec.split('\n')
  for (const block of md.parse(spec,{})) {
    assert.notEqual(block.type,'code_block')
    if (block.type==='fence') {
      const label = lines[block.map[0]-2]
      assert.match(label,/^\*\*Fragment · not checked/, 'SPEC.md:'+(block.map[0]+1))
    }
  }
})

test('contributor commands run apart from the explicitly unchecked suite bootstrap',async t=>{
  const {sh,take,path} = guide(t,'../CONTRIBUTING')
  symlinkSync(join(root,'lang'),path('lang'))
  assert.match((await sh()).out,/Passed/)
  const bootstrap = take('sh')
  assert.ok(read(join(root,'CONTRIBUTING.md')).includes('**Not checked by the docs tests.**\n\n~~~sh\n'+bootstrap))
})

test('reference commands run in a disposable workspace',async t=>{
  for (const [page,count] of [['SKILL',6],['stdlib/README',1]]) {
    const {path,sh,take} = guide(t,'../lang/'+page)
    mkdirSync(path('lang/examples'),{recursive:true})
    symlinkSync(join(root,'lang/cork'),path('lang/cork'))
    for (const name of ['first.crk','shop','wire'])
      cpSync(join(root,'lang/examples',name),path('lang/examples/'+name),{recursive:true})
    if (page==='SKILL') {
      assert.match((await sh()).out,/^42$/m)
      assert.match((await sh()).out,/Shopping.cost/)
    }
    // The site worker runs every one of these exact sources.
    for (let i=0;i<count;i++) take('crk')
    if (page==='stdlib/README') {
      assert.match((await sh()).out,/Passed/)
      assert.match((await sh()).out,/9007199254740993 12.340000/)
    }
  }
})

test('the ten numbered Cork fixtures and the Sample 8 page script are accounted for',async t=>{
  const {take,write,run,path} = guide(t,'../lang/SAMPLES')
  // lang/validate.mjs executes all ten ~~~crk fences, including both CLI projects.
  const text = read(join(root,'lang/SAMPLES.md'))
  const samples = [...text.matchAll(/^~~~crk\n([\s\S]*?)^~~~$/gm)]
  assert.equal(samples.length,10)
  for (const [i,[,source]] of samples.entries()) {
    assert.equal(take('crk'),source)
    if (i!==8) continue
    write('Todos.crk',source)
    write('page.mjs',take('js'))
    await run('cork build Todos.crk')
    const licence = read(join(root,'docs/licence.md'))
    for (const file of ['crk_runtime.js','crk_runtime.d.ts']) {
      assert(licence.includes('`'+file+'`'))
      assert(read(path('out/'+file)).length > 0)
    }
    assert.equal(read(path('out/crk_runtime.d.ts')),read(join(root,'lang/compiler/runtime.d.ts')))
    write('check.mjs',`const status = {}
globalThis.document = { querySelector: id => id === '#status' ? status : null }
await import('./page.mjs')
console.log(status.textContent)`)
    assert.equal((await run('node check.mjs')).out,'1 of 2 done')
  }
})
