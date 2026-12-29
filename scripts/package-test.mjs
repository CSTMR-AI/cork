import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compilerRevision } from '../lang/verify/identity.mjs'
import { npm, pack } from './pack.mjs'
import MarkdownIt from 'markdown-it'
import pkg from '../package.json' with {type:'json'}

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
    'docs/getting-started.md','assets/mark.svg','assets/cork.svg']) assert(files.includes(path),path)
  for (const file of files) {
    assert.match(file,/^(?:lang\/|docs\/|assets\/|scripts\/|site\/|package\.json$|LICENSE$|[A-Z_]+\.md$)/)
    assert(!/(?:^|\/)(?:node_modules|coverage|dist|build|\.git|\.crk-cache|\.env[^/]*)(?:\/|$)|\.(?:log|tgz|vsix|pem|tmp)$/.test(file),file)
  }
  const env = {npm_config_cache:join(tmp,'new-cache')}
  npm(cwd,['install','--offline','--ignore-scripts','--save-dev','./vendor/'+archive.filename],env)
  npm(cwd,['ci','--offline','--include=dev','--ignore-scripts'],env)
  const installed = join(cwd,'node_modules',pkg.name)
  const json = JSON.parse(readFileSync(join(installed,'package.json')))
  assert.equal(json.name,pkg.name)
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
  const cork = (...args)=>node(join(installed,json.bin.cork),...args)
  const snippet = (page,info)=>new MarkdownIt().parse(readFileSync(join(installed,'docs',page+'.md'),'utf8'),{})
    .find(t=>t.type==='fence' && t.info===info).content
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
  const preview=study(['feedback','preview'])
  assert.equal(preview.schema,'cork.contribution/1')
  assert.equal(preview.data.attempts,1)
  assert(!JSON.stringify(preview).includes('Private comments'))
  assert.equal(study(['feedback','connection']).mode,'off')
  const simulation=study(['feedback','demo'])
  assert.equal(simulation.state,'measured')
  assert.equal(simulation.withdrawn,3)
  assert.equal(study(['feedback','history']).length,0)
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
