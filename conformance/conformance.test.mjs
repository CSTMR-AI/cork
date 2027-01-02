import test from 'node:test'
import assert from 'node:assert/strict'
import { baseline, cases } from './cases.mjs'
import pending from './pending.json' with { type: 'json' }
import {
  REPORT_SCHEMA,
  cleanEnv,
  formatReport,
  main,
  normalizeProcessResult,
  parseArgs,
  runProcess,
} from './run.mjs'

const expectedCases = [
  ['flat-import-cycle', 'M0', false],
  ['opaque-type-protection', 'M0', false],
  ['explicit-exports', 'M0', false],
  ['m1-nested-modules', 'M1', false],
  ['m1-private-internals', 'M1', false],
  ['m1-nested-cycle', 'M1', false],
  ['m1-declared-dependencies', 'M1', false],
  ['m1-catchall-warning', 'M1', false],
  ['m1-arch-diff', 'M1', false],
  ['m1-private-interop', 'M1', false],
  ['m1-private-explore', 'M1', false],
  ['m1-interop-root-stub', 'M1', false],
  ['m1-arch-nested-type', 'M1', false],
  ['m1-arch-nested-service', 'M1', false],
  ['m2-table-ownership', 'M2', false],
  ['m3-todo-clean', 'M3', false],
  ['m3-todo-proof', 'M3', false],
  ['m3-todo-cycle', 'M3', false],
  ['m3-todo-internals', 'M3', false],
  ['m4-currency-money', 'M4', false],
  ['m4-narrow-capabilities', 'M4', false],
  ['m4-valid-capabilities', 'M4', false],
  ['m4-pure-export', 'M4', false],
  ['m4-convert-money', 'M4', false],
  ['m10-random-ids', 'M10', false],
  ['m10-structured-log', 'M10', false],
  ['m5-module-cards', 'M5', false],
  ['m6-init-implementation-check', 'M6', false],
  ['m6-init-implementation-build', 'M6', false],
  ['m6-init-provider-check', 'M6', false],
  ['m6-init-provider-build', 'M6', false],
  ['m6-init-reinstalled-provider-check', 'M6', false],
  ['m6-init-reinstalled-provider-build', 'M6', false],
  ['m6-init-modules-check', 'M6', false],
  ['m6-init-modules-build', 'M6', false],
  ['m7a-async-transactions', 'M7a', false],
  ['m11-identity-use', 'M11', false],
  ['m11-identity-construct', 'M11', false],
  ['m11-identity-decode', 'M11', false],
  ['m11-identity-json-impl', 'M11', false],
  ['m11-identity-foreign', 'M11', false],
  ['m11-identity-error-payload', 'M11', false],
  ['m10-opaque-not-derived', 'M10', false],
  ['m7b-inline-transaction-defect', 'M7b', false],
]

function sink() {
  let text = ''
  return { write(chunk) { text += chunk }, read() { return text } }
}

async function runInjectedCases(definitions, resultFor, args = []) {
  assert.ok(definitions.length > 0)
  const runCase = definition => definition.execute({
    dir: '/tmp/cork-conformance-injected',
    writeFiles() {},
    runCork(args) {
      if (!args.includes('--json')) return normalizeProcessResult({ status: 0 })
      return resultFor(definition)
    },
    runTests() { return resultFor(definition) },
    runNode() { return resultFor(definition) },
    runGit() { return normalizeProcessResult({ status: 0, stdout: 'deadbeef' }) },
  })
  const stdout = sink(), stderr = sink()
  const status = await main(['--json', ...args], { cases: definitions, runCase, stdout, stderr, baseline })
  assert.equal(stderr.read(), '')
  return { status, report: JSON.parse(stdout.read()) }
}

test('baseline metadata pins preview.3 and records parked preview.4', () => {
  assert.equal(baseline.schema, 'cork.conformance.baseline/1')
  assert.equal(baseline.architectureOwner, 'CSTMR-AI maintainers')
  assert.equal(baseline.baseline.version, '0.1.0-preview.3')
  assert.equal(baseline.baseline.commit, '223fb7614328e1ce99e6d8a29f020f234e606652')
  assert.equal(baseline.parked.version, '0.1.0-preview.4')
  assert.equal(baseline.parked.commit, '2c3b68b')
})

