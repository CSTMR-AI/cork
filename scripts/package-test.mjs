import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { compilerRevision } from '../lang/verify/identity.mjs'
import { npm, pack, packed } from './pack.mjs'
import MarkdownIt from 'markdown-it'
import pkg from '../package.json' with {type:'json'}

// Test both output formats whichever npm runs this file.
for (const output of [[{filename:'a.tgz'}],{'@scope/a':{filename:'a.tgz'}}])
  assert.equal(packed(JSON.stringify(output)).filename,'a.tgz')

const tmp = mkdtempSync(join(tmpdir(),'cork package '))
try {
  const cwd = join(tmp,'consumer')
  mkdirSync(cwd)
  writeFileSync(join(cwd,'package.json'),JSON.stringify({
    private:true, type:'commonjs',scripts:{cork:'cork',original:'crk'}
  }))
  const archive = pack(join(cwd,'vendor'))
  console.log(archive.filename,archive.size,'bytes,',archive.entryCount,'files')
  const files = archive.files.map(f=>f.path)
  for (const path of ['README.md','LICENSE','lang/crk','lang/cork','lang/SKILL.md','NOTICE.md',
    'lang/compiler/cli.mjs','lang/checker/prelude.crk','lang/examples/library/Tags.crk',
    'docs/diagnostics.md','docs/recipes.md','examples/recipes/crk.json','examples/recipes/recipes.test.mjs',
    'examples/m3-todo/README.md','examples/m3-todo/COMPARISON.md','examples/m3-todo/demo.mjs',
    'examples/m3-todo/cork/crk.json','examples/m3-todo/cork/src/Todos.crk',
    'examples/m3-todo/cork/src/TodoApp.crk','examples/m3-todo/ts-baseline/app.ts',
    'conformance/run.mjs','conformance/cases.mjs','conformance/baseline.json','conformance/pending.json',
    'docs/getting-started.md','assets/mark.svg','assets/cork.svg']) assert(files.includes(path),path)
  for (const file of files) {
    assert.match(file,/^(?:lang\/|conformance\/|examples\/|docs\/|assets\/|scripts\/|site\/|package\.json$|LICENSE$|[A-Z_]+\.md$)/)
    assert(!/(?:^|\/)(?:node_modules|coverage|dist|build|\.git|\.crk-cache|\.env[^/]*)(?:\/|$)|\.(?:log|tgz|vsix|pem|tmp)$/.test(file),file)
  }
  const env = {npm_config_cache:join(tmp,'new-cache')}
  npm(cwd,['install','--offline','--ignore-scripts','--save-dev','./vendor/'+archive.filename],env)
  npm(cwd,['ci','--offline','--include=dev','--ignore-scripts'],env)
  const installed = join(cwd,'node_modules',pkg.name)
  // Check relative example links after installation, without a checkout beside them.
  const md = new MarkdownIt()
  for (const file of files.filter(f=>f.endsWith('.md'))) {
    const source = readFileSync(join(installed,file),'utf8')
    for (const block of md.parse(source,{})) for (const token of block.children || []) {
      if (token.type !== 'link_open') continue
      const href = token.attrGet('href').split('#')[0]
      if (!href || /^(?:[a-z]+:|\/)/i.test(href)) continue
      const target = join(dirname(file),decodeURI(href)).replaceAll('\\','/')
      if (target.startsWith('examples/') || target.startsWith('lang/examples/'))
        assert(existsSync(join(installed,target)),file+' links to missing '+target)
    }
  }
  const json = JSON.parse(readFileSync(join(installed,'package.json')))
  // The application installs date-fns. Cork does not bring it.
  assert(!existsSync(join(cwd,'node_modules/date-fns')))
  assert(!existsSync(join(cwd,'node_modules/@date-fns/tz')))
  // Hono only tests the request handler. Nothing that ships may load it.
  assert(!existsSync(join(cwd,'node_modules/hono')))
  for (const file of files.filter(f=>/\.(?:[cm]?[jt]s|crk)$/.test(f) && !/\.test\.mjs$/.test(f) && f!=='scripts/package-test.mjs'))
    assert(!/['"]hono['"/]/.test(readFileSync(join(installed,file),'utf8')),file+' loads hono')
  // The application installs jose. Cork does not bring it.
  assert.match(pkg.devDependencies.jose,/^\d+\.\d+\.\d+$/,'jose is pinned exactly')
  assert(!existsSync(join(cwd,'node_modules/jose')))
  assert.equal(json.name,pkg.name)
  // The fake's declarations work for a consumer without jose.
  writeFileSync(join(cwd,'fake.mts'),`import { signInFake } from './node_modules/${pkg.name}/lang/adapters/sign-in-fake.mjs'
signInFake().refuse('NoKeys')
// @ts-expect-error A refusal cannot verify anyone.
signInFake().refuse('Verified')
`)
  const tsc = fileURLToPath(new URL('../node_modules/typescript/bin/tsc',import.meta.url))
  try {
    execFileSync(process.execPath,[tsc,'--noEmit','--strict','--module','nodenext','--target','es2023','fake.mts'],
      {cwd,encoding:'utf8',timeout:120000})
  } catch (cause) { assert.fail(cause.stdout) }
  assert.equal(json.version,pkg.version)
  assert.deepEqual(Object.keys(json.dependencies || {}),[])
  assert.deepEqual(Object.keys(json.optionalDependencies || {}),[])
  for (const hook of ['preinstall','install','postinstall','prepare']) assert(!json.scripts[hook])
  for (const script of ['cork','original']) {
    const v = JSON.parse(npm(cwd,['run','--silent',script,'--','--version','--json'],env))
    assert.equal(v.version,pkg.version)
    assert.equal(v.compiler,compilerRevision())
    assert(v.ok)
  }
  function node(...args) {
    return execFileSync(process.execPath,args,{cwd,encoding:'utf8',timeout:60000}).trim().replaceAll('\r\n','\n')
  }
  assert.match(node(join(installed,'examples/m3-todo/demo.mjs')),/1 \[x\] Pack lunch$/)
  const cork = (...args)=>node(join(installed,json.bin.cork),...args)
  const snippet = (page,info)=>new MarkdownIt().parse(readFileSync(join(installed,'docs',page+'.md'),'utf8'),{})
    .find(t=>t.type==='fence' && t.info===info).content
  mkdirSync(join(cwd,'counter'))
  writeFileSync(join(cwd,'counter/package.json'),snippet('tables','json'))
  writeFileSync(join(cwd,'counter/Counter.crk'),snippet('tables','crk'))
  cork('build','counter/Counter.crk')
  writeFileSync(join(cwd,'counter/count.mjs'),snippet('tables','js'))
  assert.equal(node('counter/count.mjs'),'1n 2n')
  // Hono must not reach generated code either.
  mkdirSync(join(cwd,'handler'))
  writeFileSync(join(cwd,'handler/Site.crk'),`module Site export (handle)
import HttpServer (Incoming(..), Reply(..))
handle : Incoming -> Reply
handle(incoming) = { status: 200, headers: [], body: incoming.body }
`)
  cork('build','handler/Site.crk')
  const output = readdirSync(join(cwd,'handler/out'),{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
  for (const name of ['Site.js','HttpServer.js','crk_runtime.js']) assert(output.some(f=>f.name===name),name)
  for (const file of output) assert(!/hono/i.test(readFileSync(join(file.parentPath,file.name),'utf8')),file.name+' mentions Hono')
  const local = JSON.parse(npm(cwd,['exec','--offline','--','cork','--version','--json'],env))
  assert.equal(local.compiler,compilerRevision())
  const tasks = JSON.parse(cork('learn','prompts','--json')).prompts
  assert.equal(tasks.length,7)
  for (const {id} of tasks) assert.equal(cork('learn','prompt',id),snippet('prompts','prompt '+id).trim())
  cork('init','cards','--agent')
  writeFileSync(join(cwd,'cards/src/Main.crk'),snippet('prompts','crk'))
  cork('check','cards')
  // A separate consumer should be able to collect and export without dev tools.
  const studyEnv={...process.env,CORK_FEEDBACK_HOME:join(tmp,'evidence')}
  const study=(args,input)=>JSON.parse(execFileSync(process.execPath,[join(installed,json.bin.cork),...args,'--json'],
    {env:studyEnv,cwd,encoding:'utf8',input:JSON.stringify(input)}))
  const session=study(['feedback','start','consumer','cards','--synthetic']).session
  studyEnv.CORK_FEEDBACK_SESSION=session
  assert.ok(study(['check','cards']).ok)
  study(['feedback','record'],{category:'positive',observed:'Private comments',topic:'preview'})
  study(['feedback','stop'])
  const bundle=join(tmp,'portable.json')
  assert.equal(study(['feedback','export',bundle]).events,2)
  const portable=readFileSync(bundle,'utf8')
  assert(!portable.includes('Private comments') && !portable.includes('cards') && !portable.includes(cwd))
  const report=JSON.parse(cork('feedback','report',bundle,'--json')).cohorts[0]
  assert.equal(report.cohort,'synthetic')
  assert.equal(report.successes,1)
  assert.equal(report.findings[0].frequency,1)
  assert.match(cork('run','cards'),/Dear Ada/)
  const cards = JSON.parse(cork('verify','cards','--all','--fresh','--json'))
  assert(cards.ok)
  const passed = cards.results.flatMap(module=>module.checks).filter(c=>c.status==='Passed').map(c=>c.name)
  for (const name of ['trim the edges','keep the space between names','greet a friend when the name is blank'])
    assert(passed.includes(name),name)
  cork('build','cards')
  assert(existsSync(join(cwd,'cards/generated/Main.d.ts')))
  cork('init','hello','--agent')
  assert.equal(cork('run','hello'),'42')
  assert.match(cork('learn'),/Cork/)
  assert.match(cork('find','round money'),/Number\.to_cents/)
  assert.match(readFileSync(join(cwd,'hello/AGENTS.md'),'utf8'),/cork check/)
  const checks = JSON.parse(cork('verify','hello','--all','--fresh','--json'))
  assert(checks.ok)
  cork('build','hello')
  assert(existsSync(join(cwd,'hello/generated/Main.d.ts')))
  cork('init','tags','--template','library')
  cork('build','tags')
  cork('build','tags','--check')
  assert.equal(node('tags/report.mjs'),'pie 1\ntea 2')
  writeFileSync(join(cwd,'compare.mjs'),snippet('adoption','js'))
  assert.equal(node('compare.mjs'),'The counters agree.')
  const project = JSON.parse(readFileSync(join(cwd,'package.json')))
  Object.assign(project.scripts,JSON.parse(snippet('adoption','json')).scripts)
  writeFileSync(join(cwd,'package.json'),JSON.stringify(project))
  for (const script of ['cork:check','cork:test','cork:build']) npm(cwd,['run','--silent',script],env)
  assert.match(cork('context','Tags.counts','tags','--max-bytes','4096','--json'),/Tags\.counts/)
  cork('init','shop','--template','host')
  const rule = snippet('tooling','gitattributes').trim()
  assert(readFileSync(new URL('../.gitattributes',import.meta.url),'utf8').split(/\r?\n/).includes(rule))
  for (const project of ['hello','tags','shop']) {
    const attributes = readFileSync(join(cwd,project,'.gitattributes'),'utf8')
    assert(attributes.split('\n').includes(rule),project+' GitHub highlighting')
  }
  assert.match(cork('interop','shop'),/lookup/)
  assert.match(cork('interop','shop/src/Prices.crk','--stub','host:shop'),/lookup/)
  cork('build','shop')
  assert.equal(node('shop/shop.mts'),'598n 500n')
  console.log('Offline install and npm ci passed. Both commands and all three starters work.')
} finally {
  rmSync(tmp,{recursive:true,force:true})
}
