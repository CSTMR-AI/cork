// Run with Node 24 after npm ci in a checkout containing the M4 base commit.
// Compare the same source with both checkers. Never build or run the examples.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import * as candidate from '../lang/checker/check.mjs'

const m6 = process.argv.includes('--m6')
const base = m6 ? '9c77c013b9d5415a0fd4ab340f74c76208929012' : '3655ede94a48070f1a0b892452686692792a9637'
const root = fileURLToPath(new URL('../',import.meta.url))
const dir = mkdtempSync(join(tmpdir(),'cork-m4-'))
const counts = new Map(), rejected = new Map()
const failures = [], cycles = []

function outcome(compiler,source,filename) {
  try {
    if (filename.endsWith('/checker/prelude.crk')) return compiler.checkPrelude()
    return compiler.check(source,{filename,graph:true})
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return e
  }
}

try {
  const archive = execFileSync('git',['archive',base,'lang','examples','conformance','scripts/stability/Adapter.crk'],{cwd:root,maxBuffer:32<<20})
  execFileSync('tar',['-xf','-','-C',dir],{input:archive})
  const develop = await import(pathToFileURL(join(dir,'lang/checker/check.mjs')))
  const {cases} = await import(pathToFileURL(join(dir,'conformance/cases.mjs')))

  function compare(group,name,source,expected = 'accepted') {
    const filename = join(dir,name)
    let variant = 'unchanged'
    const before = outcome(develop,source,filename)
    const denied = before instanceof SyntaxError
    if (group === 'controls' && denied) throw before
    if (group === 'recursive') {
      assert.ok(denied,'develop must reject '+name)
      assert.match(before.message,/no evidence for Eq\(a\)/)
    }
    const totals = denied ? rejected : counts
    totals.set(group,(totals.get(group) || 0)+1)
    try {
      const result = outcome(candidate,source,filename)
      if (denied) {
        if (!(result instanceof SyntaxError)) failures.push({name,variant,kind:'newly accepted',error:before.message})
        return
      }
      if (expected === 'opaque') {
        assert.ok(result instanceof SyntaxError)
        assert.match(result.message,/error payload requires transparent data/)
        return
      }
      // The two guide tests that pinned #36 on develop must now fail
      // at the constant. Check their identities and paths below (§65).
      if (result instanceof SyntaxError && /constant initialization cycle/.test(result.message)) {
        cycles.push([name,result.message])
        return
      }
      assert.ok(!(result instanceof SyntaxError),result.message)

      // Also exercise the boundary pass on real module bodies. Add empty
      // grants only to functions with no declared services on develop.
      const pure = new Set()
      for (const item of before.graph?.root.exports.values() || [])
        if (!item.parent && item.d.kind === 'sig' && !item.d.needs.length) pure.add(item.id)
      const bounded = source.replace(/^(module \w+ export \()((?:[^()]|\(\.\.\))*)\)/m,
        header=>header.replace(/\b[a-z]\w*\b/g,id=>pure.has(id) ? id+' needs ()' : id))
      if (bounded !== source) {
        variant = 'bounded'
        const edited = outcome(candidate,bounded,filename)
        assert.ok(!(edited instanceof SyntaxError),edited.message)
        counts.set('bounded',(counts.get('bounded') || 0)+1)
      }
    } catch (e) {
      failures.push({name,variant,kind:e instanceof assert.AssertionError ? 'rejected' : 'crashed',error:e.message})
    }
  }

  const files = readdirSync(dir,{recursive:true})
  for (const name of files.filter(f=>f.endsWith('.crk'))) {
    const group = name.startsWith('lang/stdlib/') ? 'stdlib' : name.includes('examples/') ? 'examples' : 'other'
    compare(group,name,readFileSync(join(dir,name),'utf8'))
  }

  for (const guide of ['SAMPLES','SKILL']) {
    const text = readFileSync(join(dir,'lang',guide+'.md'),'utf8')
    mkdirSync(join(dir,guide))
    for (const [i,[,source]] of [...text.matchAll(/^~~~crk\n([\s\S]*?)^~~~$/gm)].entries()) {
      const file = (/^module (\w+)/m.exec(source)?.[1] || 'Main'+i)+'.crk'
      writeFileSync(join(dir,guide,file),source)
      compare('guides',join(guide,file),source)
    }
  }

  // Materialise each version of each conformance project, including the
  // positive dependencies of negative cases. Stub the git and CLI commands.
  for (const c of cases) {
    c.execute({
      writeFiles(files) {
        for (const [name,source] of Object.entries(files)) {
          const file = join(dir,c.id,name)
          mkdirSync(dirname(file),{recursive:true})
          writeFileSync(file,source)
        }
        for (const [name,source] of Object.entries(files))
          if (name.endsWith('.crk')) compare('conformance',join(c.id,name),source)
      },
      runCork:()=>({status:0}),
      runGit:()=>({status:0,stdout:''})
    })
  }

  // Read standalone Cork literals without evaluating JS test bodies or
  // interpolations. Compare rejections as well as successful checks.
  for (const name of files.filter(f=>f.endsWith('.test.mjs'))) {
    const js = ts.createSourceFile(name,readFileSync(join(dir,name),'utf8'),ts.ScriptTarget.Latest)
    function visit(node) {
      if (ts.isStringLiteralLike(node) && /^(?:module |type |opaque type |interface |error |\w+\s*:)/m.test(node.text)) {
        const file = (/^module (\w+)/m.exec(node.text)?.[1] || 'Main')+'.crk'
        compare('tests',join(name+'-'+node.pos,file),node.text)
      }
      ts.forEachChild(node,visit)
    }
    visit(js)
  }

  // Run these first without bounds on both checkers, then opt in. The
  // first variant crashed on 5fb11b4 only after adding the empty grant.
  for (const body of [
    `interface Lookup(a) do fetch : a -> Maybe(Int) end
implement Lookup(Int) do fetch(id) = Some(id) end
interface Route(k) do
  route : (k, b) -> Maybe(Int) given Lookup(b)
end
implement Route(Text) do
  route(label, x) = fetch(x)
end
implement Route(Maybe(a)) given Route(a) do
  route(None, x) = None
  route(Some(label), x) = route(label, x)
end
send : (f(a), b) -> Maybe(Int) given Route(f(a)), Lookup(b), Route(a)
send(key, value) = route(key, value)
pay : Int -> Maybe(Int)
pay(id) = send(Some("ok"), id)`,
    'apply : f(Int) -> f(Int) given Functor(f)\napply(xs) = map(xs, n -> n + 1)\npay : () -> Maybe(Int)\npay() = apply(Some(2))',
    'type Box = { item: Int }\npay : () -> Int\npay() = do x: Box = generate(seed: 1, size: 1)\n x.item end',
    'pay : () -> Int\npay() = min(2, 3)'
  ]) {
    const source = 'module App export (pay)\n'+body
    compare('controls','App.crk',source)
  }
  const clock = 'module App export (pay)\npay : () -> Int needs Clock\npay() = Clock.now()'
  compare('controls','App.crk',clock)
  assert.throws(()=>candidate.check(clock.replace('(pay)','(pay needs ())')),e=>e.details?.code === 'CAPABILITY_EXCEEDED')
  const opaque = 'opaque type Secret = { x: Int }\nerror Bad(Secret)'
  if (m6) compare('opaque','App.crk',opaque)
  else compare('controls','App.crk',opaque,'opaque')

  for (const pair of ['Nest(List(a)), Nest(a)','Nest(a), Nest(List(a))']) {
    compare('recursive','Pair('+pair+').crk',`type Nest(a) do
  End
  More(Nest(List(a)))
end
same : Pair(${pair}) -> Bool given Eq(Nest(List(List(a))))
same(x) = x == x`)
  }

  console.log('Develop rejected',Object.fromEntries(rejected))
  const {bounded,...accepted} = Object.fromEntries(counts)
  console.log('Develop accepted',accepted)
  console.log('Additional bounded variants accepted',bounded)
  console.log('Newly rejected initialization cycles',cycles)
  // The pins identify test literals by source offset in each immutable archive.
  assert.deepEqual(cycles,[
    ['lang/docs-examples.test.mjs-'+(m6 ? 3171 : 3163)+'/Main.crk','3:1: constant initialization cycle through x -> read -> x'],
    ['lang/docs-examples.test.mjs-'+(m6 ? 3286 : 3278)+'/Main.crk','3:1: constant initialization cycle through x -> local.read -> x']
  ])
  // A silently reduced corpus must not make the comparison pass.
  if (m6) {
    assert.deepEqual(accepted,{other:5,examples:38,stdlib:13,guides:16,conformance:39,tests:295,controls:5})
    assert.deepEqual(Object.fromEntries(rejected),{conformance:16,tests:617,opaque:1,recursive:2})
    assert.equal(bounded,142)
  } else {
    console.log('Controls include one opt-in denial on edited source and one approved opaque payload rejection.')
    assert.deepEqual(accepted,{other:5,examples:37,stdlib:12,guides:16,conformance:38,tests:252,controls:6})
    assert.deepEqual(Object.fromEntries(rejected),{conformance:14,tests:496,recursive:2})
    assert.equal(bounded,135)
  }
  assert.deepEqual(failures,[])
} finally {
  rmSync(dir,{recursive:true,force:true})
}