test('cleanEnv removes git repository variables and feedback session state', () => {
  const env = cleanEnv({
    GIT_DIR: '/caller/repo/.git',
    GIT_WORK_TREE: '/caller/repo',
    GIT_INDEX_FILE: '/caller/repo/.git/index',
    CORK_FEEDBACK_SESSION: 'session',
    HOME: '/home/tester',
  })
  assert.equal(env.GIT_DIR, undefined)
  assert.equal(env.GIT_WORK_TREE, undefined)
  assert.equal(env.GIT_INDEX_FILE, undefined)
  assert.equal(env.CORK_FEEDBACK_SESSION, undefined)
  assert.equal(env.HOME, '/home/tester')
})

const nested = cases.find(entry => entry.id === 'm1-nested-modules')
const ownership = cases.find(entry => entry.id === 'm2-table-ownership')
const todo = cases.find(entry => entry.id === 'm3-todo-proof')
const catchall = cases.find(entry => entry.id === 'm1-catchall-warning')

function compilerResult({ exitCode, ok, diagnosticCodes, diagnosticMessages, command, stderr, cards, revision }, overrides = {}) {
  const diagnostics = diagnosticCodes.map((code, i) => ({ code, message: diagnosticMessages?.[i] ?? 'test diagnostic' }))
  const stdout = JSON.stringify({ command, status: exitCode, ok, diagnostics, cards, revision, ...overrides })
  return normalizeProcessResult({ status: exitCode, stdout, stderr })
}

async function assertMismatch(entry, result) {
  const { status, report } = await runInjectedCases([entry], () => result)
  assert.equal(status, 1)
  assert.equal(report.exitCode, 1)
  assert.equal(report.ok, false)
  assert.equal(report.cases[0].ok, false)
  return report.cases[0]
}

test('m1-catchall-warning rejects even an unrelated warning on a clean exit', async () => {
  const pin = { exitCode: 0, ok: true, diagnosticCodes: ['CATCHALL_WARNING'], command: 'check', stderr: '' }
  const warnings = [{ code: 'OTHER', message: 'CATCHALL_WARNING' }]
  const { actual } = await assertMismatch(catchall, compilerResult(pin, { diagnostics: [], warnings }))
  assert.deepEqual(actual, { ...pin, diagnosticCodes: ['OTHER'] })
  const extra = await assertMismatch(catchall, compilerResult(pin, {
    diagnostics: [], warnings: ['CATCHALL_WARNING', ...warnings],
  }))
  assert.deepEqual(extra.actual.diagnosticCodes, ['CATCHALL_WARNING', 'OTHER'])
  await assertMismatch(catchall, compilerResult(pin, { warnings: ['CATCHALL_WARNING'] }))
  await assertMismatch(catchall, compilerResult(pin, { diagnostics: [] }))
  await assertMismatch(catchall, compilerResult(pin, { diagnostics: [{ code: 'OTHER' }] }))
  assert.deepEqual(catchall.expected, pin)
  const matching = compilerResult(pin, { diagnostics: [], warnings: [{ code: 'CATCHALL_WARNING' }] })
  assert.equal((await runInjectedCases([catchall], () => matching)).status, 0)
})

for (const [id, pin] of [
  ['m1-arch-diff', { exitCode: 0, ok: true, diagnosticCodes: [], command: 'arch', stderr: '' }],
  ['m5-module-cards', { exitCode: 0, ok: true, diagnosticCodes: [], command: 'card', stderr: '' }],
]) {
  test(id + ' rejects exit 2 COMMAND_ERROR substituted from check', async () => {
    const entry = cases.find(entry => entry.id === id)
    const wrong = { exitCode: 2, ok: false, diagnosticCodes: ['COMMAND_ERROR'], command: 'check', stderr: '' }
    const { actual } = await assertMismatch(entry, compilerResult(wrong))
    assert.deepEqual(actual, wrong)
    const {cards,revision,...tuple} = entry.expected
    assert.deepEqual(tuple, pin)
    assert.equal((await runInjectedCases([entry], () => compilerResult(entry.expected))).status, 0)
  })
}

