import test from 'node:test'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { stripVTControlCharacters } from 'node:util'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import MarkdownIt from 'markdown-it'
import { npm, root } from '../scripts/pack.mjs'
import { check } from './checker/check.mjs'
import { reserved, tokenize } from './checker/source.mjs'
import { parse } from './checker/parser.mjs'
import { cli } from './compiler/cli.mjs'

const read = file => readFileSync(new URL(file,import.meta.url),'utf8')
const md = new MarkdownIt()
const section = title => read('../docs/syntax.md').split('### '+title+'\n')[1].split('\n#')[0]

test('a broken lesson, stale result or wrong diagnostic fails the documentation check',async () => {
  const lesson = '~~~crk\nmain : () -> Int\nmain() = 42 # => 42\n~~~'
  await assert.rejects(verifyGuide(lesson.replace('= 42','= true')),/TYPE_MISMATCH/)
  await assert.rejects(verifyGuide(lesson.replace('=> 42','=> 41')),/42.*41/s)
  await assert.rejects(verifyGuide(lesson.replace('crk','cork fails UNKNOWN_NAME').replace('= 42','= true')),/TYPE_MISMATCH/)
  await assert.rejects(verifyGuide(lesson.replace('crk','crk planned')),/Unexpected fence/)
  await assert.rejects(verifyGuide('~~~crk\ntest "wrong" do\n  expect false\nend\n~~~'),/Failed/)
})

test('a planned fence cannot bypass checking',async () => {
  await assert.rejects(verifyGuide('~~~cork planned\nmain : () -> Int\nmain() = true\n~~~'),/Unexpected fence/)
})

