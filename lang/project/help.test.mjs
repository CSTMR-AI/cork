import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cli } from '../compiler/cli.mjs'

async function json(...args) {
  const rows = []
  const status = await cli([...args,'--json'],{log:s=>rows.push(s),error:assert.fail})
  assert.equal(rows.length,1)
  const output = JSON.parse(rows[0])
  assert.equal(output.status,status)
  return output
}

test('discover every command and inspect its flags, examples and execution scope',async ()=>{
  const index = await json('help')
  assert.deepEqual((await json('--help')).commands,index.commands)
  const names = new Set(index.commands.map(c=>c.name))
  assert.equal(names.size,index.commands.length)
  for (const name of ['build','run','verify','check','version','doctor','lsp','mcp','context','interop','edit','init','help'])
    assert.ok(names.has(name))
  for (const {name,summary,usage,execution} of index.commands) {
    const detail = await json('help',name)
    if (name!=='help') assert.deepEqual(await json(name,'-h'),detail)
    assert.ok(detail.ok && detail.topic.examples.length)
    assert.equal(detail.topic.name,name)
    assert.equal(detail.topic.execution,execution)
    assert.equal(detail.topic.summary,summary)
    assert.equal(detail.topic.usage,usage)
    assert.ok(detail.output.includes(usage))
    for (const option of Object.keys(detail.topic.options)) assert.ok(detail.output.includes(option))
  }
  assert.equal((await json('build','--help')).topic.execution,'adapters')
  assert.ok((await json('verify','--help')).topic.options['--integration'])
  assert.equal((await json('check','--help')).topic.execution,'static')
  assert.equal((await json('--version','-h')).topic.name,'version')
})

test('help takes precedence over execution, reading stdin, loading adapters and writing files',async t=>{
  const root = mkdtempSync(join(tmpdir(),'crk-help-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const file = join(root,'Main.crk')
  const source = 'module Main export ()\nforeign "./host.mjs" do\n  go : () -> Unit needs Js fails JsError, BadData\nend'
  writeFileSync(file,source)
  writeFileSync(join(root,'host.mjs'),'throw Error("adapter executed")')
  for (const args of [['init',root,'--agent'],['build',file],['run',file],['verify',file,'--integration'],
    ['format',file,'--write'],['edit',file,'--write'],['check','--stdin',file],['watch','build',root],['mcp',root],['lsp']]) {
    const result = await json(...args,'--help')
    assert.equal(result.status,0)
    assert.equal(result.topic.name,args[0])
  }
  assert.equal(readFileSync(file,'utf8'),source)
  assert.deepEqual(readdirSync(root).sort(),['Main.crk','host.mjs'])
})

test('guide topics accept common words, preserve sample searches and expose command help',async ()=>{
  for (const [a,b] of [['verification','testing'],['ts','javascript'],['JS','javascript'],['generics','modules'],['errors','effects']])
    assert.equal((await json('learn',a)).content,(await json('learn',b)).content)
  assert.equal((await json('learn','help build')).content,(await json('help','build')).output)
  assert.deepEqual((await json('learn','commands')).commands,(await json('help')).commands)
  assert.ok((await json('examples','test')).examples.length)
  for (const args of [['help','verfiy'],['test'],['verfiy']]) {
    const result = await json(...args)
    assert.equal(result.status,2)
    assert.match(result.diagnostics[0].message,/cork help verify/)
  }
})

test('agent prompts are discoverable, addressable and identical to the local guide',async ()=>{
  const doc = readFileSync(new URL('../../docs/prompts.md',import.meta.url),'utf8')
  const index = await json('learn','prompts')
  assert.equal(index.status,0)
  assert.deepEqual(index.prompts.map(p=>p.id),['first','rewrite','rule','adopt','change','fix','review'])
  assert.equal((await json('learn','prompt')).content,index.content)
  assert.ok((await json('learn')).topics.includes('prompts'))
  for (const {id,title} of index.prompts) {
    assert.ok(index.content.includes('cork learn prompt '+id))
    assert.ok(doc.includes('## '+title+'\n'))
    const answer = await json('learn','prompt',id)
    assert.equal(answer.status,0)
    assert.equal(answer.revision,index.revision)
    assert.ok(doc.includes('~~~prompt '+id+'\n'+answer.content+'\n~~~'))
    assert(!answer.content.includes('~~~'))
  }
  const missing = await json('learn','prompt','../missing')
  assert.equal(missing.status,2)
  assert.match(missing.diagnostics[0].message,/cork learn prompts/)
})

test('learn serves the habits table from the idioms guide',async () => {
  assert.ok((await json('learn')).topics.includes('habits'))
  const {content} = await json('learn','habits')
  assert.match(content,/^## Habits to drop/)
  assert.match(content,/`x = n` inside `do … end`/)
  assert.doesNotMatch(content,/How do I declare/)
  // Markdown table escapes are not Cork, so the terminal text drops them.
  assert.match(content,/`a && !a`, `a \|\| b`/)
  assert.doesNotMatch(content,/\\\|/)
  assert.match((await json('learn')).content,/cork learn habits/)
})

test('check warns about ${} in Text without failing',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-interpolation-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Greet.crk')
  const check = source=>{
    writeFileSync(file,'greet : Text -> Text\ngreet(name) = '+source+'\n')
    const run = spawnSync(process.execPath,[fileURLToPath(new URL('../cork',import.meta.url)),'check',file],{encoding:'utf8'})
    assert.equal(run.status,0,run.stderr)
    return run
  }
  const warned = check('"hi ${name}"')
  assert.match(warned.stderr,/Greet\.crk:2:15: Text has no interpolation/)
  assert.equal(JSON.parse(warned.stdout).warnings[0].code,'TEXT_INTERPOLATION')
  for (const source of ['"hi " <> name','"cost $" <> name','"$" <> "{name}"','"${}"']) {
    const quiet = check(source)
    assert.equal(quiet.stderr,'',source)
    assert.equal(JSON.parse(quiet.stdout).warnings,undefined,source)
  }
})