test('every case has one exact pin and the pending manifest covers only pending cases', () => {
  assert.deepEqual(cases.map(entry => [entry.id, entry.milestone, entry.pending ?? false]), expectedCases)
  assert.deepEqual(Object.keys(pending).sort(), cases.filter(entry => entry.pending).map(entry => entry.id).sort())
  for (const { id, description, execute, expected } of cases) {
    assert.ok(description.length > 0, id)
    assert.equal(typeof execute, 'function', id)
    if (Object.hasOwn(pending, id)) assert.deepEqual(expected, pending[id], id)
    const { diagnosticMessages, cards, revision, ...required } = expected
    assert.deepEqual(Object.keys(required).sort(), ['command', 'diagnosticCodes', 'exitCode', 'ok', 'stderr'], id)
    if (Object.hasOwn(expected, 'diagnosticMessages')) {
      assert.ok(Array.isArray(diagnosticMessages), id)
      assert.ok(diagnosticMessages.every(message => typeof message === 'string' && message.length), id)
    }
    assert.ok(Number.isInteger(expected.exitCode), id)
    assert.equal(typeof expected.ok, 'boolean', id)
    assert.ok(Array.isArray(expected.diagnosticCodes), id)
    assert.ok(expected.diagnosticCodes.every(code => typeof code === 'string' && code.length), id)
    assert.ok(typeof expected.command === 'string' && expected.command.length, id)
    assert.equal(expected.stderr, '', id)
  }
})

test('all cases reject a change to any one field of the tuple', async () => {
  for (const change of [
    pin => ({ exitCode: pin.exitCode + 1 }),
    pin => ({ ok: !pin.ok }),
    pin => ({ diagnosticCodes: [...pin.diagnosticCodes, 'EXTRA'] }),
    () => ({ command: 'unrelated' }),
    () => ({ stderr: ' \n' }),
  ]) {
    const { status, report } = await runInjectedCases(cases, ({ expected }) => {
      const delta = change(expected)
      // An extra warning changes the codes without changing the diagnostic messages.
      return delta.diagnosticCodes
        ? compilerResult(expected, { warnings: ['EXTRA'] })
        : compilerResult({ ...expected, ...delta })
    })
    assert.equal(status, 1)
    assert.equal(report.summary.failed, cases.length)
    for (const item of report.cases) {
      assert.deepEqual(item.actual, { ...item.expected, ...change(item.expected) }, item.id)
      assert.equal(item.ok, false, item.id)
    }
  }
})

test('diagnostic codes retain order and multiplicity', async () => {
  const expected = { ...nested.expected, diagnosticCodes: ['A', 'B', 'B'] }
  const entry = { ...nested, expected }
  assert.equal((await runInjectedCases([entry], () => compilerResult(expected))).status, 0)
  for (const diagnosticCodes of [['B', 'A', 'B'], ['A', 'B'], ['A', 'B', 'B', 'B']])
    await assertMismatch(entry, compilerResult({ ...expected, diagnosticCodes }))
})

test('optional message pins compare full diagnostic text in order, independently of the display', async () => {
  const diagnosticMessages = ['x'.repeat(230) + ' first', 'second']
  const expected = { ...nested.expected, diagnosticCodes: ['A', 'A'], diagnosticMessages }
  const entry = { ...nested, expected }
  assert.equal((await runInjectedCases([entry], () => compilerResult(expected))).status, 0)
  for (const messages of [diagnosticMessages.toReversed(), [diagnosticMessages[0] + ' ', 'second']]) {
    const item = await assertMismatch(entry, compilerResult({ ...expected, diagnosticMessages: messages }))
    assert.deepEqual(item.actual.diagnosticMessages, messages)
  }
})

const ownershipMessage = 'Billing.Refunds owns table refunds. Only the owner may access it directly. Read through view Billing.Refunds.refunds_view'

for (const [problem, diagnostics] of [
  ['missing message', [{ code: 'TABLE_OWNERSHIP' }]],
  ['wrong owner', [{ code: 'TABLE_OWNERSHIP', message: ownershipMessage.replace('Billing.Refunds', 'Orders') }]],
  ['missing view', [{ code: 'TABLE_OWNERSHIP', message: ownershipMessage.split(' Read through view')[0] }]],
  ['missing diagnostic', []],
]) {
  test('M2 rejects a table ownership result with a ' + problem, async () => {
    const item = await assertMismatch(ownership, compilerResult(ownership.expected, { diagnostics }))
    assert.equal(item.status, 'FAIL')
  })
}

test('M2 and M3 pin the exact owner and published view', async () => {
  const pin = { exitCode: 1, ok: false, diagnosticCodes: ['TABLE_OWNERSHIP'], command: 'check', stderr: '' }
  assert.deepEqual(ownership.expected, { ...pin, diagnosticMessages: [ownershipMessage] })
  assert.deepEqual(todo.expected, { ...pin, diagnosticMessages: [
    'Todos.Store owns table todos. Only the owner may access it directly. Read through view Todos.Store.todos_view',
  ] })
  for (const entry of [ownership, todo]) {
    await assertMismatch(entry, compilerResult({ ...entry.expected, diagnosticCodes: ['SOURCE_ERROR'] }))
    await assertMismatch(entry, compilerResult({ exitCode: 0, ok: true, diagnosticCodes: [], command: 'check', stderr: '' }))
  }
  assert.ok(!todo.pending)
})