test('main needs exactly one output comment',async () => {
  const lesson = '~~~crk\nmain : () -> Int\nmain() = 42'
  await assert.rejects(verifyGuide(lesson+' # => 42\n# => 999\n~~~'),/exactly one # =>/)
  await assert.rejects(verifyGuide(lesson+'\n~~~'),/exactly one # =>/)
  await verifyGuide('~~~crk\nmain : () -> Text\nmain() = "# => 42" # => "# => 42"\n~~~')
})

test('a passing main cannot hide failing nested claims or implementation laws',async () => {
  for (const claim of [
    'test "broken" do expect false end',
    'law "broken" for b: Bool do expect false end',
    `service Flag do
      get : () -> Bool
      law "broken" for b: Bool do expect Flag.get() end
    end
    provider off : Flag do get() = false end
    contract Flag with Flag = off`,
    `interface Flip(a) do
      flip : a -> a
      law "broken" for x: a do expect flip(flip(x)) == x end
    end
    implement Flip(Bool) do flip(_) = false end`
  ]) {
    await assert.rejects(verifyGuide(`~~~crk
module Kitchen export (main)
  module Menu export ()
    module Specials export ()
      ${claim}
    end
  end
  main : () -> Int
  main() = 42 # => 42
end
~~~`),/broken.*Failed/s)
  }
})

test('constants and equations describe cycle detection through method calls',() => {
  const cycle = /constant initialization cycle/
  assert.throws(()=>check('x : Int\nx = x'),cycle)
  assert.throws(()=>check('x : Int\nx = read()\nread : () -> Int\nread() = x'),cycle)
  assert.throws(()=>check(`interface Read(a) do read : a -> Int end
implement Read(Bool) do read(_) = x end
x : Int
x = read(true)`),cycle)
  assert.throws(()=>check(`service Read do read : () -> Int end
provider local : Read do read() = x end
x : Int
x = with Read = local do Read.read() end`),cycle)
  assert.match(section('Constants and equations'),/interface implementations and providers/i)
})

test('a provider cannot call its own service directly but a helper can use a separate supply',async () => {
  const source = `service Read do read : () -> Int end
provider local : Read do read() = 42 end
read_value : () -> Int needs Read
read_value() = Read.read()
provider indirect : Read do
  read() = with Read = local do read_value() end
end
test "read through another supply" with Read = indirect do
  expect Read.read() == 42
end`
  await verifyGuide('~~~crk\n'+source+'\n~~~')
  assert.throws(()=>check(source.replace('do read_value()','do Read.read()')),/cannot call its own service/)
  assert.match(section('Services, providers and supply'),/rejects direct calls/)
})

test('equality in a law can use Observe where a test needs Eq',async () => {
  const source = `opaque type Token do Token(Int) end
implement Generate(Token) do generate(s, n) = Token(s) end
implement Observe(Token) do
  same(Token(x), Token(y), s, n) = x % 2 == y % 2
end
law "same parity" for b: Bool do
  expect Token(1) == Token(3)
end`
  await verifyGuide('~~~crk\n'+source+'\n~~~')
  await assert.rejects(verifyGuide('~~~crk\n'+source.replace('Token(3)','Token(2)')+'\n~~~'),/same parity.*Failed/s)
  assert.throws(()=>check(source.replace('law "same parity" for b: Bool','test "same parity"')),/no evidence for Eq\(Token\)/)
  assert.match(section('Operator precedence'),/tests.*require .*Eq.*law.*Observe/i)
})

test('the syntax reference tracks reserved words and operator groups',() => {
  const words = section('Reserved words').matchAll(/`(\w+)`/g)
  assert.deepEqual(Array.from(words,m=>m[1]).sort(),[...reserved].sort())

  // Only infix operators live in the parser's precedence object. Prefixes,
  // postfixes and the pipe are handled by expr() separately.
  const table = read('checker/parser.mjs').match(/const precedence = \{([^}]+)\}/)[1]
  const entries = table.split(',').map(pair=>{
    const [,op,rank] = pair.trim().match(/^'?([^']+?)'?\s*:\s*(\d+)$/)
    return {op,rank:Number(rank)}
  })
  const infix = Object.values(Object.groupBy(entries,e=>e.rank)).reverse()
    .map(group=>group.map(e=>e.op).sort())
  const rows = section('Operator precedence').split('\n').filter(line=>line.startsWith('| ')).slice(2)
  const groups = rows.map(line=>Array.from(line.matchAll(/`([^`]+)`/g),m=>m[1].replace('\\|','|')).sort())
  assert.deepEqual(groups,[['()','.'],['-'],...infix.slice(0,3),['not'],...infix.slice(3),['|>']])

  // Check associativity against the actual parse, including the comparison restriction.
  const expression = source => parse('x = '+source)[0].body
  for (const {op} of entries) {
    const row = rows.find(line=>line.includes('`'+op+'`') && !line.includes('Prefix'))
    const repeated = () => expression('a '+op+' b '+op+' c')
    if (row.includes('No chaining')) assert.throws(repeated,/chained comparison/)
    else {
      assert.match(row,/\| Left \|/)
      assert.equal(repeated().left.op,op)
    }
  }
  const pipeline = expression('not -x.f() * y == z and a or b |> f() |> g()')
  const input = pipeline.args[0].args[0]
  assert.equal(input.op,'or')
  assert.equal(input.left.op,'and')
  const negation = input.left.left
  assert.equal(negation.op,'not')
  assert.equal(negation.value.op,'==')
  assert.equal(negation.value.left.op,'*')
  assert.equal(negation.value.left.left.op,'-')
  assert.equal(negation.value.left.left.value.callee.kind,'select')
})

test('a caller can use both Relay examples from the nested modules guide',t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-relay-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const blocks = md.parse(read('../docs/modules.md'),{}).filter(token=>token.type === 'fence')
  const cards = blocks.find(token=>token.content.startsWith('module Cards '))
  writeFileSync(join(dir,'Cards.crk'),cards.content)
  const relays = blocks.filter(token=>token.content.startsWith('module Relay '))
  assert.equal(relays.length,2)
  function checkCaller(relay,call) {
    writeFileSync(join(dir,'Relay.crk'),relay)
    check(`import Relay\nmain : () -> Text\nmain() = Relay.${call}("Ada")`,{filename:join(dir,'Main.crk')})
  }
  const [whole,wrapper] = relays.map(token=>token.content)
  checkCaller(whole,'Cards.Labels.greet')
  for (const dependency of ['import Cards (Labels)','uses Cards'])
    checkCaller(whole.replace('import Cards',dependency),'Cards.Labels.greet')
  checkCaller(wrapper,'welcome')
  const filename = join(dir,'Relay.crk')
  assert.throws(()=>check('module Relay export (Labels)\nimport Cards (Labels)',{filename}),/unknown or private name Labels/)
  assert.throws(()=>check('module Relay export (Cards)\nimport Cards.Labels (greet)',{filename}),/unknown or private name Cards/)
  assert.throws(()=>check('module Relay export (greet)\nimport Cards.Labels (greet)',{filename}),/unknown or private name greet/)
})

// Consume examples in reading order. An added fence (even an unknown language),
// indented block or inline CLI command needs its own check.
function examples(page,markdown) {
  const queue = md.parse(markdown,{}).flatMap(token=>{
    if (token.type==='code_block' || token.type==='fence')
      return [{kind:token.type==='fence' ? token.info.trim() : 'indented',text:token.content,line:token.map[0]+1}]
    return (token.children || []).filter(t=>t.type==='code_inline' && /^(node|cork|npm|curl) /.test(t.content))
      .map(t=>({kind:'command',text:t.content,line:token.map[0]+1}))
  })
  return {
    take(kind,expected) {
      const item = queue.shift()
      const where = page+'.md:'+(item?.line ?? 'end')
      assert.equal(item?.kind,kind,where+' expected '+kind)
      if (expected!==undefined) assert.equal(item.text,expected,where)
      return item.text
    },
    done() {
      assert.equal(queue.length,0,page+'.md:'+queue[0]?.line+' unchecked example')
    }
  }
}

test('new examples cannot silently skip the docs checks',()=>{
  for (const extra of ['~~~sh\nfalse\n~~~','```text\nfragment\n```','    indented','`cork typo`'])
    assert.throws(()=>examples('fixture',extra).done(),/unchecked example/)
})

test('the diagnostics page reproduces each code and clears it with the documented change',async t=>{
  const {cases,render} = await import('../site/diagnostics.mjs')
  const markdown = read('../docs/diagnostics.md')
  const doc = examples('diagnostics',markdown)
  // The placeholder is a command prefix. Check the generator without rewriting the checkout.
  doc.take('command','node /absolute/path/to/lang/cork')
  doc.take('command','node site/diagnostics.mjs')
  assert.equal(markdown,render(),'Regenerate with node site/diagnostics.mjs')
  for (const {code,setup,before,after,command,status} of cases) await t.test(code,()=>{
    const dir = mkdtempSync(join(tmpdir(),'cork-diagnostic-'))
    function run(line,expected) {
      const [bin,...args] = line.split(' ')
      assert.equal(bin,'cork')
      const result = spawnSync(process.execPath,[join(root,'lang/cork'),...args],{cwd:dir,encoding:'utf8'})
      assert.equal(result.status,expected,result.stderr || result.stdout)
      return JSON.parse(result.stdout)
    }
    try {
      const line = doc.take('command','cork '+command)
      for (const [files,expected] of [[{...setup,...before},status],[after,0]]) {
        for (const [name,text] of Object.entries(files)) {
          const source = doc.take(name.endsWith('.json')?'json':'cork',text+'\n')
          writeFileSync(join(dir,name),source)
        }
        const report = run(line,expected)
        const issues = [...report.diagnostics,...report.warnings || []]
        assert.deepEqual(issues.map(d=>d.code),files===after ? [] : [code],JSON.stringify(report))
        if (files===after) continue
        if (code==='INVALID_EDIT' || code==='STALE_REVISION') {
          const parsed = run(doc.take('command','cork parse Main.crk --json'),0)
          assert.equal(parsed.revision,JSON.parse(after['request.json']).revision)
        }
        if (code==='UNFILLED_HOLE') {
          const result = run(doc.take('command','cork hole answer Main.crk'),0)
          assert.equal(result.holes[0].expected,'Int')
        }
      }
    } finally {
      rmSync(dir,{recursive:true,force:true})
    }
  })
  doc.done()
})

test('all source modules linked by the npm recipes check together',async ()=>{
  const root = join(import.meta.dirname,'../examples/recipes')
  const links = md.parse(read('../docs/recipes.md'),{}).flatMap(t=>t.children || [])
    .filter(t=>t.type==='link_open').map(t=>t.attrGet('href'))
  const lines = []
  const exit = await cli(['check',root,'--suggest','--json'],{log:s=>lines.push(s),error:assert.fail})
  assert.equal(exit,0,lines.join('\n'))
  const {modules} = JSON.parse(lines.join('\n'))
  assert.equal(modules.length,9)
  for (const {file} of modules) {
    const source = relative(join(import.meta.dirname,'../docs'),file).replaceAll('\\','/')
    assert.ok(links.includes(source),source)
  }
})

// Only run known programs with argument arrays. Never evaluate Markdown in a shell.
async function withRecipeServer(file,env,ready,check) {
  const child = spawn(process.execPath,[file],{cwd:root,env:{...process.env,...env},timeout:15000})
  const closed = once(child,'close')
  let errors = ''
  child.stderr.on('data',data=>{ errors += data })
  try {
    const [line] = await Promise.race([once(child.stdout,'data'),closed])
    assert.equal(String(line).trim(),ready,errors || file)
    await check()
  } finally {
    child.kill()
    await closed
  }
}

async function checkGreeting(curl,port,markdown) {
  const match = /^curl -i -H '([^']+)' -d '([^']+)' (http:\/\/127\.0\.0\.1:(\d+)\/[\w/-]+)\n$/.exec(curl)
  assert.ok(match,'Expected a loopback curl request with one header and one payload')
  const [,header,body,url,targetPort] = match
  assert.equal(targetPort,port)
  assert.equal(header,'Content-Type: application/json')
  const input = JSON.parse(body)
  assert.deepEqual(input,{name:' Ada '})
  const headers = [header.split(': ')]
  const rows = [...markdown.matchAll(/^\| `([^`]+)` \| (\d+) \| `([^`]+)` \|$/gm)]
  assert.deepEqual(rows.map(([,name])=>JSON.parse(name)),[input.name,' ','\u00a0',4])
  for (const [,value,status,text] of rows) {
    const name = JSON.parse(value)
    const data = name===input.name ? body : JSON.stringify({...input,name})
    const response = await fetch(url,{method:'POST',headers,body:data,redirect:'error'})
    assert.equal(response.status,Number(status),url+' returned HTTP '+response.status+' for '+data)
    assert.equal(await response.text(),text)
  }
}

test('npm recipes execute the documented commands and return the documented results',async ()=>{
  const markdown = read('../docs/recipes.md')
  const doc = examples('recipes',markdown)
  function node(file) {
    doc.take('sh','node '+file+'\n')
    return file
  }
  function run(...args) {
    return execFileSync(process.execPath,args,{cwd:root,encoding:'utf8'})
  }
  function recipes(filter,count) {
    const args = ['run','test:recipes']
    if (filter) {
      doc.take('sh','npm run test:recipes -- -t '+filter+'\n')
      args.push('--','-t',filter.replaceAll("'",''))
    }
    const output = stripVTControlCharacters(npm(root,args))
    assert.match(output,new RegExp('Tests\\s+'+count+' passed\\b'))
  }

  // Validate the install step against the contributor instructions. Running ci
  // inside the suite would delete the dependencies of the active test process.
  const setup = doc.take('sh','npm ci --ignore-scripts\nnpm run test:recipes\n')
  assert.ok(read('../CONTRIBUTING.md').includes(setup.split('\n')[0]+'\n'))
  recipes(null,10)
  const build = doc.take('command','node lang/cork build examples/recipes')
  assert.match(run(...build.split(' ').slice(1)),/Built 9 modules/)

  const start = doc.take('sh','APP_NAME=Cards PORT=8080 node examples/recipes/server.mjs\n')
  const [app,port,,file] = start.trim().split(' ')
  const env = Object.fromEntries([app,port].map(pair=>pair.split('=')))
  const curl = doc.take('sh')
  await withRecipeServer(file,env,'Cards listening on 8080',()=>checkGreeting(curl,env.PORT,markdown))
  const invalid = spawnSync(process.execPath,[file],{cwd:root,env:{...env,PORT:'0'},encoding:'utf8',timeout:5000})
  assert.equal(invalid.status,1)
  assert.match(invalid.stderr,/InvalidConfig/)

  const url = 'http://127.0.0.1:4174/'
  assert.ok(markdown.includes('Open '+url))
  await withRecipeServer(node('examples/recipes/browser.mjs'),{},'Open '+url,async ()=>{
    const page = await fetch(url)
    assert.equal(page.status,200)
    assert.match(await page.text(),/src="\.\/page\.js"/)
    for (const asset of ['page.js','build/Counter.js','build/crk_runtime.js']) {
      const response = await fetch(url+asset)
      assert.equal(response.status,200,asset)
      assert.match(response.headers.get('content-type'),/javascript/)
      await response.arrayBuffer()
    }
  })

  recipes("'fetch'",3)
  recipes('PostgreSQL',1)
  recipes('startup',1)
  recipes('subject',1)
  const record = JSON.parse(run(node('examples/recipes/logging.mjs')))
  assert.equal(record.source,'cork')
  assert.equal(record.msg,'Ready')
  assert.ok(markdown.includes('`"source":"'+record.source+'"` and `"msg":"'+record.msg+'"`'))

  const sample = doc.take('js')
  const tests = read('../examples/recipes/recipes.test.mjs')
  assert.equal(sample,tests.match(/^test\('a blank name is a typed failure'[\s\S]*?^}\)\n/m)[0])
  recipes("'blank name'",1)
  const demo = run(node('examples/m3-todo/demo.mjs'))
  assert.equal(demo,'1 [ ] Pack lunch\n2 [ ] Buy milk\n1 [x] Pack lunch\nRemoved 2\n1 [x] Pack lunch\n')
  assert.ok(markdown.includes('final list contains just `'+demo.trimEnd().split('\n').at(-1)+'`'))
  doc.done()
})

test('syntax and idioms examples compile and run',async () => {
  const totals = {}
  for (const page of ['syntax','idioms']) {
    const counts = await verifyGuide(read('../docs/'+page+'.md'),page)
    for (const [key,n] of Object.entries(counts)) totals[key] = (totals[key] || 0) + n
  }
  console.log('Doc examples',JSON.stringify(totals))
})

// The outer module header is a sibling of its declarations. Nested modules own theirs.
function declarations(items) {
  return items.flatMap(d=>d.kind === 'module' ? declarations(d.items || []) : [d])
}

// Use the site's Markdown parser. Only bare crk is a playground lesson.
// Each example is a complete, isolated file. No implicit fragment wrapper.
async function verifyGuide(markdown,page = 'fixture') {
  const counts = {total:0,compiled:0,run:0,outputAsserted:0,expectedFailure:0,fragments:0}
  for (const token of md.parse(markdown,{})) {
    assert.notEqual(token.type,'code_block','Use an explicit fence for every example')
    if (token.type !== 'fence') continue
    const info = token.info.trim()
    if (['ts','python'].includes(info)) continue
    counts.total++
    const failure = /^cork fails ([A-Z_]+)$/.exec(info)
    const where = page+'.md:'+(token.map[0]+1)
    assert.ok(failure || info === 'crk' || info === 'cork host',where+' Unexpected fence '+info)
    const dir = mkdtempSync(join(tmpdir(),'cork-doc-'))
    try {
      const source = token.content
      const name = /^module (\w+)/m.exec(source)?.[1] || 'Main'
      const file = join(dir,name+'.crk')
      writeFileSync(file,source)
      async function invoke(command,...args) {
        const lines = []
        const status = await cli([command,file,'--json',...args],{log:s=>lines.push(s),error:assert.fail})
        const report = JSON.parse(lines.join('\n'))
        if (failure) {
          assert.equal(status,1)
          assert.deepEqual(report.diagnostics.map(d=>d.code),[failure[1]])
        } else assert.equal(status,0,lines.join('\n').slice(0,2000))
        return report
      }
      await invoke('check','--suggest')
      if (failure) { counts.expectedFailure++; continue }
      counts.compiled++
      const items = parse(source)
      const main = items.some(d=>d.kind === 'sig' && d.id === 'main')
      const all = declarations(items)
      const claims = all.some(d=>['test','law','contract'].includes(d.kind))
      // The verifier instantiates interface laws at each implementation.
      const implementations = all.some(d=>d.kind === 'impl')
      assert.ok(!all.some(d=>d.integration),'Integration checks would be skipped by ordinary verification')
      const hostExample = info === 'cork host'
      const outputs = tokenize(source).filter(t=>t.kind === 'comment' && t.text.startsWith('# =>'))
        .map(t=>{
          assert.match(t.text,/^# => .+/,'Give a result after # =>')
          return t.text.slice('# => '.length)
        })
      assert.equal(outputs.length,Number(main)+Number(hostExample),'Give exactly one # => comment per entry point')
      if (main) assert.equal((await invoke('run')).result,outputs[0])
      if (hostExample) {
        // Exercise the generated application with a local callback, never a live adapter.
        const {output} = await invoke('build')
        const url = pathToFileURL(output)
        const {start} = await import(url)
        const {withApp,real_js,unwrap} = await import(new URL('crk_runtime.js',url))
        const host = {catalog:{price:async sku=>sku === 'tea' ? 3n : 0n}}
        const value = await withApp(start({Js:real_js},{host}),app=>app.total('tea',2))
        const total = unwrap(value)
        assert.equal(total,6n)
        assert.equal(String(total),outputs.at(-1))
      }
      counts.outputAsserted += outputs.length
      if (claims || implementations) {
        const {checks} = await invoke('verify','--fresh','--cases','20')
        if (claims || !outputs.length) assert.ok(checks.some(c=>!c.builtin),'No example checks ran')
      } else assert.ok(outputs.length,'Add main, a test, a law or a contract')
      counts.run++
    } catch (e) {
      throw new Error(where+' '+e.message,{cause:e})
    } finally {
      rmSync(dir,{recursive:true,force:true})
    }
  }
  assert.ok(counts.total,'Missing examples in '+page)
  return counts
}

test('the module card example changes TodoApp using the Todos.Store card',t=>{
  const dir = mkdtempSync(join(tmpdir(),'cork-card-change-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  cpSync(join(root,'examples/m3-todo/cork'),dir,{recursive:true})
  const run = (...args)=>execFileSync(process.execPath,[join(root,'lang/cork'),...args],{cwd:dir,encoding:'utf8'})
  const {cards:[store]} = JSON.parse(run('card','Todos.Store','--json'))
  const complete = store.facts.interface.find(e=>e.name==='complete')
  assert.equal(complete.type,'Int -> Unit')
  assert.deepEqual(complete.needs,['Database'])
  assert.deepEqual(complete.fails,['Todos.Store.NotFound'])
  assert.deepEqual(store.facts.data.types.find(d=>d.name==='NotFound').args,['Int'])
  const blocks = md.parse(read('../docs/modules.md'),{}).filter(b=>b.info==='text' && b.content.includes('try_complete'))
  assert.equal(blocks.length,2)
  const file = join(dir,'src/TodoApp.crk')
  const source = readFileSync(file,'utf8').trimEnd().slice(0,-3)
  const trial = source+blocks[0].content+'end\n'
  writeFileSync(file,trial)
  assert.throws(()=>run('check','--json'),e=>JSON.parse(e.stdout).diagnostics[0].code==='UNKNOWN_NAME')
  writeFileSync(file,trial.replace('complete, remove','complete, try_complete, remove')
    .replace('  remove :',blocks[1].content+'\n  remove :'))
  assert.equal(JSON.parse(run('check','--json')).ok,true)
  assert.match(run('verify','--all','--fresh','--summary'),/example · 5 passed, 0 blocking/)
})
