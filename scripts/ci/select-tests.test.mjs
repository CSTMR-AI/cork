import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyPath, selectTests, STEPS } from './select-tests.mjs'

const project = selection => Object.fromEntries([
  ...STEPS.map(step => [step, selection[step]]),
  ['full', selection.full],
])

const flags = overrides => Object.fromEntries(
  [...STEPS.map(step => [step, false]), ['full', false]].map(
    ([key, value]) => [key, overrides[key] ?? value],
  ),
)

test('a localized compiler change selects only the compiler consumers', () => {
  const selection = selectTests({ changedPaths: ['lang/checker/explain.mjs'] })
  assert.deepEqual(project(selection), flags({ strict: true, site: true, package: true, stability: true }))
})

test('a shared or unknown change runs the full suite', () => {
  for (const paths of [
    ['package.json'],
    ['package-lock.json'],
    ['.github/workflows/conformance.yml'],
    ['scripts/stability/check.mjs'],
    ['evaluation/trials/run.mjs'],
    ['mystery/file.crk'],
  ]) {
    const selection = selectTests({ changedPaths: paths })
    assert.equal(selection.full, true, paths.join(','))
    for (const step of STEPS) assert.equal(selection[step], true, `${paths.join(',')} -> ${step}`)
  }
})

test('a docs-only change runs the strict compiler suite, docs and site checks, not the full suite', () => {
  const selection = selectTests({ changedPaths: ['docs/getting-started.md'] })
  assert.deepEqual(project(selection), flags({ strict: true, docs: true, site: true, package: true, stability: true }))
})

test('deletion and rename paths keep the same selection as a modification', () => {
  const modified = selectTests({ changedPaths: ['lang/checker/explain.mjs'] })
  const renamed = selectTests({ changedPaths: ['lang/checker/old.mjs', 'lang/checker/new.mjs'] })
  assert.deepEqual(project(renamed), project(modified))
  assert.equal(renamed.full, false)
  assert.equal(renamed.strict, true)
})

test('merge queue, push and dispatch runs always select the full suite', () => {
  for (const event of ['merge_group', 'push', 'workflow_dispatch']) {
    const selection = selectTests({ event, changedPaths: ['docs/getting-started.md'] })
    assert.equal(selection.full, true, event)
    for (const step of STEPS) assert.equal(selection[step], true, `${event} -> ${step}`)
  }
})

test('evaluation slices select their own suites', () => {
  assert.deepEqual(
    project(selectTests({ changedPaths: ['evaluation/refund-slice/check.test.mjs'] })),
    flags({ refund: true, refund_typescript: true }),
  )
  assert.deepEqual(
    project(selectTests({ changedPaths: ['evaluation/refund-slice/expectations.json'] })),
    flags({ refund: true, refund_typescript: true }),
  )
  assert.deepEqual(
    project(selectTests({ changedPaths: ['evaluation/refund-slice/typescript/src/refund.ts'] })),
    flags({ refund_typescript: true }),
  )
  assert.deepEqual(
    project(selectTests({ changedPaths: ['evaluation/medusa-18437/check.test.mjs'] })),
    flags({ medusa: true }),
  )
})

test('root documents and shipped assets select their consumers', () => {
  assert.deepEqual(project(selectTests({ changedPaths: ['README.md'] })), flags({ docs: true, site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['CHANGELOG.md'] })), flags({ docs: true, site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['NOTICE.md'] })), flags({ docs: true, site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['CONTRIBUTING.md'] })), flags({ docs: true, site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['LICENSE'] })), flags({ site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['AGENTS.md'] })), flags({ site: true, package: true, stability: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['assets/mark.svg'] })), flags({ site: true, package: true }))
  assert.deepEqual(project(selectTests({ changedPaths: ['conformance/baseline.json'] })), flags({ site: true, package: true }))
})

test('docs the CLI serves at runtime select the strict compiler suite', () => {
  assert.deepEqual(
    project(selectTests({ changedPaths: ['docs/prompts.md'] })),
    flags({ strict: true, docs: true, site: true, package: true, stability: true }),
  )
  assert.deepEqual(
    project(selectTests({ changedPaths: ['docs/idioms.md'] })),
    flags({ strict: true, docs: true, site: true, package: true, stability: true }),
  )
})

test('every docs application page selects the strict compiler suite', () => {
  for (const page of ['benchmarks', 'internationalization', 'performance', 'typescript', 'glossary', 'http']) {
    const selection = selectTests({ changedPaths: [`docs/${page}.md`] })
    assert.equal(selection.full, false, page)
    assert.equal(selection.strict, true, page)
    assert.equal(selection.docs, true, page)
    assert.equal(selection.site, true, page)
    assert.equal(selection.package, true, page)
    assert.equal(selection.stability, true, page)
  }
})

test('site changes select the strict compiler suite alongside docs and site checks', () => {
  const selection = selectTests({ changedPaths: ['site/diagnostics.mjs'] })
  assert.deepEqual(project(selection), flags({ strict: true, docs: true, site: true, package: true, stability: true }))
})

test('classifyPath attributes each example path to its consumers', () => {
  assert.deepEqual(classifyPath('lang/compiler/cli.mjs'), ['strict', 'site', 'package', 'stability'])
  assert.deepEqual(classifyPath('examples/recipes/src/Feed.crk'), ['strict', 'site', 'package'])
  assert.deepEqual(classifyPath('site/pages.mjs'), ['strict', 'docs', 'site', 'package', 'stability'])
  assert.equal(classifyPath('.gitignore'), 'full')
})