test('M3 rejects changes to each of the three fault messages', async () => {
  for (const id of ['m3-todo-proof', 'm3-todo-cycle', 'm3-todo-internals']) {
    const entry = cases.find(item => item.id === id)
    const { expected } = entry
    assert.equal(expected.diagnosticMessages.length, 1)
    await assertMismatch(entry, compilerResult({ ...expected, diagnosticMessages: ['wrong owner or cycle'] }))
  }
})

for (const mode of ['default', 'strict']) {
  const args = mode === 'strict' ? ['--strict'] : []
  const narrow = cases.find(entry => entry.id === 'm4-narrow-capabilities')
  // Exercise pending handling independently of the live milestone inventory.
  const pendingControl = { ...narrow, id:'pending-control', milestone:'test', pending:true }

  test(mode + ' reports matching pending pins separately from passes', async () => {
    const { status, report } = await runInjectedCases([ownership, todo, narrow, pendingControl],
      entry => compilerResult(entry.expected), args)
    assert.equal(status, mode === 'strict' ? 1 : 0)
    assert.equal(report.exitCode, status)
    assert.equal(report.expectationsMet, true)
    assert.ok(report.cases.every(item => item.ok))
    assert.deepEqual(report.cases.map(item => item.status), ['PASS', 'PASS', 'PASS', 'PENDING'])
    assert.deepEqual(report.summary, { total: 4, passed: 3, failed: 0, pending: 1, knownGaps: 0, runnerErrors: 0 })
    const text = formatReport(report)
    assert.match(text, /^PASS \[M2\] m2-table-ownership/m)
    assert.match(text, /^PASS \[M3\] m3-todo-proof/m)
    assert.match(text, /^PASS \[M4\] m4-narrow-capabilities/m)
    assert.match(text, /^PENDING \(pin matched\) \[test\] pending-control/m)
    assert.doesNotMatch(text, /^PASS \[test\]/m)
    assert.match(text, /Summary: 4 cases - 3 passed - 0 failed - 1 pending/)
  })

  test(mode + ' fails changed pending pins and non-pending mismatches', async () => {
    for (const entry of [ownership, todo, narrow, pendingControl]) {
      const { status, report } = await runInjectedCases([entry],
        item => compilerResult({ ...item.expected, stderr: 'changed' }), args)
      assert.equal(status, 1)
      assert.equal(report.expectationsMet, false)
      assert.equal(report.summary.failed, 1)
      assert.equal(report.summary.passed, 0)
      assert.equal(report.summary.pending, entry.pending ? 1 : 0)
      assert.equal(report.cases[0].status, entry.pending ? 'PENDING-CHANGED' : 'FAIL')
      assert.match(formatReport(report), entry.pending ? /^PENDING-CHANGED /m : /^FAIL /m)
    }
  })
}

test('JSON and human reports show both tuples for a mismatch', async () => {
  const { status, report } = await runInjectedCases([ownership], entry =>
    compilerResult({ ...entry.expected, diagnosticCodes: ['OTHER'] }))
  assert.equal(status, 1)
  assert.equal(report.schema, REPORT_SCHEMA)
  assert.equal(report.schema, 'cork.conformance/3')
  assert.equal(report.expectationsMet, false)
  assert.deepEqual(report.summary, { total: 1, passed: 0, failed: 1, pending: 0, knownGaps: 0, runnerErrors: 0 })
  const text = formatReport(report)
  assert.match(text, /FAIL \[M2\] m2-table-ownership/)
  assert.match(text, /TABLE_OWNERSHIP/)
  assert.match(text, /OTHER/)
})

