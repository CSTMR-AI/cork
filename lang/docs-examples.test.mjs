import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import MarkdownIt from 'markdown-it'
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

test('constants and equations describe the limits of cycle detection',() => {
  const cycle = /constant initialization cycle/
  assert.throws(()=>check('x : Int\nx = x'),cycle)
  assert.throws(()=>check('x : Int\nx = read()\nread : () -> Int\nread() = x'),cycle)
  check(`interface Read(a) do read : a -> Int end
implement Read(Bool) do read(_) = x end
x : Int
x = read(true)`)
  check(`service Read do read : () -> Int end
provider local : Read do read() = x end
x : Int
x = with Read = local do Read.read() end`)
  assert.match(section('Constants and equations'),/skips interface implementation and provider equations/i)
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

function cardProject(t) {
  const cwd = mkdtempSync(join(tmpdir(),'cork-cards-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const node = (...args)=>execFileSync(process.execPath,args,{cwd,encoding:'utf8'}).trim()
  const cork = (...args)=>node(fileURLToPath(new URL('cork',import.meta.url)),...args)
  return {cwd,node,cork}
}

const fences = page=>md.parse(read('../docs/'+page+'.md'),{}).filter(b=>b.type==='fence')

test('the card tutorial builds from a starter and ships a standalone TypeScript client',t => {
  const {cwd,node,cork} = cardProject(t)
  const blocks = fences('tutorial')
  const files = ['src/Pricing.crk','src/Main.crk','receipt.mts']
  const sources = blocks.filter(b=>b.info!=='sh')
  assert.deepEqual(sources.map(b=>b.info),['crk','text','ts'])
  cork('init','.')
  assert.equal(readFileSync(join(cwd,'crk.json'),'utf8'),read('../examples/tutorial/crk.json'))
  assert.equal(cork('run'),'42')
  for (const [i,file] of files.entries()) {
    assert.equal(sources[i].content,read('../examples/tutorial/'+file))
    writeFileSync(join(cwd,file),sources[i].content)
    if (!i) cork('check',file)
  }
  cork('check')
  assert.equal(cork('run'),'"Total: 500 cents"')
  const results = cork('verify','--all','--fresh')
  assert.match(results,/Passed.*first card/)
  assert.match(results,/Sampled.*paid card/)
  assert.match(results,/Passed.*receipt/)
  cork('build')
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  node(tsc,'--strict','--target','ES2022','--module','NodeNext','--outDir','ship','receipt.mts')
  mkdirSync(join(cwd,'ship/generated'))
  for (const file of ['Main.js','Pricing.js','crk_runtime.js','package.json'])
    copyFileSync(join(cwd,'generated',file),join(cwd,'ship/generated',file))
  rmSync(join(cwd,'generated'),{recursive:true})
  assert.equal(node('ship/receipt.mjs'),'Total: 500 cents\nTotal: 750 cents')
})

test('the sharing guide resolves the imported pricing rule by flag and by manifest',t => {
  const {cwd,cork} = cardProject(t)
  cork('init','.')
  const vendor = join(cwd,'vendor/cards')
  mkdirSync(vendor,{recursive:true})
  writeFileSync(join(vendor,'Pricing.crk'),read('../examples/tutorial/src/Pricing.crk'))
  writeFileSync(join(cwd,'src/Main.crk'),read('../examples/tutorial/src/Main.crk'))
  cork('check','--path','vendor/cards')
  const manifest = fences('sharing').find(b=>b.info==='json')
  writeFileSync(join(cwd,'crk.json'),manifest.content)
  assert.match(cork('explore'),/vendor[/\\]cards[/\\]Pricing\.crk/)
  assert.equal(cork('run'),'"Total: 500 cents"')
})

test('the debugging guide shrinks the wrong price and replays the reduced claim',async t => {
  const dir = mkdtempSync(join(tmpdir(),'cork-shrink-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file = join(dir,'Charges.crk')
  const rule = fences('debugging').find(b=>b.info==='crk' && b.content.startsWith('charge :'))
  writeFileSync(file,rule.content.replace('* 250','* 200'))
  async function failed(...args) {
    const lines = []
    const status = await cli([...args,'--json'],{log:s=>lines.push(s),error:assert.fail})
    assert.equal(status,1)
    return JSON.parse(lines.join('\n')).checks.find(c=>c.status==='Failed')
  }
  const law = await failed('verify',file,'--seed','7','--cases','100')
  assert.deepEqual(law.original,['2n'])
  assert.deepEqual(law.smallest,['1n'])
  assert.deepEqual(law.comparison,{operator:'==',left:'200',right:'250'})
  const replay = await failed('replay',law.replay)
  assert.deepEqual(replay.smallest,law.smallest)
  assert.deepEqual(replay.location,law.location)
})
