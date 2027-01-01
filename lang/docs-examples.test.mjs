import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import MarkdownIt from 'markdown-it'
import { reserved } from './checker/source.mjs'
import { parse } from './checker/parser.mjs'
import { cli } from './compiler/cli.mjs'

const read = file => readFileSync(new URL(file,import.meta.url),'utf8')
const md = new MarkdownIt()

test('a broken lesson, stale result or wrong diagnostic fails the documentation check',async () => {
  const lesson = '~~~crk\nmain : () -> Int\nmain() = 42 # => 42\n~~~'
  await assert.rejects(verifyGuide(lesson.replace('= 42','= true')),/TYPE_MISMATCH/)
  await assert.rejects(verifyGuide(lesson.replace('=> 42','=> 41')),/42.*41/s)
  await assert.rejects(verifyGuide(lesson.replace('crk','cork fails UNKNOWN_NAME').replace('= 42','= true')),/TYPE_MISMATCH/)
  await assert.rejects(verifyGuide(lesson.replace('crk','crk planned')),/Unexpected fence/)
  await assert.rejects(verifyGuide('~~~crk\ntest "wrong" do\n  expect false\nend\n~~~'),/Failed/)
})

test('the syntax reference tracks reserved words and operator groups',() => {
  const doc = read('../docs/syntax.md')
  const section = title => doc.split('### '+title+'\n')[1].split('\n#')[0]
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

test('syntax and idioms examples compile and run',async () => {
  const totals = {}
  for (const page of ['syntax','idioms']) {
    const counts = await verifyGuide(read('../docs/'+page+'.md'),page)
    for (const [key,n] of Object.entries(counts)) totals[key] = (totals[key] || 0) + n
  }
  console.log('Doc examples',JSON.stringify(totals))
})

// Use the site's Markdown parser. Only bare crk is a playground lesson.
// Each example is a complete, isolated file. No implicit fragment wrapper.
async function verifyGuide(markdown,page = 'fixture') {
  const counts = {total:0,compiled:0,run:0,outputAsserted:0,expectedFailure:0,fragments:0,planned:0}
  for (const token of md.parse(markdown,{})) {
    assert.notEqual(token.type,'code_block','Use an explicit fence for every example')
    if (token.type !== 'fence') continue
    const info = token.info.trim()
    if (['ts','python'].includes(info)) continue
    counts.total++
    if (info === 'cork planned') { counts.planned++; continue }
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
      const claims = items.some(d=>['test','law','contract'].includes(d.kind))
      const expected = source.match(/# => (.+)$/m)?.[1]
      if (info === 'cork host') {
        // Exercise the generated application with a local callback, never a live adapter.
        const {output} = await invoke('build')
        const url = pathToFileURL(output)
        const {start} = await import(url)
        const {withApp,real_js,unwrap} = await import(new URL('crk_runtime.js',url))
        const host = {catalog:{price:async sku=>sku === 'tea' ? 3n : 0n}}
        const value = await withApp(start({Js:real_js},{host}),app=>app.total('tea',2))
        assert.equal(unwrap(value),6n)
        counts.outputAsserted++
      } else {
        assert.ok(main || claims,'Add main, a test, a law or a contract')
        if (main) {
          assert.ok(expected,'Give the main result in a # => comment')
          assert.equal((await invoke('run')).result,expected)
          counts.outputAsserted++
        } else assert.equal(expected,undefined,'An output comment requires main')
      }
      if (claims) {
        const {checks} = await invoke('verify','--fresh','--cases','20')
        assert.ok(checks.some(c=>!c.builtin),'No example checks ran')
      }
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