test('strict mode accepts all active milestones', async () => {
  const money = cases.find(entry => entry.id === 'm4-currency-money')
  assert.deepEqual(money.expected.diagnosticCodes, ['TYPE_MISMATCH'])
  assert.equal(money.gap, undefined)
  const matching = entry => compilerResult(entry.expected)
  const { status, report } = await runInjectedCases(cases, matching)
  assert.equal(status, 0)
  assert.equal(report.ok, true)
  assert.deepEqual(report.summary, { total: 43, passed: 43, failed: 0, pending: 0, knownGaps: 0, runnerErrors: 0 })
  const text = formatReport(report)
  assert.doesNotMatch(text, /Pending|Known gaps/)
  assert.match(text, /^PASS \[M5\] m5-module-cards/m)
  assert.equal((await runInjectedCases(cases, matching, ['--strict'])).status, 0)
  await assertMismatch(money, compilerResult(ownership.expected))
})

test('M0 preserves a diagnostic location and compares codes independently of the message', async () => {
  const cycle = cases.find(entry => entry.id === 'flat-import-cycle')
  const message = 'A.crk:2:1: import cycle A -> B -> A'
  const diagnostics = [{ file: 'A.crk', line: 2, column: 1, code: 'SOURCE_ERROR', message }]
  const { status, report } = await runInjectedCases([cycle], () => compilerResult(cycle.expected, { diagnostics }))
  assert.equal(status, 0)
  assert.equal(report.cases[0].diagnostic, message)
  await assertMismatch(cycle, compilerResult(cycle.expected, { diagnostics: [{ code: 'OTHER', message }] }))
})

test('malformed or inconsistent compiler output fails the suite', async () => {
  const valid = compilerResult(nested.expected)
  for (const result of [
    { ...valid, stdout: valid.stdout + '\nextra output' },
    { ...valid, stdout: '', stderr: 'TypeError: Unexpected argument type' },
    compilerResult(nested.expected, { status: 2 }),
    compilerResult(nested.expected, { diagnostics: null }),
    compilerResult(nested.expected, { ok: null }),
    compilerResult(nested.expected, { command: undefined }),
    compilerResult(nested.expected, { warnings: {} }),
  ]) await assertMismatch(nested, result)
})

test('a compiler crash alongside valid stdout fails the suite', async () => {
  const { stdout } = compilerResult(nested.expected)
  await assertMismatch(nested, runProcess(process.execPath,
    ['-e', 'console.log(process.argv[1]); throw "compiler crashed"', stdout], process.cwd()))
  for (const stderr of [
    'TypeError: Cannot read properties of undefined',
    'TypeError: Unexpected argument type',
    'TypeError: Cannot read private member #x from an object whose class did not declare it',
    '    at compile (compiler.mjs)\n    at main (cli.mjs)\n',
  ]) await assertMismatch(nested, compilerResult({ ...nested.expected, stderr }))
})

test('signal termination and null exit status fail the suite', async () => {
  const processCases = [
    { ...nested, id: 'signal-termination', execute: ctx =>
      runProcess(process.execPath, ['-e', 'process.kill(process.pid, "SIGTERM")'], ctx.dir, 'child') },
    { ...nested, id: 'null-status', execute: () => normalizeProcessResult({ status: null }, 'child') },
  ]
  const stdout = sink(), stderr = sink()
  assert.equal(await main(['--json'], { cases: processCases, stdout, stderr }), 1)
  assert.equal(stderr.read(), '')
  const report = JSON.parse(stdout.read())
  assert.equal(report.summary.runnerErrors, 2)
  assert.match(report.cases[0].diagnostic, /signal SIGTERM/i)
  assert.match(report.cases[1].diagnostic, /null status/i)
})

test('CLI rejects unknown options', async () => {
  assert.deepEqual(parseArgs(['--json', '--strict']), { json: true, strict: true, help: false })
  assert.throws(() => parseArgs(['--unknown']), /unknown option/)
  const stderr = sink()
  assert.equal(await main(['--unknown'], { stdout: sink(), stderr }), 2)
  assert.match(stderr.read(), /unknown option/)
})

test('M5 pins the complete Billing card including opaque visibility and revision',async ()=>{
  const entry = cases.find(item=>item.id === 'm5-module-cards')
  const {expected} = entry
  assert.equal(expected.command,'card')
  assert.equal(expected.exitCode,0)
  assert.equal(expected.cards[0].module,'Billing')
  assert.match(expected.revision,/^[a-f0-9]{64}$/)
  assert.deepEqual(expected.cards[0].facts.data.types,[{name:'Money',visibility:'opaque'}])
  for (const change of [{cards:[]},{cards:[{...expected.cards[0],representation:'Money(Int)'}]},
    {revision:'wrong'},{command:'check'},{cards:undefined}])
    await assertMismatch(entry,compilerResult(expected,change))
})
