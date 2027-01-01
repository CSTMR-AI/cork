import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../',import.meta.url))

// Cover M4 modules outside the checker even without Git history.
const passes = new Set([
  'lang/compiler/build.mjs', 'lang/compiler/interop.mjs', 'lang/compiler/report.mjs',
  'lang/compiler/capabilities.test.mjs', 'lang/compiler/deep-structures.test.mjs',
  'lang/compiler/error-payloads.test.mjs', 'lang/compiler/proof-memo.test.mjs',
  'lang/project/arch.mjs', 'lang/project/arch.test.mjs', 'lang/project/edit.mjs',
  'lang/stdlib/library.test.mjs'
])

// Match the exact file and call once. A second use needs its own review.
const allowlist = new Map([
  ['lang/checker/check.mjs missingEffect(...missing)', 'Deferred diagnostic tuple [sig, key, name]'],
  ['lang/checker/parser.mjs read(...args)', 'Traced grammar readers take at most two parsing options'],
  ['lang/checker/types.mjs visit(...args)', 'Initial goal takes one to three parameters'],
  ['lang/checker/types.mjs visit(...step.value)', 'Goal generators yield tuples of one to three parameters'],
  ['lang/project/arch.test.mjs files(...args)', 'Fixture takes a signature and an optional body']
])

function forbiddenSpreads(file,source,remaining) {
  const tree = ts.createSourceFile(file,source,ts.ScriptTarget.Latest)
  assert.equal(tree.parseDiagnostics.length,0,'Cannot parse '+file)
  const hits = []
  function visit(node) {
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments?.some(ts.isSpreadElement)) {
      const {line} = tree.getLineAndCharacterOfPosition(node.getStart(tree))
      const call = node.getText(tree)
      if (!remaining.delete(file+' '+call)) hits.push({line:line+1,call})
    }
    ts.forEachChild(node,visit)
  }
  visit(tree)
  return hits
}

test('reject data-sized call spreads, including later arguments and multiline calls',()=>{
  const source = `
    function collect(...args) {
      const copy = [...args], object = {...args}
      out.push(
        ...copy
      )
      Math.max(0, ...scores)
      consume(...[...args])
      new Builder(...items)
    }`
  assert.deepEqual(forbiddenSpreads('lang/checker/example.mjs',source,new Map(allowlist)).map(hit=>hit.line),[4,7,8,9])
})

test('checker and M4 passes only spread bounded tuples into calls',()=>{
  const remaining = new Map(allowlist)
  const violations = []
  for (const path of globSync('lang/**/*.mjs',{cwd:root,exclude:['**/node_modules/**']})) {
    const file = path.replaceAll('\\','/')
    if (!file.startsWith('lang/checker/') && !passes.has(file)) continue
    for (const {line,call} of forbiddenSpreads(file,readFileSync(join(root,path),'utf8'),remaining)) {
      violations.push(file+':'+line+' '+call)
    }
  }
  assert.deepEqual(violations,[],'Use appendAll or pass the array as one argument\n'+violations.join('\n'))
  assert.deepEqual([...remaining.keys()],[],'Remove stale call spread exceptions')
})
